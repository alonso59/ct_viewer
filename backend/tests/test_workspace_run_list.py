"""Workspace task runs report whether their dataset folder still exists (Home › Converted datasets)."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from fastapi.testclient import TestClient

from app.core.ids import new_ulid
from app.main import create_app
from tests.conftest import make_settings


def test_a_listed_run_says_whether_its_dataset_folder_exists_without_storing_it(
    tmp_path: Path,
) -> None:
    settings = make_settings(tmp_path)
    dataset = tmp_path / "derived" / "dataset-a"
    dataset.mkdir(parents=True)
    rid = new_ulid()
    run_dir = settings.workspace_root / "plugins" / "dicom" / "runs" / rid
    run_dir.mkdir(parents=True)
    record = {
        "run_id": rid,
        "task": {"id": "dicom.convert", "version": "1", "manifest_hash": "sha256:0"},
        "plugin": "dicom",
        "name": "dataset-a",
        "status": "completed",
        "created_at": "2026-11-30T00:00:00Z",
        "source": str(tmp_path / "source"),
        "dataset_dir": str(dataset),
        "settings": {},
        "settings_hash": "sha256:0",
    }
    (run_dir / "run.json").write_text(json.dumps(record))
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        assert [r["dataset_exists"] for r in client.get("/api/v1/task-runs").json()] == [True]
        shutil.rmtree(dataset)
        assert [r["dataset_exists"] for r in client.get("/api/v1/task-runs").json()] == [False]
    assert "dataset_exists" not in json.loads((run_dir / "run.json").read_text())
