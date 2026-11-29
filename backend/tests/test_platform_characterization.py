"""Characterization of platform contracts before structural work (AP-04, AP-13; ADR-0067).

A failure here means persisted identity or boot behaviour changed. Decide whether it was
intended; an intended change is a manifest-hash break or a boot contract change that needs its
own note, never a silent update of the expected value.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.tasks.registry import parse_manifest

REPO = Path(__file__).resolve().parents[2]

# Persisted in every run record; a changed hash makes recovery of earlier runs a JobConflict.
SHIPPED_MANIFEST_HASHES = {
    "analyzer.phase": "c8b817c3f07bc547274f4581ba894a237d36155cd8150d3cf100f19b92360688",
    "analyzer.readiness": "d30917a8f2e5fe09f8ed8b7a8a2ae00a56d07c3d8f5949ca804d6c145b057eb9",
    "analyzer.target": "672419b4abfe499b7deb19d679170e07d2d701e62d4560de04ab82004f2e6b1f",
    "dicom.convert": "ebbb0cfd688ceb6d95fe2b4dcd5ced004b76a383a883b9608c4c7199a87f3d66",
    "radiomics.pyradiomics": "cd3ea86c3628060d0778f280d51118aff041ab1c1a96805015f129b62699d466",
    "regions.derive": "1e37317d8e719efde2a6b02bab6428122330d8442e660ccfeccc07ca9c7e1987",
    "segment.nnunet": "c2b05c4578e574719f29534564037cd7040d6823d20aafd878b14b929f0991de",
    "segment.threshold": "e1d6dec604e42f54dad0e4417ef3bf44c38a1089f72bbba34b61d88a45526500",
    "voi.extract": "7dec9babaf7e2ab24dd46e57eca0ab28f737cfea424233354d2c4475670f3125",
}


def test_shipped_task_manifest_hashes_are_pinned() -> None:
    files = [REPO / "backend/app/radiomics/task.json", *(REPO / "plugins").glob("*/task*.json")]
    found = {}
    for path in files:
        manifest, digest = parse_manifest(path)
        found[manifest.id] = digest.removeprefix("sha256:")
    assert found == SHIPPED_MANIFEST_HASHES


def test_core_boots_with_an_empty_builtin_plugin_folder(tmp_path: Path) -> None:
    """Holds today while the DICOM library stays installed; the plugin folder alone is optional."""
    empty = tmp_path / "no-plugins"
    empty.mkdir()
    settings = Settings(
        workspace_root=tmp_path / "workspace", builtin_plugins_root=empty, _env_file=None
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        assert client.get("/api/v1/health").status_code == 200
        assert client.post("/api/v1/projects", json={"name": "core only"}).status_code == 201


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="Known defect (RP1): app.tasks.schema imports the DICOM converter library at module "
    "level, so the core cannot even be imported without that extension",
)
def test_core_imports_without_the_dicom_extension_library() -> None:
    blocked = "import sys; sys.modules['rw_dicom'] = None; import app.main"
    done = subprocess.run(
        [sys.executable, "-c", blocked],
        cwd=REPO / "backend",
        capture_output=True,
        text=True,
        timeout=120,
    )
    if done.returncode != 0 and "rw_dicom" not in done.stderr:
        pytest.fail(f"import failed for another reason: {done.stderr[-500:]}")
    assert done.returncode == 0, "the core imports rw_dicom at module level"
