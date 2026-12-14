"""Scheduler radiomics parts and recovery remain bound to the API-owned run attempt."""

from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from fastapi.testclient import TestClient

from app.radiomics import worker
from app.tasks.radiomics_task import RadiomicsTask
from tests.test_radiomics_api import post_run, runs_url, sel
from tests.test_radiomics_api import proj as proj

pytest.importorskip("radiomics")


def _part(run_id: str, item_id: str, label: int, value: float = 1.0) -> pa.Table:
    return pa.Table.from_pydict(
        {
            "run_id": [run_id],
            "item_id": [item_id],
            "case_id": ["case_00030"],
            "scan_idx": ["01"],
            "scope": ["complete"],
            "side": ["-"],
            "phase": ["NP"],
            "label": [label],
            "image_type": ["Original"],
            "feature_class": ["firstorder"],
            "feature": ["Mean"],
            "value": [value],
            "ibsi_code": [None],
            "ibsi_status": ["not_defined"],
        },
        schema=worker.FEATURE_SCHEMA,
    ).replace_schema_metadata({worker.DIAG_META: b"{}"})


def _unit(run_id: str, item_id: str, label: int = 2) -> dict[str, Any]:
    return {
        "key": worker.unit_key(item_id, label),
        "run_id": run_id,
        "item": {"item_id": item_id},
        "label": label,
    }


def _stage(
    job: Path,
    run_id: str,
    item_id: str,
    *,
    label: int = 2,
    table: pa.Table | None = None,
) -> Path:
    job.mkdir(parents=True, exist_ok=True)
    unit = _unit(run_id, item_id, label)
    (job / worker.JOB_UNITS).write_text(json.dumps(unit) + "\n")
    part = worker.part_path(job / "radiomics", unit["key"])
    part.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(table if table is not None else _part(run_id, item_id, label), part)
    return part


def test_staged_part_identity_and_schema_are_checked_before_promotion(tmp_path: Path) -> None:
    run_dir = tmp_path / "run-1"
    job = tmp_path / "queue" / "job-1"
    item_id = "case_00030.01.complete.-"

    wrong_identity = _stage(job, run_dir.name, item_id, table=_part("another-run", item_id, 2))
    with pytest.raises(ValueError, match="belongs to another unit"):
        RadiomicsTask._collect_parts(run_dir, job)
    assert not worker.part_path(run_dir, worker.unit_key(item_id, 2)).exists()

    wrong_identity.unlink()
    malformed = pa.table({"run_id": [run_dir.name], "item_id": [item_id], "label": [2]})
    _stage(job, run_dir.name, item_id, table=malformed)
    with pytest.raises(ValueError, match="part schema"):
        RadiomicsTask._collect_parts(run_dir, job)
    assert not worker.part_path(run_dir, worker.unit_key(item_id, 2)).exists()


def test_empty_staged_part_must_still_prove_its_unit_identity(tmp_path: Path) -> None:
    run_dir = tmp_path / "run-1"
    job = tmp_path / "queue" / "job-1"
    item_id = "case_00030.01.complete.-"
    empty = pa.Table.from_batches([], schema=worker.FEATURE_SCHEMA).replace_schema_metadata(
        {worker.DIAG_META: b"{}"}
    )
    _stage(job, run_dir.name, item_id, table=empty)

    with pytest.raises(ValueError, match="empty"):
        RadiomicsTask._collect_parts(run_dir, job)
    assert not worker.part_path(run_dir, worker.unit_key(item_id, 2)).exists()


def test_staged_part_cannot_replace_a_committed_part(tmp_path: Path) -> None:
    run_dir = tmp_path / "run-1"
    job = tmp_path / "queue" / "job-1"
    item_id = "case_00030.01.complete.-"
    key = worker.unit_key(item_id, 2)
    committed = worker.part_path(run_dir, key)
    committed.parent.mkdir(parents=True)
    pq.write_table(_part(run_dir.name, item_id, 2, value=7.0), committed)
    original = committed.read_bytes()
    _stage(job, run_dir.name, item_id, table=_part(run_dir.name, item_id, 2, value=1.0))

    with pytest.raises(ValueError, match="committed radiomics part changed"):
        RadiomicsTask._collect_parts(run_dir, job)
    assert committed.read_bytes() == original


