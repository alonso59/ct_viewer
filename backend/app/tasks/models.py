"""Task manifest and task-run payloads."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

# `radiomics.pyradiomics` answers the task endpoints with its own records attached
from app.core.reviewer import Origin
from app.radiomics.models import EstimateResult, RunDetail, RunError, RunSummary, ValidateResult

TASK_ID_RE = r"^[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)+$"
TaskKind = Literal["conversion", "extraction", "analyzer", "features", "segmentation"]
TaskInput = Literal["items", "rows", "source"]
OutputType = Literal["images", "masks", "features", "metadata", "annotations", "tables"]
VOLUME_OUTPUTS: frozenset[str] = frozenset({"images", "masks"})
TaskRunStatus = Literal[
    "queued",
    "waiting_for_runner",
    "running",
    "completed",
    "completed_with_errors",
    "failed",
    "cancelled",
    "interrupted",
    "waiting_for_resources",
    "pausing",
    "paused",
    "cancelling",
    "reconciling",
    "cleanup_pending",
]
TERMINAL_TASK_RUN: frozenset[str] = frozenset(
    {"completed", "completed_with_errors", "failed", "cancelled", "interrupted", "paused"}
)
RESUMABLE_TASK_RUN: frozenset[str] = frozenset(
    {"failed", "cancelled", "interrupted", "paused", "completed_with_errors"}
)
ItemState = Literal["ok", "failed", "skipped"]


class RuntimeSpec(BaseModel):
    type: Literal["builtin", "external"]
    entry: str | None = None  # builtin: "module.path:function"
    command: list[str] | None = None  # external: argv, `{job_dir}` is substituted
    env_hint: str | None = None
    # External, supervised attempts: a plugin script that must accept the job before a GPU is
    # reserved, the executables the attempt may launch outside its own sandbox, and extra
    # environment (`{model_root}` is the deployment's first model root).
    admission: str | None = None
    native_commands: list[str] = Field(default_factory=list)
    environment: dict[str, str] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _shape(self) -> RuntimeSpec:
        if self.type == "builtin" and not (self.entry and ":" in self.entry):
            raise ValueError("builtin runtime needs entry 'module:function'")
        if self.type == "external" and not self.command:
            raise ValueError("external runtime needs a command")
        return self


def scheduled(runtime: RuntimeSpec) -> RuntimeSpec:
    """A builtin entry sent to the scheduler through the runner; the runner builds the command."""
    entry = str(runtime.entry)
    return RuntimeSpec(type="external", entry=entry, command=["builtin", entry])


class Resources(BaseModel):
    gpu: Literal["none", "optional", "required"] = "none"
    max_batch: int | None = Field(default=None, ge=1)
    seconds_per_item: float | None = Field(default=None, gt=0)
    # Runs against a model profile validated by the runner: the catalog picks the model, its
    # identity is frozen into the run, and a failed result fails the run.
    model_catalog: bool = False


class SegRequirement(BaseModel):
    labels: list[str] = Field(default_factory=list)  # label names from the project label map


class Requires(BaseModel):
    modality: list[str] | None = None
    channels: int | None = Field(default=None, ge=1)
    seg: SegRequirement | None = None  # the task reads masks (seg_id + labels)
    scope: Literal["complete", "voi"] | None = None  # only items of this scope run
    # scans with VOI items in the project don't run, unless the setting `skip_existing` is false
    without_vois: bool = False


class TaskCommand(BaseModel):
    """The CTFlow command of a task: a short name and option spellings for settings keys."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(pattern=r"^[a-z][a-z0-9-]{0,31}$")
    options: dict[str, str] = Field(default_factory=dict)


class TaskManifest(BaseModel):
    """`task.json`. Unknown keys are refused so typos surface as invalid manifests."""

    model_config = ConfigDict(extra="forbid")

    manifest: Literal[1] = 1
    id: str = Field(pattern=TASK_ID_RE)
    version: str = Field(min_length=1)
    title: str = Field(min_length=1)
    description: str = ""
    kind: TaskKind
    input: TaskInput
    outputs: list[OutputType] = Field(min_length=1)
    requires: Requires = Field(default_factory=lambda: Requires())
    settings_schema: dict[str, Any] = Field(default_factory=lambda: {"type": "object"})
    defaults: dict[str, Any] = Field(default_factory=dict)
    runtime: RuntimeSpec
    resources: Resources = Field(default_factory=lambda: Resources())
    # Segmentation tasks: `{"names": {"1": "kidney"}}` or `{"from": "dataset.json"}`.
    labels: dict[str, Any] | None = None
    # Hidden from the Tasks view (CI plugins such as segment.threshold).
    test_only: bool = False
    # `workspace` tasks can also run without a project; `project` ones cannot.
    scope: Literal["project", "workspace"] = "project"
    # CTFlow: without it the task id is the command name.
    command: TaskCommand | None = None


class ModelProfileInfo(BaseModel):
    id: str
    title: str
    available: bool
    reason: str | None = None
    profile_sha256: str | None = None
    artifacts_sha256: str | None = None
    channels: dict[str, str] = Field(default_factory=dict)
    labels: dict[str, str] = Field(default_factory=dict)
    dataset: str | None = None


