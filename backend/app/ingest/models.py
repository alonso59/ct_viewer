from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.core.ids import Scope, Side
from app.imaging.header import VolumeFormat
from app.ingest.codes import QcCode, Severity
from app.projects.models import IMPORTED_SEG
from app.review.curation.models import ReviewState, RollupStatus

Phase = str  # a code from the project's phase vocabulary, or a raw value (`none`)
# "phase.json" | "curated_phase" | "canonical_phase" | "phase" | "analyzer:{run_id}"
# | "phase_guess" | "catalog" | "none"; "manual" = a native phase selection joined on read
PhaseSource = str
ItemStatus = Literal["active", "excluded_upstream", "missing"]
IndexState = Literal["empty", "running", "ready", "failed", "cancelled", "interrupted"]
MR_COMPONENTS = frozenset({"MAGNITUDE", "PHASE", "REAL", "IMAGINARY", "MIXED"})


def modality_code(raw: object) -> str | None:
    """A DICOM modality code (`CT`, `MR`, …): upper case, `MRI` as `MR`; None when blank."""
    if not isinstance(raw, str) or not raw.strip():
        return None
    code = raw.strip().upper()
    return "MR" if code == "MRI" else code


def mr_component(modality: str | None, raw: object) -> str | None:
    """The converter's `mri_image_component` of an MR image, when it names one component."""
    if modality != "MR" or not isinstance(raw, str):
        return None
    value = raw.strip().upper()
    return value if value in MR_COMPONENTS else None


class PhaseInfo(BaseModel):
    canonical: Phase
    raw: str | None = None
    source: PhaseSource = "none"
    # Set only on read when a native selection overrides the index: the index-time resolution
    # it replaces. Never stored in the index.
    resolved: PhaseInfo | None = None


class VolumeRef(BaseModel):
    ref: str  # ALIAS:rel
    format: VolumeFormat = "nifti"
    fp: str | None = None  # quick fingerprint; None when missing/unreadable
    # Full SHA-256 from `index/hashes.json`, attached on load while `fp` matches.
    sha256: str | None = None
    # `nifti_dir` mask set: member name → label value
    labels: dict[str, int] | None = None


class Geometry(BaseModel):
    shape: list[int]
    spacing: list[float]
    dtype: str
    orientation: str | None = None


class Item(BaseModel):
    item_id: str
    case_id: str
    scan_idx: str
    scope: Scope
    side: Side
    patient_id: str | None = None
    # Input `modality` as a DICOM code (CT, MR, …); also kept in `extra` for variables.
    modality: str | None = None
    # MR only: MAGNITUDE, PHASE, REAL, IMAGINARY or MIXED, from `extra.mri_image_component`
    image_component: str | None = None
    phase: PhaseInfo
    image: VolumeRef | None = None
    # seg_id → mask; `imported` holds the masks found at import.
    masks: dict[str, VolumeRef] = Field(default_factory=dict)
    # Deprecated: `masks[default_seg]`, filled on load, never stored.
    mask: VolumeRef | None = None
    geometry: Geometry | None = None
    labels_present: list[int] = Field(default_factory=list)
    status: ItemStatus = "active"
    warning_codes: list[QcCode] = Field(default_factory=list)
    import_id: str
    extra: dict[str, Any] = Field(default_factory=dict)

    def model_post_init(self, _context: Any, /) -> None:
        if self.mask is not None and "masks" not in self.model_fields_set:
            self.masks = {IMPORTED_SEG: self.mask}
        self.modality = modality_code(self.modality)
        if self.image_component is None:  # index rows written before the field existed
            self.image_component = mr_component(
                self.modality, self.extra.get("mri_image_component")
            )

    def volumes(self) -> list[VolumeRef]:
        """Image and every mask."""
        return [v for v in (self.image, *self.masks.values()) if v is not None]


class QcWarning(BaseModel):
    code: QcCode
    severity: Severity
    item_id: str | None = None
    case_id: str | None = None
    seg_id: str | None = None  # mask warnings: the segmentation set
    field: str | None = None
    path_ref: str | None = None
    message: str
    detected_at: str


class CaseSummary(BaseModel):
    case_id: str
    patient_id: str | None = None
    phases: list[Phase] = Field(default_factory=list)
    n_scans: int = 0
    n_items: int = 0
    has_seg: bool = False
    has_voi_L: bool = False
    has_voi_R: bool = False
    n_warnings: int = 0
    curation_status: RollupStatus = "not_reviewed"  # query-time join
    # reviewed = every active item has a decision; progress counts only those
    review_state: ReviewState = "not_reviewed"
    n_items_reviewed: int = 0  # active items with a decision
    n_items_active: int = 0
    last_reviewed_at: str | None = None
    # The scan a case opens on until another is viewed, and its thumbnail; set on index load
    thumb_item_id: str | None = None
    # Case-level visible variables for explorer columns and colour; query-time join.
    variables: dict[str, float | str | None] = Field(default_factory=dict)


class IndexStatus(BaseModel):
    """`index/status.json`: persisted index job state."""

    state: IndexState = "empty"
    import_id: str | None = None
    job_id: str | None = None
    started_at: str | None = None
    finished_at: str | None = None
    n_items: int = 0  # items not excluded upstream
    n_excluded_upstream: int = 0
    n_warnings: int = 0
    error: str | None = None
