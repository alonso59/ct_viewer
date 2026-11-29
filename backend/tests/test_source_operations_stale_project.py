"""SRC-19, API-69: a source operation whose project is archived or unregistered stays listed
and never blocks the listing or the start of new operations (assessment finding RB4)."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from app.config import Settings
from app.core.errors import NotFound
from app.main import create_app
from app.tasks.source_operations import SourceOperations
from tests.test_source_import_context import import_command, import_source
from tests.test_source_operations_api import wait_operation
from tests.test_sources import ct, nii

API = "/api/v1/source-operations"
STALE = "The destination project is archived or no longer registered"


def committed_import(client: TestClient, source: Path) -> tuple[str, str]:
    pid, oid = import_source(client, source)
    import_command(client, oid, "import-preview")
    assert wait_operation(client, oid)["status"] == "completed"
    import_command(client, oid, "import-commit")
    assert wait_operation(client, oid)["status"] == "completed"
    return pid, oid


def discover(client: TestClient, source: Path, key: str) -> Response:
    return client.post(
        API, json={"path": str(source), "purpose": "discover", "idempotency_key": key}
    )


def remove(settings: Settings, pid: str, gone: str) -> None:
    """Archive through the API (no job running after a restart) or drop the registry entry."""
    if gone == "archived":
        with TestClient(create_app(settings, inline_jobs=True)) as client:
            assert client.post(f"/api/v1/projects/{pid}/archive").status_code == 200
        return
    registry = settings.workspace_root / "workspace.json"
    doc = json.loads(registry.read_text())
    doc["projects"] = [p for p in doc["projects"] if p["project_id"] != pid]
    registry.write_text(json.dumps(doc))


@pytest.mark.parametrize("gone", ["archived", "unregistered"])
def test_listing_keeps_operations_whose_project_is_gone(tmp_path: Path, gone: str) -> None:
    source = tmp_path / "source"
    nii(source / "image.nii.gz", ct())
    settings = Settings(
        workspace_root=tmp_path / "workspace", allowed_data_roots=str(source), _env_file=None
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        pid, stale = committed_import(client, source)
        valid = discover(client, source, "stale-project-valid").json()
        assert wait_operation(client, valid["operation_id"])["status"] == "completed"
    remove(settings, pid, gone)
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        listed = client.get(API, params={"limit": 50})
        assert listed.status_code == 200, listed.text
        rows = {row["operation_id"]: row for row in listed.json()["items"]}
        assert set(rows) == {stale, valid["operation_id"]}
        assert rows[valid["operation_id"]]["error"] is None
        # The stored record is shown as it was persisted, marked, not rewritten or removed.
        assert rows[stale]["error"] == STALE
        assert rows[stale]["import_context"]["import_id"]
        assert rows[stale]["cleanup_verified"] is False
        detail = client.get(f"{API}/{stale}")
        assert detail.status_code == 200 and detail.json()["error"] == STALE


def test_prune_on_start_skips_an_expired_operation_whose_project_is_archived(
    tmp_path: Path,
) -> None:
    source = tmp_path / "source"
    nii(source / "image.nii.gz", ct())
    settings = Settings(
        workspace_root=tmp_path / "workspace", allowed_data_roots=str(source), _env_file=None
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        pid, stale = committed_import(client, source)
        record_path = client.app.state.ctx.source_operations.root / stale / "operation.json"
    remove(settings, pid, "archived")
    record = json.loads(record_path.read_text())
    record["updated_at"] = "2020-01-01T00:00:00Z"
    record_path.write_text(json.dumps(record))
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        started = discover(client, source, "stale-project-after-prune")
        assert started.status_code == 202, started.text
        # Historical records are kept: prune never expires what it cannot verify.
        assert record_path.is_file()
        assert not (record_path.parent / "inventory-expired.json").exists()
        assert client.get(API, params={"limit": 50}).status_code == 200


def test_one_unreadable_row_never_hides_the_others(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = tmp_path / "source"
    nii(source / "image.nii.gz", ct())
    settings = Settings(
        workspace_root=tmp_path / "workspace", allowed_data_roots=str(source), _env_file=None
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        first = discover(client, source, "unreadable-row-first").json()["operation_id"]
        second = discover(client, source, "unreadable-row-second").json()["operation_id"]
        for oid in (first, second):
            wait_operation(client, oid)
        view = SourceOperations.view

        async def broken(self, operation, **kwargs):  # type: ignore[no-untyped-def]
            if operation == first:
                raise NotFound("Project 'gone' not found")
            return await view(self, operation, **kwargs)

        monkeypatch.setattr(SourceOperations, "view", broken)
        listed = client.get(API, params={"limit": 50})
        assert listed.status_code == 200, listed.text
        rows = {row["operation_id"]: row for row in listed.json()["items"]}
        assert rows[first]["error"] == "Live state unavailable: Project 'gone' not found"
        assert rows[second]["error"] is None