class ModelCatalog(BaseModel):
    generation: str
    profiles: list[ModelProfileInfo]


class TaskInfo(BaseModel):
    """A loaded manifest plus where it came from and whether it can run now."""

    manifest: TaskManifest
    source: Literal["builtin", "plugins_root"]
    manifest_hash: str
    # The first-party plugin that contributes this task.
    plugin: str | None = None
    available: bool = True
    unavailable_reason: str | None = None
    # External tasks: a fresh runner heartbeat lists this task.
    runner_online: bool | None = None
    # Radiomics serves its richer settings schema at this URL.
    settings_schema_url: str | None = None
    model_catalog: ModelCatalog | None = None
    execution: dict[str, Any] | None = None


class InvalidManifest(BaseModel):
    path: str
    error: str


class RunnerInfo(BaseModel):
    runner_id: str
    tasks: list[str] = Field(default_factory=list)
    gpu: str | None = None
    pid: int | None = None
    at: str
    fresh: bool
    model_catalog: ModelCatalog | None = None
    execution: dict[str, Any] | None = None


class TaskList(BaseModel):
    tasks: list[TaskInfo]
    invalid: list[InvalidManifest]
    runners: list[RunnerInfo]


class SettingsIssue(BaseModel):
    loc: list[str | int]
    msg: str
    rule: str
    severity: Literal["error", "warning"] = "error"


class TaskValidateRequest(BaseModel):
    settings: dict[str, Any] = Field(default_factory=dict)
    # radiomics.pyradiomics: selection counts, checked when given ("Nothing to extract")
    labels: list[int] | None = None
    n_items: int | None = Field(default=None, ge=0)


class TaskValidateResult(BaseModel):
    ok: bool
    issues: list[SettingsIssue]
    settings: dict[str, Any] | None = None  # normalized (defaults applied)
    settings_hash: str | None = None
    radiomics: ValidateResult | None = None  # radiomics.pyradiomics: its own validate result


class TaskSelectionFilter(BaseModel):
    phase: list[str] | None = None
    side: list[Literal["L", "R", "-"]] | None = None
    var: dict[str, list[str]] | None = None  # categorical study variables


class TaskSelection(BaseModel):
    """All active items / an Explorer filter / an explicit list; scope; seg + labels."""

    item_ids: list[str] | None = None
    filter: TaskSelectionFilter | None = None
    scope: Literal["complete", "voi"] | None = None
    seg_id: str | None = None  # default: `default_seg` (when the task reads masks)
    labels: list[int] = Field(default_factory=list)  # radiomics: one extraction per label
    # `input: source` tasks (the converter): a folder or file inside ALLOWED_DATA_ROOTS.
    source: str | None = None


class Suggestion(BaseModel):
    task_id: str
    reason: str


class PreflightRequest(BaseModel):
    selection: TaskSelection = Field(default_factory=lambda: TaskSelection())
    settings: dict[str, Any] = Field(default_factory=dict)


class PreflightResult(BaseModel):
    """Items that aren't ready are skipped, never failed."""

    n_selected: int
    n_ready: int
    missing: dict[str, int]
    suggestions: list[Suggestion]
    derived_root_required: bool = False  # the task writes volumes and none is registered
    ready_item_ids: list[str] = Field(default_factory=list)


class SeriesPlan(BaseModel):
    """One series of a converter dry run: what happens to it and why."""

    case_id: str
    scan_idx: str
    patient: str = ""  # empty with `anonymize: basic`
    description: str = ""
    modality: str = ""
    n_files: int = 0
    action: Literal["convert", "skip"]
    reason: str = ""  # the row's `skip_reason` (e.g. `localizer`)
    bytes: int = 0  # estimated `.nii.gz` bytes; 0 when skipped


