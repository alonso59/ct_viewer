"""OPS-20/DCM-17: DICOM source runs retain native ownership across scheduler handoff."""

from __future__ import annotations

import hashlib
import json
import time
import uuid
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.ids import utc_now
from app.tasks import dicom_execution, protocol
from app.tasks.compute import ComputeProfileBody, put
from app.tasks.records import validated_settings
from tests.test_api_ingest import ctx_of
from tests.test_source_operation_conversion import API, prepared_operation
from tests.test_source_operations_api import wait_operation
from tools.dicom_fixtures import write_series

CPU_PROFILE = {
    "id": "cpu-small",
    "name": "Small CPU",
    "account": "lab",
    "partition": "cpu",
    "gpus": 0,
    "cpus": 2,
    "memory_mb": 1024,
    "seconds": 3600,
}


def publish_cpu_runner(workspace: Path) -> None:
    put(
        workspace,
        CPU_PROFILE["id"],
        ComputeProfileBody.model_validate(
            {key: value for key, value in CPU_PROFILE.items() if key != "id"}
        ),
    )
    queue = workspace / "queue"
    (queue / "runners").mkdir(parents=True, exist_ok=True)
    (queue / "runners" / "test-slurm.json").write_text(
        json.dumps(
            {
                "tasks": ["dicom.convert"],
                "pid": 123,
                "at": utc_now(),
                "execution": {
                    "backend": "slurm",
                    "limits": {
                        "cpus": 8,
                        "memory_mb": 8192,
                        "tasks": 32,
                        "seconds": 86400,
                        "gpus": 2,
                    },
                    "scheduler": {
                        "profiles": [
                            {
                                **CPU_PROFILE,
                                "status": "valid",
                                "reason": "",
                                "checked_at": utc_now(),
                                "estimated_start": None,
                            }
                        ]
                    },
                },
            }
        )
    )


@pytest.mark.parametrize("in_project", [True, False])
def test_source_operation_handoff_keeps_profile_hash_and_one_mapped_queue_job(
    tmp_path: Path, in_project: bool
) -> None:
    with prepared_operation(tmp_path, in_project) as prepared:
        client, settings, source, _derived, record, _old_convert = prepared
        source_hashes = {
            path: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in source.rglob("*")
            if path.is_file()
        }
        publish_cpu_runner(settings.workspace_root)
        operation = record["operation_id"]
        updated = client.post(
            f"{API}/{operation}/estimate",
            json={
                "expected_revision": record["revision"],
                "expected_attempt": record["attempt"],
                "settings": {"compute_profile": CPU_PROFILE["id"]},
                "name": "scheduled-source",
            },
        )
        assert updated.status_code == 202, updated.text
        ready = wait_operation(client, operation)
        assert ready["settings"]["compute_profile"] == CPU_PROFILE["id"]
        current = ctx_of(client).source_operations
        task_service = current.tasks if in_project else current.workspace_tasks
        manifest = (
            task_service._manifest("dicom.convert")
            if not in_project
            else task_service.get("dicom.convert").manifest
        )
        assert (
            validated_settings(manifest, {"target_profile": "generic"})[1]
            == validated_settings(
                manifest,
                {"target_profile": "generic", "compute_profile": CPU_PROFILE["id"]},
            )[1]
        )

        request = {
            "expected_revision": ready["revision"],
            "expected_attempt": ready["attempt"],
            "inventory_generation": ready["summary"]["generation"],
            "plan_attempt": ready["plan_attempt"],
            "name": ready["dataset_name"],
        }
        first = client.post(f"{API}/{operation}/convert", json=request)
        assert first.status_code == 202, first.text
        native = None
        for _ in range(300):
            record = client.get(f"{API}/{operation}").json()
            if record.get("conversion_run"):
                native = record["conversion_run"]
                break
            time.sleep(0.02)
        assert native is not None, json.dumps(record, indent=2)
        assert native["settings"]["compute_profile"] == CPU_PROFILE["id"]
        run_dir = (
            current.tasks.runs.run_dir(record["project_id"], native["run_id"])
            if in_project
            else current.workspace_tasks._find(native["run_id"])
        )
        attempt_dir = run_dir / "attempts" / native["job_id"]
        mapping = json.loads((attempt_dir / "scheduler-job.json").read_text())
        job = settings.workspace_root / "queue" / native["job_id"]
        assert mapping == {"path": str(job)}
        spec = json.loads((job / "job.json").read_text())
        assert spec["settings"]["compute_profile"] == CPU_PROFILE["id"]
        assert spec["run_id"] == native["run_id"] and spec["job_id"] == native["job_id"]
        repeated = client.post(f"{API}/{operation}/convert", json=request)
        assert repeated.status_code == 202, repeated.text
        assert repeated.json()["conversion_run"]["job_id"] == native["job_id"]
        queued = [
            path
            for path in (settings.workspace_root / "queue").iterdir()
            if path.is_dir() and (path / "job.json").is_file()
        ]
        assert [path.name for path in queued] == [native["job_id"]]
        assert {
            path: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in source.rglob("*")
            if path.is_file()
        } == source_hashes


