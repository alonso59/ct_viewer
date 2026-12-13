"""D01/D08/D12, API-69: durable detection reuses the completed header inventory."""

from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.sources import formats
from tests.test_source_operations_api import wait_operation
from tests.test_sources import ct, nii
from tools.dicom_fixtures import write_series

API = "/api/v1/source-operations"


@pytest.mark.parametrize(
    ("target", "kind", "adapter"),
    [
        ("mixed", "folder", "nifti-files"),
        ("nifti", "file", "nifti-files"),
        ("npy", "file", "open"),
        ("dicom", "file", "dicom.convert"),
        ("metadata", "folder", "metadata-v1"),
    ],
)
def test_durable_detection_survives_restart_without_rescanning(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, target: str, kind: str, adapter: str
) -> None:
    source = tmp_path / "source"
    image = nii(source / "image.nii.gz", ct())
    np.save(source / "array.npy", np.zeros((3, 4, 5), dtype=np.int16))
    write_series(source / "deep/nested/series", shape=(3, 3, 3), marker=(1, 1, 2))
    (source / "notes.txt").write_text("synthetic non-image")
    (source / "source.json").write_text("{}")
    if target == "metadata":
        (source / "metadata.jsonl").write_text("")
    if target == "mixed":
        for index in range(120):
            nii(source / "nested" / f"image-{index:03}.nii.gz", ct())
    path = {
        "nifti": image,
        "npy": source / "array.npy",
        "dicom": next((source / "deep/nested/series").iterdir()),
    }.get(target, source)
    settings = Settings(
        workspace_root=tmp_path / "workspace", allowed_data_roots=str(source), _env_file=None
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        created = client.post(
            API, json={"path": str(path), "purpose": "discover", "idempotency_key": "detection-123"}
        )
        assert created.status_code == 202, created.text
        oid = created.json()["operation_id"]
        completed = wait_operation(client, oid)
        assert completed["status"] == "completed", completed
        first = client.get(f"{API}/{oid}/detection")
        assert first.status_code == 200, first.text
        assert first.json()["kind"] == kind
        assert first.json()["candidates"][0]["adapter"] == adapter
        if target == "mixed":  # up to 50 NIfTI samples spread over the folder
            assert len(first.json()["candidates"][0]["sample"]) == 50

    def forbidden(*args: object, **kwargs: object) -> object:
        raise AssertionError("Detection rescanned source files after durable discovery")

    monkeypatch.setattr(formats, "scan", forbidden)
    monkeypatch.setattr(formats, "classify", forbidden)
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        response = client.get(f"{API}/{oid}/detection")
        assert response.status_code == 200, response.text
        assert response.json() == first.json()
        repeated = client.get(f"{API}/{oid}/detection")
        assert repeated.json() == response.json()
        assert client.get("/api/v1/projects").json() == []
        assert client.get("/api/v1/task-runs").json() == []


def test_durable_detection_refuses_missing_inventory_without_creating_a_replacement(
    tmp_path: Path,
) -> None:
    source = tmp_path / "source"
    nii(source / "image.nii.gz", ct())
    settings = Settings(
        workspace_root=tmp_path / "workspace", allowed_data_roots=str(source), _env_file=None
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        created = client.post(
            API,
            json={
                "path": str(source),
                "purpose": "discover",
                "idempotency_key": "missing-inventory",
            },
        )
        oid = created.json()["operation_id"]
        assert wait_operation(client, oid)["status"] == "completed"
        database = settings.workspace_root / "plugins/dicom/operations" / oid / "inventory.sqlite"
        database.unlink()
        response = client.get(f"{API}/{oid}/detection")
        assert response.status_code == 409, response.text
        assert response.json()["actions"] == ["choose_another_path", "home"]
        assert not database.exists()


def test_unfinished_and_cancelled_discovery_offer_no_complete_detection(tmp_path: Path) -> None:
    """D08/D13: never present a queued or cancelled inventory as ready for import."""
    import fcntl

    source = tmp_path / "source"
    nii(source / "image.nii.gz", ct())
    settings = Settings(
        workspace_root=tmp_path / "workspace", allowed_data_roots=str(source), _env_file=None
    )  # type: ignore[call-arg]
    lock = settings.workspace_root / "plugins/dicom/execution.lock"
    lock.parent.mkdir(parents=True)
    with lock.open("a+") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        with TestClient(create_app(settings, inline_jobs=True)) as client:
            created = client.post(
                API,
                json={
                    "path": str(source),
                    "purpose": "discover",
                    "idempotency_key": "queued-detection",
                },
            )
            assert created.status_code == 202, created.text
            oid = created.json()["operation_id"]
            response = client.get(f"{API}/{oid}/detection")
            assert response.status_code == 409, response.text
            assert response.json()["actions"] == ["choose_another_path", "home"]
            for _ in range(3):
                current = client.get(f"{API}/{oid}").json()
                cancelled = client.post(
                    f"{API}/{oid}/cancel",
                    json={
                        "expected_revision": current["revision"],
                        "expected_attempt": current["attempt"],
                    },
                )
                if cancelled.status_code != 409:
                    break
            assert cancelled.status_code == 200, cancelled.text
            assert wait_operation(client, oid)["status"] == "cancelled"
            assert client.get(f"{API}/{oid}/detection").status_code == 409


def test_a_waiting_operation_keeps_its_revision_so_a_cancel_applies_at_once(
    tmp_path: Path,
) -> None:
    """UI-28: the repeated wait report changes nothing, so a cancel fenced on the revision a
    client just read applies on the first try while the work waits for the DICOM worker."""
    import fcntl
    import time

    source = tmp_path / "source"
    nii(source / "image.nii.gz", ct())
    settings = Settings(
        workspace_root=tmp_path / "workspace", allowed_data_roots=str(source), _env_file=None
    )  # type: ignore[call-arg]
    lock = settings.workspace_root / "plugins/dicom/execution.lock"
    lock.parent.mkdir(parents=True)
    with lock.open("a+") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        with TestClient(create_app(settings, inline_jobs=True)) as client:
            created = client.post(
                API,
                json={
                    "path": str(source),
                    "purpose": "discover",
                    "idempotency_key": "waiting-revision",
                },
            )
            assert created.status_code == 202, created.text
            oid = created.json()["operation_id"]
            deadline = time.monotonic() + 30
            current = client.get(f"{API}/{oid}").json()
            while current["progress_stage"] != "waiting_for_resources":
                assert time.monotonic() < deadline, current
                time.sleep(0.05)
                current = client.get(f"{API}/{oid}").json()
            # the wait is reported again every second; the record and its revision stay
            operations = client.app.state.ctx.source_operations  # type: ignore[attr-defined]
            reads: list[str] = []
            get = operations.get
            operations.get = lambda operation: reads.append(operation) or get(operation)
            time.sleep(2.5)
            del operations.get
            # one read per wait report, none to poll for a cancel
            assert len(reads) <= 4, len(reads)
            assert client.get(f"{API}/{oid}").json()["revision"] == current["revision"]
            cancelled = client.post(
                f"{API}/{oid}/cancel",
                json={
                    "expected_revision": current["revision"],
                    "expected_attempt": current["attempt"],
                },
            )
            assert cancelled.status_code == 200, cancelled.text
            assert wait_operation(client, oid)["status"] == "cancelled"


def test_durable_detection_refuses_an_incompatible_inventory_reader(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """D12/D38: old header facts cannot certify a different scanner implementation."""
    from rw_dicom import inventory as source_inventory

    source = tmp_path / "source"
    nii(source / "image.nii.gz", ct())
    settings = Settings(
        workspace_root=tmp_path / "workspace", allowed_data_roots=str(source), _env_file=None
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        created = client.post(
            API,
            json={"path": str(source), "purpose": "discover", "idempotency_key": "changed-reader"},
        )
        oid = created.json()["operation_id"]
        assert wait_operation(client, oid)["status"] == "completed"
        monkeypatch.setattr(source_inventory, "scanner_identity", lambda: "different-reader")
        response = client.get(f"{API}/{oid}/detection")
        assert response.status_code == 409, response.text
        assert response.json()["actions"] == ["choose_another_path", "home"]
