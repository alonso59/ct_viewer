"""The project relay and the workspace relay read the same progress events into the same run
progress, status, resource wait and conversion time."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from app.core.locks import ProjectLocks
from app.jobs.runs import RunStore
from app.tasks import dicom_execution
from app.tasks.dry_run import DICOM_CONVERT
from app.tasks.models import (
    RESUMABLE_TASK_RUN,
    TERMINAL_TASK_RUN,
    TaskRef,
    TaskResourceWait,
    TaskRunProgress,
    TaskRunRecord,
    TaskSelection,
)
from app.tasks.records import Live
from app.tasks.service import TaskService
from app.tasks.workspace_runs import WorkspaceRun, WorkspaceTasks

RID = "01J0000000000000000000000A"
JOB = "01J0000000000000000000000B"
WAIT = {"reason": "dicom_memory", "required_mb": 900, "budget_mb": 512, "remedy": "raise"}
ESTIMATE = {"basis": "unknown", "confidence": "unknown", "sample_count": 0, "remaining_units": 3}


def progress(**fields: Any) -> dict[str, Any]:
    return TaskRunProgress.model_validate({"done": 0, "total": 0, **fields}).model_dump()


# events → (progress, status, resource_wait, conversion_time) both relays must record
DICOM_CASES: dict[str, tuple[list[dict[str, Any]], dict[str, Any], str, Any, Any]] = {
    "total": ([{"t": "total", "n": 5}], progress(total=5), "running", None, None),
    "items count only ok": (
        [
            {"t": "item", "item_id": "a", "status": "ok"},
            {"t": "item", "item_id": "b", "status": "failed", "message": "bad"},
            {"t": "item", "item_id": "c", "status": "skipped"},
        ],
        progress(done=1),
        "running",
        None,
        None,
    ),
    "bytes": (
        [{"t": "bytes", "done": 10, "total": 40, "fresh_bytes": 10, "fresh_seconds": 2}],
        progress(bytes_done=10, bytes_total=40, bytes_per_s=5),
        "running",
        None,
        None,
    ),
    "conversion time": (
        [{"t": "conversion_time", "estimate": ESTIMATE}],
        progress(),
        "running",
        None,
        ESTIMATE,
    ),
    "stage": (
        [{"t": "stage", "stage": "reading", "done": 3, "total": 9}],
        progress(stage="reading", stage_done=3, stage_total=9),
        "running",
        None,
        None,
    ),
    "waiting for resources": (
        [{"t": "stage", "stage": "waiting_for_resources", "resource_wait": WAIT}],
        progress(stage="waiting_for_resources"),
        "waiting_for_resources",
        WAIT,
        None,
    ),
    "admitted after waiting": (
        [
            {"t": "stage", "stage": "waiting_for_resources", "resource_wait": WAIT},
            {"t": "stage", "stage": "admitted"},
        ],
        progress(stage="admitted"),
        "running",
        None,
        None,
    ),
}


class Handle:
    stopped = False

    def __init__(self, events: list[dict[str, Any]], job_dir: Path) -> None:
        self.events, self.job_dir = events, job_dir

    def set_total(self, n: int) -> None: ...

    def set_done(self, n: int) -> None: ...

    def set_status(self, status: str) -> None: ...

    async def run_in_worker(self, *_: Any) -> dict[str, Any]:
        return emit(self.job_dir, self.events)


def emit(job_dir: Path, events: list[dict[str, Any]]) -> dict[str, Any]:
    job_dir.mkdir(parents=True, exist_ok=True)
    with (job_dir / "progress.jsonl").open("a") as fh:
        fh.writelines(json.dumps(e) + "\n" for e in events)
    return {"exit_code": 0}


def manifest(task_id: str) -> Any:
    return SimpleNamespace(
        id=task_id,
        version="1",
        runtime=SimpleNamespace(type="builtin", entry="pkg.mod:main"),
        resources=SimpleNamespace(gpu="none"),
        outputs=[],
    )


def workspace_relay(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, task_id: str, events: list[dict[str, Any]]
) -> WorkspaceRun:
    tasks = object.__new__(WorkspaceTasks)
    tasks.settings = SimpleNamespace(workspace_root=tmp_path)
    tasks.phase_runs = SimpleNamespace(stage=lambda *_: None)
    run_dir, job_dir = tmp_path / "run", tmp_path / "job"
    run_dir.mkdir(parents=True)
    tasks._write(
        run_dir,
        WorkspaceRun(
            run_id=RID,
            task=TaskRef(id=task_id, version="1", manifest_hash="h"),
            plugin="p",
            name="n",
            status="queued",
            created_at="t",
            source="s",
            dataset_dir="d",
            settings={},
            settings_hash="h",
            job_id=JOB,
        ),
    )

    async def dicom_job(job: Path, **_: Any) -> dict[str, Any]:
        return emit(job, events)

    monkeypatch.setattr(dicom_execution, "run_dicom_job", dicom_job)
    asyncio.run(tasks._drive(Handle(events, job_dir), manifest(task_id), run_dir, job_dir))
    return tasks._read(run_dir)


def project_relay(
    tmp_path: Path, task_id: str, events: list[dict[str, Any]]
) -> tuple[TaskRunRecord, Live]:
    service = object.__new__(TaskService)
    service.locks = ProjectLocks()
    service.runs = RunStore(
        TaskRunRecord,
        lambda pid: tmp_path,
        None,
        service.locks,
        terminal=TERMINAL_TASK_RUN,
        resumable=RESUMABLE_TASK_RUN,
        noun="Task run",
    )
    service.phase_runs = SimpleNamespace(stage=lambda *_: None)
    run_dir = tmp_path / RID
    run_dir.mkdir(parents=True)
    service.runs.write(
        run_dir,
        TaskRunRecord(
            run_id=RID,
            task=TaskRef(id=task_id, version="1", manifest_hash="h"),
            name="n",
            status="running",
            created_at="t",
            job_id=JOB,
            runtime="builtin",
            settings={},
            settings_hash="h",
            selection=TaskSelection(),
        ),
    )
    live = Live("p", RID, run_dir, tmp_path / JOB, manifest(task_id))
    live.set_total = lambda n: None
    asyncio.run(service._on_lines(live, events))
    return service.runs.read(run_dir), live


@pytest.mark.parametrize("case", DICOM_CASES)
def test_both_relays_record_dicom_progress_alike(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, case: str
) -> None:
    events, want_progress, want_status, want_wait, want_time = DICOM_CASES[case]
    run = workspace_relay(tmp_path / "workspace", monkeypatch, DICOM_CONVERT, events)
    rec, _ = project_relay(tmp_path / "project", DICOM_CONVERT, events)
    execution = rec.execution or {}
    wait = execution.get("resource_wait")
    time = execution.get("conversion_time")
    assert TaskRunProgress.model_validate(run.progress).model_dump() == want_progress
    assert execution["progress"] == want_progress
    assert run.status == rec.status == want_status
    assert run.resource_wait == (TaskResourceWait.model_validate(wait) if wait else wait)
    assert (run.resource_wait.model_dump() if run.resource_wait else None) == want_wait
    assert (
        (run.conversion_time.model_dump(exclude_none=True) if run.conversion_time else None)
        == ({k: v for k, v in time.items() if v is not None} if time else None)
        == want_time
    )


def test_both_relays_count_every_item_of_other_tasks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    events = [
        {"t": "item", "item_id": "a", "status": "ok"},
        {"t": "item", "item_id": "b", "status": "failed", "message": "bad"},
    ]
    run = workspace_relay(tmp_path / "workspace", monkeypatch, "segment.threshold", events)
    rec, live = project_relay(tmp_path / "project", "segment.threshold", events)
    assert run.progress["done"] == live.done == 2
    assert rec.execution is None
