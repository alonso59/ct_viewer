"""Task run records, constants and the service base.

Run records live in `tasks/runs/{run_id}/` (`run.json` through the shared `jobs.runs.RunStore`,
`items.jsonl`, `log.jsonl`); the service is split along its sections, each a base class of the
next: records → selection → jobspec → estimate → registration → driver → service.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final

from app.config import Settings
from app.core.errors import JobConflict, ValidationProblem, issue_errors
from app.core.fsio import iter_jsonl
from app.core.locks import ProjectLocks
from app.events.bus import EventBus
from app.ingest.store import IndexStore
from app.jobs.manager import JobManager
from app.jobs.runs import RunStore
from app.projects.service import Workspace
from app.tasks.dicom_execution import attempt_job_dir
from app.tasks.dry_run import DICOM_CONVERT
from app.tasks.models import (
    RESUMABLE_TASK_RUN,
    TERMINAL_TASK_RUN,
    TaskInfo,
    TaskManifest,
    TaskRunOutput,
    TaskRunRecord,
)
from app.tasks.radiomics_task import RadiomicsTask
from app.tasks.registry import Registry
from app.tasks.schema import normalize, settings_hash


def hashed(settings: dict[str, Any]) -> dict[str, Any]:
    """Settings that identify a run's result. Where it ran is not one: the same run may be
    repeated on other resources."""
    return {name: value for name, value in settings.items() if name != "compute_profile"}


TASKS: Final = "tasks"
RUNS: Final = "runs"
ITEMS: Final = "items.jsonl"  # per-item outcomes of every attempt (last line per item wins)
LOGS: Final = "log.jsonl"
LEDGER: Final = Path("derived") / "runs.jsonl"
ANNOTATIONS: Final = "annotations.jsonl"
CANCEL_GRACE_S: Final = 30.0


def validated_settings(m: TaskManifest, raw: dict[str, Any]) -> tuple[dict[str, Any], str]:
    """Authoritative validation: 422 with field issues, else normalized settings and their hash."""
    norm, issues = normalize(m.settings_schema, m.defaults, raw)
    errors = issue_errors(issues, ["body", "settings"])
    if errors:
        raise ValidationProblem(f"Invalid settings for {m.id}", errors=errors)
    return norm, settings_hash(m.id, m.version, hashed(norm))


def item_outcomes(run_dir: Path) -> dict[str, dict[str, Any]]:
    """item_id → last outcome line over all attempts."""
    out: dict[str, dict[str, Any]] = {}
    for row in iter_jsonl(run_dir / ITEMS):
        out[str(row["item_id"])] = row
    return out


def dicom_history(run_dir: Path, attempt: int) -> tuple[dict[str, dict[str, Any]], int]:
    """Recover outcomes from native attempts, including events never relayed before API death."""
    try:
        jobs: dict[int, Path] = {}
        for job in (run_dir / "attempts").iterdir():
            job = attempt_job_dir(job)
            path = job / "job.json"
            if not path.exists() and not (job / "progress.jsonl").exists():
                continue  # A reserved attempt may never have reached dispatch.
            spec = json.loads(path.read_text(encoding="utf-8"))
            epoch = spec.get("attempt", 1)
            if (
                spec.get("run_id") != run_dir.name
                or spec.get("task", {}).get("id") != DICOM_CONVERT
                or type(epoch) is not int
                or epoch < 1
            ):
                raise ValueError("Invalid attempt identity")
            if epoch > attempt:
                continue
            if epoch in jobs:
                raise ValueError("Duplicate attempt identity")
            jobs[epoch] = job
        out: dict[str, dict[str, Any]] = {}
        total = 0
        for _, job in sorted(jobs.items()):
            progress = job / "progress.jsonl"
            if not progress.exists():
                continue
            with progress.open("rb") as fh:
                for raw in fh:
                    if not raw.endswith(b"\n"):
                        break  # A torn last event was never acknowledged.
                    event = json.loads(raw)
                    if not isinstance(event, dict):
                        raise ValueError("Invalid progress event")
                    if event.get("t") == "total":
                        value = event.get("n")
                        if type(value) is not int or value < 0:
                            raise ValueError("Invalid series total")
                        total = value
                    if event.get("t") == "item":
                        iid = event.get("item_id")
                        if (
                            not isinstance(iid, str)
                            or not iid
                            or event.get("status") not in {"ok", "failed", "skipped"}
                        ):
                            raise ValueError("Invalid outcome")
                        out[iid] = event
        return out, total
    except (OSError, ValueError, TypeError, AttributeError) as exc:
        raise JobConflict(
            "Conversion outcomes are unavailable or inconsistent; "
            "review retained attempts before retry"
        ) from exc


def default_seg_id(task_id: str, run_id: str) -> str:
    """`{task-short}-{run_id[:8]}`, lower-cased to the seg_id slug."""
    short = task_id.rsplit(".", 1)[-1].lower()
    return f"{short}-{run_id[:8].lower()}"


@dataclass
class Live:
    """Per-attempt driver state."""

    pid: str
    rid: str
    run_dir: Path
    job_dir: Path
    manifest: TaskManifest
    done: int = 0
    registered: bool = False
    outputs: list[TaskRunOutput] = field(default_factory=list)
    cancel_sent: bool = False
    dataset_dir: Path | None = None
    set_total: Callable[[int], None] | None = None
    seen_events: set[str] = field(default_factory=set)
    seen_items: set[str] = field(default_factory=set)
    # fixed for the attempt, so per-output validation need not re-read run.json
    output_dir: str | None = None
    target_seg: str = ""
    ledgered: set[tuple[str | None, str | None]] | None = None  # (ref, sha256) in the ledger


class TaskBase:
    """Dependencies, run records (`jobs.runs.RunStore`) and job folders of the task service."""

    def __init__(
        self,
        settings: Settings,
        registry: Registry,
        workspace: Workspace,
        store: IndexStore,
        jobs: JobManager,
        bus: EventBus,
        locks: ProjectLocks,
    ) -> None:
        self.settings = settings
        self.registry = registry
        self.workspace = workspace
        self.store = store
        self.jobs = jobs
        self.bus = bus
        self.locks = locks
        self.runs = RunStore(
            TaskRunRecord,
            self._runs_dir,
            jobs,
            locks,
            terminal=TERMINAL_TASK_RUN,
            resumable=RESUMABLE_TASK_RUN,
            noun="Task run",
        )
        from app.tasks.dicom_phase import PhaseRuns

        self.phase_runs = PhaseRuns(settings, registry, workspace, store, jobs, bus, locks)

    @property
    def queue_dir(self) -> Path:
        return self.settings.workspace_root / "queue"

    def _info(self, info: TaskInfo) -> TaskInfo:
        from app.tasks.catalog import task_info

        return task_info(info, self.queue_dir)

    def _runs_dir(self, pid: str) -> Path:
        return self.workspace.project_dir(pid) / TASKS / RUNS

    def job_dir(self, m: TaskManifest, job_id: str) -> Path:
        root = self.settings.workspace_root
        if m.runtime.type == "external":
            return root / "queue" / job_id
        return root / ".scratch" / "jobs" / job_id

    def _radiomics(self) -> RadiomicsTask:
        radiomics = RadiomicsTask(self.workspace, self.store, self.jobs, self.bus, self.locks)
        radiomics.queue_dir = self.queue_dir
        return radiomics