def test_recovery_follows_recorded_queue_identity_before_publication(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    run_id, job_id = "run-1", "01M7A8C8KXW2WYNJ3CXR7HBABV"
    run_dir = tmp_path / "runs" / run_id
    job_dir = tmp_path / "queue" / job_id
    job_dir.mkdir(parents=True)
    pending = {"run_id": run_id, "job_id": job_id, "output_dir": str(job_dir)}
    (job_dir / "pending-job.json").write_text(json.dumps(pending))

    class Runs:
        def run_dirs(self, _pid: str) -> list[Path]:
            return [run_dir]

        def read(self, _run_dir: Path) -> Any:
            return SimpleNamespace(compute_profile="cpu", job_id=job_id, status="queued")

        def job(self, _job_id: str) -> None:
            return None

    submitted: list[Any] = []
    task = object.__new__(RadiomicsTask)
    task.queue_dir = job_dir.parent
    task.runs = Runs()
    task.jobs = SimpleNamespace(submit=submitted.append)
    monkeypatch.setattr(task, "_follower", lambda pid, path, identity, spec: (identity, spec))

    asyncio.run(task.recover("project-1"))

    assert submitted == [(job_id, pending)]


def test_superseded_follower_never_promotes_its_staged_part(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    run_id, old_job, item_id = "run-1", "old-job", "case_00030.01.complete.-"
    run_dir = tmp_path / "runs" / run_id
    job = tmp_path / "queue" / old_job
    _stage(job, run_id, item_id)
    (job / "exit.json").write_text(json.dumps({"code": 0}))

    class Runs:
        def read(self, _run_dir: Path) -> Any:
            return SimpleNamespace(job_id="new-job")

    @asynccontextmanager
    async def lock(_pid: str):
        yield

    task = object.__new__(RadiomicsTask)
    task.queue_dir = job.parent
    task.runs = Runs()
    task.locks = lock
    follower = task._follower("project-1", run_dir, old_job, None)
    monkeypatch.setattr(
        task, "_collect_parts", lambda *_args: pytest.fail("stale attempt promoted parts")
    )

    class Handle:
        stopped = False

        def set_total(self, _total: int) -> None:
            pass

        def set_done(self, _done: int) -> None:
            pass

    with pytest.raises(RuntimeError, match="superseded"):
        asyncio.run(follower.driver(Handle()))
    assert not worker.part_path(run_dir, worker.unit_key(item_id, 2)).exists()


def test_recovery_does_not_duplicate_an_engine_skip(tmp_path: Path) -> None:
    """RAD-07/08: replaying terminal progress retains a skipped unit exactly once."""
    run_id, job_id, item_id = "run-1", "job-1", "case_00030.01.complete.-"
    run_dir, job = tmp_path / "runs" / run_id, tmp_path / "queue" / job_id
    run_dir.mkdir(parents=True)
    job.mkdir(parents=True)
    (job / worker.JOB_UNITS).write_text(json.dumps(_unit(run_id, item_id)) + "\n")
    skip = {"item_id": item_id, "label": 2, "kind": "skipped", "code": "label_absent"}
    (run_dir / "errors.jsonl").write_text(json.dumps(skip) + "\n")
    (job / "progress.jsonl").write_text(
        json.dumps(
            {
                "item_id": item_id,
                "label": 2,
                "status": "failed",
                "message": "ValueError: Label (999) not present in mask. Choose from [2]",
            }
        )
        + "\n"
    )
    (job / "exit.json").write_text(json.dumps({"code": 0}))
    (job / "result.json").write_text(json.dumps({"status": "completed_with_errors"}))

    @asynccontextmanager
    async def lock(_pid: str):
        yield

    task = object.__new__(RadiomicsTask)
    task.queue_dir = job.parent
    task.runs = SimpleNamespace(read=lambda _: SimpleNamespace(job_id=job_id))
    task.locks = lock
    follower = task._follower("project-1", run_dir, job_id, None)
    handle = SimpleNamespace(stopped=False, set_total=lambda _: None, set_done=lambda _: None)
    asyncio.run(follower.driver(handle))
    assert [json.loads(row) for row in (run_dir / "errors.jsonl").read_text().splitlines()] == [
        skip
    ]


def test_unavailable_cpu_profile_is_refused_before_a_run_is_created(
    client: TestClient, proj: str
) -> None:
    response = post_run(
        client,
        proj,
        {"settings": {"compute_profile": "missing"}, "selection": sel()},
    )
    assert response.status_code == 422
    assert response.json()["errors"][0]["loc"] == ["body", "settings", "compute_profile"]
    assert client.get(runs_url(proj)).json() == []
