from __future__ import annotations

from typing import Annotated, Any, Final, Literal

from pydantic import BaseModel, ConfigDict, Field

Status = Literal[
    "rejected",
    "needs_major_correction",
    "wrong_side_suspected",
    "needs_minor_correction",
    "missing",
    "cannot_assess",
    "accepted",
    "not_reviewed",
]
# Case rollup: a status, or `partially_reviewed` while an active item has no decision
RollupStatus = Literal[
    "rejected",
    "needs_major_correction",
    "wrong_side_suspected",
    "needs_minor_correction",
    "missing",
    "cannot_assess",
    "accepted",
    "partially_reviewed",
    "not_reviewed",
]
ReviewState = Literal["not_reviewed", "partial", "reviewed"]
Priority = Literal["low", "medium", "high"]
Source = Literal["ui", "v2_import", "converter_import", "api"]
ProposedSide = Literal["L", "R"]

# Rollup severity: the highest status wins.
SEVERITY: Final[dict[str, int]] = {
    "rejected": 8,
    "needs_major_correction": 7,
    "wrong_side_suspected": 6,
    "needs_minor_correction": 5,
    "missing": 4,
    "cannot_assess": 3,
    "accepted": 1,
    "not_reviewed": 0,
}
QUEUE_STATUSES: Final = frozenset(
    {
        "rejected",
        "needs_major_correction",
        "wrong_side_suspected",
        "needs_minor_correction",
        "missing",
    }
)
NOT_REVIEWED: Final = "not_reviewed"
PARTIALLY_REVIEWED: Final = "partially_reviewed"
CASE_TARGET: Final = "case"
SCAN_TARGET: Final = "scan"
TARGET_PATTERN: Final = r"^(seg|voi_mask|side|case|scan|label:[0-9]+)$"
LEGACY_PHASE_TARGET: Final = "phase"  # older events: kept on disk, ignored on read
Target = Annotated[str, Field(pattern=TARGET_PATTERN, examples=["seg", "label:2", "scan", "case"])]

QUEUE_COLUMNS: Final = (
    "case_id",
    "item_id",
    "scope",
    "side",
    "phase",
    "target",
    "seg_id",
    "status",
    "priority",
    "comment",
    "reviewer",
    "at",
    "image_path_abs",
    "mask_path_abs",
)


class CurationEvent(BaseModel):
    """One append-only decision in `curation/events.jsonl`."""

    event_id: str
    schema_version: Literal[1] = 1
    at: str
    reviewer: str
    session_id: str | None = None
    item_id: str | None = None  # null for case and scan targets
    scan_idx: str | None = None  # set only for a whole-scan decision
    case_id: str
    target: str
    # Mask targets (seg, label:*, voi_mask): the segmentation set; null = imported
    seg_id: str | None = None
    status: Status
    priority: Priority = "medium"
    comment: str = ""
    proposed_side: ProposedSide | None = None
    add_to_queue: bool = False
    context: dict[str, Any] = Field(default_factory=dict)  # audit snapshot and import keys
    source: Source = "ui"

    @property
    def seg_key(self) -> str | None:
        """State key part: mask targets without `seg_id` mean `imported`."""
        if self.target in ("seg", "voi_mask") or self.target.startswith("label:"):
            return self.seg_id or "imported"
        return None


class EventIn(BaseModel):
    """The server sets `event_id`, `at`, `reviewer`, `schema_version`."""

    model_config = ConfigDict(extra="forbid")

    item_id: str | None = Field(default=None, description="For a scan target, any item in the scan")
    case_id: str | None = Field(
        default=None, description="Required when target = case; else derived from the item"
    )
    target: Target
    seg_id: str | None = Field(default=None, description="Mask targets: default `default_seg`")
    status: Status
    priority: Priority = "medium"
    comment: str = Field(default="", max_length=10_000)
    proposed_side: ProposedSide | None = None
    add_to_queue: bool = False
    context: dict[str, Any] = Field(default_factory=dict)
    session_id: str | None = Field(default=None, max_length=200)
    source: Literal["ui", "api"] = "ui"  # import sources are set only by the CSV imports


class TargetState(BaseModel):
    """Latest event for one `(item_id, target)` (or case-target) key."""

    target: str
    scan_idx: str | None = None
    seg_id: str | None = None  # mask targets
    status: Status
    priority: Priority
    comment: str
    reviewer: str
    at: str
    event_id: str
    add_to_queue: bool = False
    proposed_side: ProposedSide | None = None


class ItemState(BaseModel):
    """Item status = worst over its targets; reviewer/at/event_id of the deciding event."""

    item_id: str
    case_id: str
    status: Status
    reviewer: str
    at: str
    event_id: str
    targets: list[TargetState]


class CaseState(BaseModel):
    """Case rollup = worst over its items and case-target events."""

    case_id: str
    status: Status
    reviewer: str
    at: str
    event_id: str
    last_reviewed_at: str
    n_items_reviewed: int
    targets: list[TargetState] = Field(
        default_factory=list, description="Case- and scan-target keys"
    )


class CurationState(BaseModel):
    """Derived state; also the `curation/state.json` snapshot."""

    schema_version: Literal[1] = 1
    updated_at: str
    n_events: int
    items: list[ItemState]
    cases: list[CaseState]


class QueueRow(BaseModel):
    """Correction queue row; fields = the queue CSV columns."""

    case_id: str
    item_id: str
    scope: str | None = None
    side: str | None = None
    phase: str | None = None
    target: str
    seg_id: str | None = None  # mask targets: the set whose mask `mask_path_abs` is
    status: Status
    priority: Priority
    comment: str
    reviewer: str
    at: str
    image_path_abs: str | None = None  # resolved at export time; null when unresolvable
    mask_path_abs: str | None = None


class ExportResult(BaseModel):
    """Files written under the project folder's `dir`."""

    dir: str = "exports"
    files: list[str]
    at: str


class V2Skipped(BaseModel):
    line: int  # CSV line number (header = 1)
    review_id: str | None = None
    reason: str


class V2ImportReport(BaseModel):
    n_rows: int
    imported: int  # curation events
    phase_events: int = 0  # native phase events
    skipped: list[V2Skipped]


class BindingRow(BaseModel):
    case_id: str
    item_id: str | None
    target: str
    seg_id: str | None
    status: Status
    reviewer: str
    at: str
    event_id: str


class BindingReport(BaseModel):
    """Read-only: the latest mask decisions classified against today's content; counts and
    state are unchanged by it."""

    n_decisions: int
    counts: dict[Literal["current", "earlier-content", "legacy-unverified"], int]
    # `human`, `agent`, `system`; `unrecorded` for decisions made before the actor was recorded
    by_actor: dict[str, int]
    earlier_content: list[BindingRow]