def test_reserved_project_conversion_keeps_scheduler_after_pre_dispatch_crash(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.ids import new_ulid
    from app.tasks.models import TaskRunRequest

    with prepared_operation(tmp_path, True) as prepared:
        client, settings, source, _derived, operation, _request = prepared
        publish_cpu_runner(settings.workspace_root)
        service = ctx_of(client).source_operations.tasks
        run_id = new_ulid()
        request = TaskRunRequest.model_validate(
            {
                "task_id": "dicom.convert",
                "settings": {"compute_profile": CPU_PROFILE["id"], "phase_analyzer": False},
                "selection": {"source": str(source)},
            }
        )

        async def start() -> Any:
            return await service.start(operation["project_id"], request, None, run_id=run_id)

        async def crash(*args: Any, **kwargs: Any) -> Any:
            raise RuntimeError("stopped before dispatch")

        assert client.portal is not None
        with monkeypatch.context() as patch:
            patch.setattr(service, "_submit", crash)
            with pytest.raises(RuntimeError, match="stopped before dispatch"):
                client.portal.call(start)
        record = service.runs.read(service.runs.run_dir(operation["project_id"], run_id))
        assert record.job_id is None and record.attempts == 0
        started = client.portal.call(start)
        job = settings.workspace_root / "queue" / started.job_id
        for _ in range(100):
            if (job / "job.json").is_file():
                break
            time.sleep(0.02)
        assert (job / "job.json").is_file()
        persisted = service.runs.read(service.runs.run_dir(operation["project_id"], run_id))
        assert persisted.runtime == "external" and persisted.attempts == 1
        assert (
            json.loads((job / "job.json").read_text())["settings"]["compute_profile"]
            == CPU_PROFILE["id"]
        )


def test_project_recovery_attaches_recorded_attempt_without_a_runner_heartbeat(
    tmp_path: Path,
) -> None:
    from app.main import create_app

    with prepared_operation(tmp_path, True) as prepared:
        client, settings, source, _derived, operation, _request = prepared
        publish_cpu_runner(settings.workspace_root)
        response = client.post(
            f"/api/v1/projects/{operation['project_id']}/task-runs",
            json={
                "task_id": "dicom.convert",
                "settings": {"compute_profile": CPU_PROFILE["id"], "phase_analyzer": False},
                "selection": {"source": str(source)},
            },
        )
        assert response.status_code == 202, response.text
        job_id = response.json()["job_id"]
        job = settings.workspace_root / "queue" / job_id
        for _ in range(100):
            if (job / "job.json").is_file():
                break
            time.sleep(0.02)
        assert (job / "job.json").is_file()
        (settings.workspace_root / "queue/runners/test-slurm.json").unlink()
    with TestClient(create_app(settings, inline_jobs=True)) as recovered:
        assert ctx_of(recovered).jobs.get(job_id).status not in {"failed", "interrupted"}
        assert [path.parent.name for path in job.parent.glob("*/job.json")] == [job_id]


def test_scheduled_wrapper_uses_profile_limits_without_mutating_job_or_source(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.tasks import scheduled_dicom

    source = tmp_path / "source"
    write_series(source, shape=(3, 3, 3), marker=(1, 1, 2))
    source_hashes = {
        path: hashlib.sha256(path.read_bytes()).hexdigest()
        for path in source.rglob("*")
        if path.is_file()
    }
    workspace = tmp_path / "workspace"
    job = workspace / "queue" / "01AAAAAAAAAAAAAAAAAAAAAAAA"
    output = tmp_path / "dataset"
    run_output = tmp_path / "run"
    run_output.mkdir()
    protocol.write_job(
        job,
        {
            "task": {"id": "dicom.convert", "version": "1"},
            "settings": {
                "compute_profile": CPU_PROFILE["id"],
                "phase_analyzer": False,
                "convert_excluded": True,
            },
            "context": {
                "phase_vocabulary": [],
                "packs": [],
                "target_profile": "generic",
                "labels": {},
            },
            "items": [],
            "rows": [],
            "source": {"path": str(source)},
            "output_dir": str(run_output),
            "dataset_dir": str(output),
            "dataset_ref": "DERIVED:dataset",
            "project_id": "",
            "workspace": True,
            "attempt": 1,
            "run_id": "01BBBBBBBBBBBBBBBBBBBBBBBB",
            "mode": "run",
            "dicom_process_protocol": 1,
            "dicom_runtime": {
                "memory_mb": 1536,
                "cpu_threads": 3,
                "workers": 2,
                "header_mb": 12,
                "inventory_mb": 777,
                "batch_size": 23,
                "cleanup_seconds": 7.5,
                "inventory_total_mb": 2048,
                "job_workers": 2,
            },
        },
    )
    before = (job / "job.json").read_bytes()
    (job / "attempt.json").write_text(
        json.dumps({"attempt": str(uuid.uuid4()), "profile": CPU_PROFILE})
    )
    fake_home = tmp_path / "fake-home"
    fake_home.mkdir()
    (fake_home / ".env").write_text("DICOM_MEMORY_MB=7\nDICOM_CPU_THREADS=1\n")
    monkeypatch.setenv("HOME", str(fake_home))

    config_seen: dict[str, Any] = {}
    run_native = scheduled_dicom.run_dicom_job

    async def capture_settings(*args: Any, **kwargs: Any) -> dict[str, Any]:
        config = kwargs["settings"]
        config_seen.update(
            {
                "memory": config.dicom_memory_mb,
                "cpus": config.dicom_cpu_threads,
                "workers": config.dicom_workers,
                "header": config.dicom_header_mb,
                "inventory": config.dicom_inventory_mb,
                "inventory_total": config.dicom_inventory_total_mb,
                "batch": config.dicom_batch_size,
                "cleanup": config.dicom_cleanup_seconds,
                "job_workers": config.job_workers,
            }
        )
        return await run_native(*args, **kwargs)

    monkeypatch.setattr(scheduled_dicom, "run_dicom_job", capture_settings)
    assert scheduled_dicom.run(str(job)) == 0
    assert (job / "job.json").read_bytes() == before
    assert config_seen == {
        "memory": CPU_PROFILE["memory_mb"],
        "cpus": CPU_PROFILE["cpus"],
        "workers": 2,
        "header": 12,
        "inventory": 777,
        "inventory_total": 2048,
        "batch": 23,
        "cleanup": 7.5,
        "job_workers": 2,
    }
    resources = json.loads((job / "resources.json").read_text())
    assert resources["cpu_threads"] == CPU_PROFILE["cpus"]
    assert resources["memory_mb"] == CPU_PROFILE["memory_mb"]
    assert resources["workers"] == 2
    assert resources["header_mb"] == 12
    assert resources["inventory_mb"] == 777
    assert resources["batch_size"] == 23
    assert resources["cleanup_seconds"] == 7.5
    assert json.loads((job / "result.json").read_text())["status"] == "completed"
    outputs = list((output / "nifti").glob("*.nii.gz"))
    assert outputs
    assert all(hashlib.sha256(path.read_bytes()).hexdigest() for path in outputs)
    assert {
        path: hashlib.sha256(path.read_bytes()).hexdigest()
        for path in source.rglob("*")
        if path.is_file()
    } == source_hashes


def test_scheduler_cleanup_requires_matching_supervised_exit_and_rejects_bad_mapping(
    tmp_path: Path,
) -> None:
    workspace = tmp_path / "workspace"
    job_id = "01AAAAAAAAAAAAAAAAAAAAAAAA"
    run_id = "01BBBBBBBBBBBBBBBBBBBBBBBB"
    job = workspace / "queue" / job_id
    attempt_dir = tmp_path / "project" / "tasks" / "runs" / run_id / "attempts" / job_id
    protocol.write_job(
        job,
        {
            "task": {"id": "dicom.convert", "version": "1"},
            "settings": {"compute_profile": CPU_PROFILE["id"]},
            "job_id": job_id,
            "run_id": run_id,
            "attempt": 1,
        },
    )
    dicom_execution.map_scheduler_attempt(attempt_dir, job)
    boot = str(uuid.uuid4())
    (job / "process.json").write_text(
        json.dumps(
            {
                "attempt": 1,
                "pid": 999999,
                "group": 999999,
                "start": "1",
                "namespace": "pid:[999999]",
                "boot": boot,
            }
        )
    )
    scheduler_attempt = str(uuid.uuid4())
    (job / "attempt.json").write_text(json.dumps({"attempt": scheduler_attempt}))
    (job / "exit.json").write_text(json.dumps({"attempt": 1, "cleanup_verified": True, "code": 0}))
    assert not dicom_execution.attempt_cleaned(job, 1)
    assert not dicom_execution.attempt_cleaned(attempt_dir, 1)
    (job / "exit.json").write_text(
        json.dumps({"attempt": scheduler_attempt, "cleanup_verified": False, "code": 0})
    )
    assert not dicom_execution.attempt_cleaned(job, 1)
    (job / "exit.json").write_text(
        json.dumps({"attempt": scheduler_attempt, "cleanup_verified": True, "code": 0})
    )
    assert dicom_execution.attempt_cleaned(job, 1)
    assert dicom_execution.attempt_cleaned(attempt_dir, 1)
    (attempt_dir / "scheduler-job.json").write_text(
        json.dumps({"path": str(tmp_path / "elsewhere" / job_id)})
    )
    assert not dicom_execution.attempt_cleaned(attempt_dir, 1)


def test_scheduler_inventory_copy_is_local_and_preserves_durable_database(tmp_path: Path) -> None:
    import sqlite3
    from contextlib import closing

    from app.tasks.dicom_worker import conversion_inventory_path

    durable = tmp_path / "inventory.sqlite"
    with closing(sqlite3.connect(durable)) as connection:
        connection.execute("CREATE TABLE state (value TEXT)")
        connection.execute("INSERT INTO state VALUES ('original')")
        connection.commit()
    spec = {"source_inventory": {"path": str(durable)}, "settings": {"compute_profile": "cpu"}}
    with conversion_inventory_path(spec) as local:
        assert local != durable and local.is_file()
        with closing(sqlite3.connect(local)) as connection:
            assert connection.execute("SELECT value FROM state").fetchone() == ("original",)
            connection.execute("UPDATE state SET value='local'")
            connection.commit()
    assert not local.exists()
    with closing(sqlite3.connect(durable)) as connection:
        assert connection.execute("SELECT value FROM state").fetchone() == ("original",)


def test_workspace_restart_adopts_queued_job_without_marking_it_interrupted(
    tmp_path: Path,
) -> None:
    source, derived = tmp_path / "source", tmp_path / "derived"
    write_series(source, shape=(3, 3, 3), marker=(1, 1, 2))
    derived.mkdir()
    from app.config import Settings
    from app.main import create_app

    settings = Settings(
        workspace_root=tmp_path / "workspace",
        allowed_data_roots=str(source),
        allowed_derived_roots=str(derived),
        dicom_memory_mb=1024,
        _env_file=None,
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        publish_cpu_runner(settings.workspace_root)
        response = client.post(
            "/api/v1/task-runs",
            json={
                "task_id": "dicom.convert",
                "settings": {"compute_profile": CPU_PROFILE["id"], "phase_analyzer": False},
                "selection": {"source": str(source)},
                "name": "scheduled",
            },
        )
        assert response.status_code == 202, response.text
        run_id, job_id = response.json()["run_id"], response.json()["job_id"]
        queue_job = settings.workspace_root / "queue" / job_id
        assert (queue_job / "job.json").is_file()
        (queue_job / "claim").write_text(json.dumps({"runner_id": "test-slurm", "pid": 123}))
        (queue_job / "attempt.json").write_text(
            json.dumps({"attempt": str(uuid.uuid4()), "profile": CPU_PROFILE, "state": "running"})
        )
    with TestClient(create_app(settings, inline_jobs=True)) as recovered:
        run = recovered.get(f"/api/v1/task-runs/{run_id}").json()
        assert run["job_id"] == job_id
        assert run["status"] in {"queued", "running"}
        ctx = ctx_of(recovered)
        assert ctx.jobs.get(job_id).status not in {"interrupted", "failed"}
        queued = [
            path
            for path in (settings.workspace_root / "queue").iterdir()
            if path.is_dir() and (path / "job.json").is_file()
        ]
        assert [path.name for path in queued] == [job_id]


def test_workspace_restart_publishes_saved_pending_job_with_same_identity(
    tmp_path: Path,
) -> None:
    source, derived = tmp_path / "source", tmp_path / "derived"
    write_series(source, shape=(3, 3, 3), marker=(1, 1, 2))
    derived.mkdir()
    from app.config import Settings
    from app.main import create_app

    settings = Settings(
        workspace_root=tmp_path / "workspace",
        allowed_data_roots=str(source),
        allowed_derived_roots=str(derived),
        dicom_memory_mb=1024,
        _env_file=None,
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        publish_cpu_runner(settings.workspace_root)
        response = client.post(
            "/api/v1/task-runs",
            json={
                "task_id": "dicom.convert",
                "settings": {"compute_profile": CPU_PROFILE["id"], "phase_analyzer": False},
                "selection": {"source": str(source)},
                "name": "scheduled-pending",
            },
        )
        assert response.status_code == 202, response.text
        run_id, job_id = response.json()["run_id"], response.json()["job_id"]
        queue_job = settings.workspace_root / "queue" / job_id
        pending_path = queue_job / "pending-job.json"
        pending = json.loads(pending_path.read_text())
        (queue_job / "job.json").unlink()

    with TestClient(create_app(settings, inline_jobs=True)) as recovered:
        run = recovered.get(f"/api/v1/task-runs/{run_id}").json()
        assert run["job_id"] == job_id and run["status"] in {"queued", "running"}
        assert json.loads((queue_job / "job.json").read_text()) == {
            "protocol": protocol.PROTOCOL,
            **pending,
        }
        assert json.loads(pending_path.read_text()) == pending
        assert ctx_of(recovered).jobs.get(job_id).status not in {"interrupted", "failed"}
        queued = [
            path
            for path in (settings.workspace_root / "queue").iterdir()
            if path.is_dir() and (path / "job.json").is_file()
        ]
        assert [path.name for path in queued] == [job_id]


def test_in_app_planning_with_a_profile_uses_native_cleanup(tmp_path: Path) -> None:
    job = tmp_path / "operations" / "attempts" / "1"
    protocol.write_job(
        job,
        {
            "task": {"id": "dicom.convert"},
            "settings": {"compute_profile": "cpu"},
            "attempt": 1,
            "mode": "estimate",
            "dicom_process_protocol": 1,
        },
    )
    (job / "exit.json").write_text(json.dumps({"attempt": 1, "cleanup_verified": True}))
    assert dicom_execution.attempt_cleaned(job, 1)