class ConversionTimeEstimate(BaseModel):
    """Conversion stage only; historical ranges are not calibrated confidence bounds."""

    basis: Literal["unknown", "history", "complete"]
    confidence: Literal["unknown", "low"]
    sample_count: int = Field(ge=0)
    remaining_units: int = Field(ge=0)
    estimated_s: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    lower_s: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    upper_s: float | None = Field(default=None, ge=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def valid_range(self) -> ConversionTimeEstimate:
        values = (self.lower_s, self.estimated_s, self.upper_s)
        if self.basis == "unknown":
            if any(v is not None for v in values):
                raise ValueError("Unknown conversion time has no range")
        elif self.basis == "complete":
            if self.remaining_units or values != (0, 0, 0):
                raise ValueError("Complete conversion time requires no remaining work")
        else:
            lower, point, upper = values
            if (
                self.sample_count < 5
                or self.remaining_units < 1
                or lower is None
                or point is None
                or upper is None
                or not lower <= point <= upper
            ):
                raise ValueError("Historical conversion time requires samples and an ordered range")
        return self


class TaskEstimate(BaseModel):
    n_units: int
    n_skipped: int
    seconds_per_item: float | None
    estimated_total_s: float | None
    output_bytes: int | None = None
    basis: Literal["sample", "manifest", "unknown"]
    conversion_time: ConversionTimeEstimate | None = None
    sample_item_ids: list[str] = Field(default_factory=list)
    sample_errors: list[str] = Field(default_factory=list)
    detail: dict[str, Any] = Field(default_factory=dict)  # e.g. the converter's dry run
    series: list[SeriesPlan] = Field(default_factory=list)  # source tasks: one row per series
    series_truncated: bool = False  # more than MAX_PLAN_ROWS series
    radiomics: EstimateResult | None = None  # radiomics.pyradiomics: its own estimate


class TaskRunRequest(BaseModel):
    task_id: str
    settings: dict[str, Any] = Field(default_factory=dict)
    selection: TaskSelection = Field(default_factory=lambda: TaskSelection())
    name: str | None = Field(default=None, max_length=200)
    # dicom.convert: add series converted by the current readers to a dataset whose committed
    # series came from other reader versions (DCM-31); recorded with the run
    allow_mixed_versions: bool | None = None


class TaskRunCounts(BaseModel):
    items: int = 0
    ok: int = 0
    failed: int = 0
    skipped: int = 0
    pending: int = 0


class TaskRunInput(BaseModel):
    item_id: str
    image_fp: str | None = None
    seg_id: str | None = None
    mask_fp: str | None = None
    removed_labels: list[int] = Field(default_factory=list)


class TaskRunOutput(BaseModel):
    kind: str  # mask, image, annotations, features, metadata, segmentation_set, import, table
    item_id: str | None = None
    ref: str | None = None  # DERIVED:… for volumes; project-relative path for tabular outputs
    seg_id: str | None = None
    sha256: str | None = None
    detail: str | None = None


class TaskRef(BaseModel):
    id: str
    version: str
    manifest_hash: str


class TaskControl(BaseModel):
    control: Literal[1] = 1
    id: str
    action: Literal["pause", "cancel"]
    job_id: str
    attempt: str | None = None
    requested_at: str
    deadline_mono: float
    acknowledged_at: str | None = None


class TaskRunSummary(BaseModel):
    run_id: str
    task: TaskRef
    name: str
    status: TaskRunStatus
    created_at: str
    started_at: str | None = None
    finished_at: str | None = None
    reviewer: str | None = None
    origin: Origin | None = None
    job_id: str | None = None
    counts: TaskRunCounts = Field(default_factory=TaskRunCounts)
    attempts: int = 0
    error: str | None = None
    supervised: bool = False
    archived: bool = False
    execution: dict[str, Any] | None = None
    control: TaskControl | None = None


class TaskRunListItem(TaskRunSummary):
    """A run list row; a radiomics.pyradiomics row carries its radiomics run summary."""

    radiomics: RunSummary | None = None
    # Rewrites of its files by recycle or restore after it ended; `counts` stay as recorded
    amendments: int = 0


class TaskRunRecord(TaskRunSummary):
    """`tasks/runs/{run_id}/run.json`."""

    runtime: Literal["builtin", "external"]
    settings: dict[str, Any]
    settings_hash: str
    selection: TaskSelection
    item_ids: list[str] = Field(default_factory=list)
    inputs: list[TaskRunInput] = Field(default_factory=list)
    versions: dict[str, str] = Field(default_factory=dict)
    provenance: dict[str, Any] = Field(default_factory=dict)
    phase_run_id: str | None = None
    identity: dict[str, Any] = Field(default_factory=dict)
    manifest_snapshot: TaskManifest | None = None
    output_dir: str | None = None  # absolute, inside the project's derived root
    outputs: list[TaskRunOutput] = Field(default_factory=list)
    resume_request_id: str | None = None
    progress_cursor: int = 0
    progress_done: int = 0


class TaskRunProgress(BaseModel):
    done: int
    total: int
    eta_s: float | None = None
    stage: str | None = None
    stage_done: int = 0
    stage_total: int = 0
    bytes_done: int | None = Field(default=None, ge=0)
    bytes_total: int | None = Field(default=None, ge=0)
    bytes_per_s: int | None = Field(default=None, ge=1)


class TaskResourceWait(BaseModel):
    reason: str
    required_mb: int | None = None
    budget_mb: int | None = None
    remedy: str | None = None


class TaskRunDetail(TaskRunRecord):
    progress: TaskRunProgress | None = None
    conversion_time: ConversionTimeEstimate | None = None
    resource_wait: TaskResourceWait | None = None
    # radiomics.pyradiomics runs live in `radiomics/runs/`: their own run record
    radiomics: RunDetail | None = None


class TaskRunStarted(BaseModel):
    run_id: str
    job_id: str | None
    status: TaskRunStatus


class RunAttemptControl(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_attempt: int | None = Field(default=None, ge=0)


class RunResume(RunAttemptControl):
    accept_changes: bool = Field(
        default=False,
        description="Resume although the task code, manifest or app release changed since the "
        "last attempt; the exception is recorded in the run's provenance",
    )


class TaskItemError(BaseModel):
    item_id: str
    status: ItemState
    message: str = ""
    radiomics: RunError | None = None  # radiomics.pyradiomics: its error row (label, cause)
