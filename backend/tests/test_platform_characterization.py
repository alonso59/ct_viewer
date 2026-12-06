"""Characterization of platform contracts (AP-03, AP-04, AP-13; ADR-0067).

A failure here means persisted identity or boot behaviour changed. Decide whether it was
intended; an intended change is a manifest-hash break or a boot contract change that needs its
own note, never a silent update of the expected value.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app.api.v1 import OWNERS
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
    "radiomics.pyradiomics": "3eed6bc9691c25917abc17a7dae5c281542714eb38ae45a68ce678945241d27a",
    "regions.derive": "1e37317d8e719efde2a6b02bab6428122330d8442e660ccfeccc07ca9c7e1987",
    # Declared break: the GPU picker's maximum and help (ADR-0076, release 3.8.1)
    "segment.nnunet": "a0acd3de266556bc48719bf3c57113f96816c1f2ffffae5f6a0598d74e5ba4d4",
    "segment.threshold": "e1d6dec604e42f54dad0e4417ef3bf44c38a1089f72bbba34b61d88a45526500",
    "voi.extract": "ac170782dfb4d949f95893f8903e3cb7f24e278eb514a883cf4c9946fbb458a1",
}


def test_shipped_task_manifest_hashes_are_pinned() -> None:
    files = [REPO / "backend/app/radiomics/task.json", *(REPO / "plugins").glob("*/task*.json")]
    found = {}
    for path in files:
        manifest, digest = parse_manifest(path)
        found[manifest.id] = digest.removeprefix("sha256:")
    assert found == SHIPPED_MANIFEST_HASHES


def test_only_format_conversions_are_listed_as_conversion() -> None:
    """The Tasks view groups by kind; cropping VOIs is an extraction, not a format conversion."""
    kinds = {}
    for path in (REPO / "plugins").glob("*/task*.json"):
        manifest, _ = parse_manifest(path)
        kinds[manifest.id] = manifest.kind
    assert [k for k, v in kinds.items() if v == "conversion"] == ["dicom.convert"]
    assert kinds["voi.extract"] == "extraction"


def _zero_plugin_client(tmp_path: Path) -> TestClient:
    empty = tmp_path / "no-plugins"
    empty.mkdir()
    settings = Settings(
        workspace_root=tmp_path / "workspace", builtin_plugins_root=empty, _env_file=None
    )  # type: ignore[call-arg]
    return TestClient(create_app(settings, inline_jobs=True))


def test_core_boots_with_an_empty_builtin_plugin_folder(tmp_path: Path) -> None:
    with _zero_plugin_client(tmp_path) as client:
        assert client.get("/api/v1/health").status_code == 200
        r = client.post("/api/v1/projects", json={"name": "core only"})
        assert r.status_code == 201 and r.json()["packs"] == []
        assert client.get("/api/v1/plugins").json()["plugins"] == []
        assert client.get("/api/v1/packs").json() == []


def test_routes_of_an_absent_extension_answer_404(tmp_path: Path) -> None:
    """PLG-13: every route of an extension-owned router, whatever its method and parameters."""
    with _zero_plugin_client(tmp_path) as client:
        seen = 0
        for module, owner in OWNERS.items():
            for route in module.router.routes:
                assert isinstance(route, APIRoute)
                path = re.sub(r"\{[^}]+\}", "x", route.path)
                for method in route.methods - {"HEAD"}:
                    r = client.request(method, f"/api/v1{path}", json={})
                    assert r.status_code == 404, (method, route.path, r.text)
                    assert r.headers["content-type"] == "application/problem+json"
                    assert owner in r.json()["detail"]
                    seen += 1
        assert seen > 10


# With the DICOM converter library made unimportable, the app imports, boots, keeps its core,
# and reports the converter and the analyzers built on it as unavailable.
NO_DICOM = """
import json, sys, tempfile
from pathlib import Path
sys.modules["rw_dicom"] = None  # what an absent package looks like to import and find_spec
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

tmp = Path(tempfile.mkdtemp())
settings = Settings(workspace_root=tmp / "ws", _env_file=None)
with TestClient(create_app(settings, inline_jobs=True)) as c:
    tasks = {t["manifest"]["id"]: t for t in c.get("/api/v1/tasks").json()["tasks"]}
    print(json.dumps({
        "health": c.get("/api/v1/health").status_code,
        "project": c.post("/api/v1/projects", json={"name": "p"}).status_code,
        "unavailable": {k: t["unavailable_reason"] for k, t in tasks.items() if not t["available"]},
    }))
"""


def test_core_runs_without_the_dicom_extension_library() -> None:
    done = subprocess.run(
        [sys.executable, "-c", NO_DICOM],
        cwd=REPO / "backend",
        env={**os.environ, "PYTHONPATH": f"{REPO / 'backend'}{os.pathsep}{REPO}"},  # as production
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert done.returncode == 0, done.stderr[-2000:]
    out = json.loads(done.stdout.strip().splitlines()[-1])
    assert out["health"] == 200 and out["project"] == 201
    needs_dicom = {"dicom.convert", "analyzer.phase", "analyzer.target", "analyzer.readiness"}
    assert needs_dicom <= set(out["unavailable"])
    assert all("rw_dicom" in out["unavailable"][t] for t in needs_dicom)
    assert "regions.derive" not in out["unavailable"]
