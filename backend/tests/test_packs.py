"""Study packs (PLG-12): one loader through the plugin registry from the configured plugin folder,
no pack read by the core at import time, and a loud state when an applied pack is missing."""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.plugins.registry import build_plugins
from tests.test_api_ingest import ctx_of, do_import, wait

API = "/api/v1"
REPO = Path(__file__).resolve().parents[2]


def test_the_core_names_no_study_pack() -> None:
    """The one exception is the format 2 migration: such files without `preset` meant ccRCC."""
    literal = re.compile(r"[\"'](ccrcc|generic-ct|ct-phases)[\"']")
    found = {
        str(p.relative_to(REPO)): n
        for p in sorted((REPO / "backend/app").rglob("*.py"))
        for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1)
        if literal.search(line)
    }
    assert found == {"backend/app/projects/migrations.py": 51}


def test_packs_load_from_the_configured_plugin_folder(tmp_path: Path) -> None:
    root = tmp_path / "plugins"
    shutil.copytree(REPO / "plugins/ccrcc", root / "ccrcc")
    assert set(build_plugins(root).packs) == {"ccrcc"}
    empty = tmp_path / "none"
    empty.mkdir()
    settings = Settings(workspace_root=tmp_path / "ws", builtin_plugins_root=empty, _env_file=None)  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        assert client.get(f"{API}/packs").json() == []
        r = client.post(f"{API}/projects", json={"name": "p", "packs": ["ccrcc"]})
        assert r.status_code == 422 and "ccrcc" in r.json()["detail"]


def test_an_invalid_pack_is_reported_not_skipped(tmp_path: Path) -> None:
    root = tmp_path / "plugins"
    shutil.copytree(REPO / "plugins/ccrcc", root / "ccrcc")
    pack = root / "ccrcc/pack.json"
    raw: dict[str, Any] = json.loads(pack.read_text())
    del raw["title"]
    pack.write_text(json.dumps(raw))
    reg = build_plugins(root)
    assert reg.packs == {} and "ccrcc" in reg.plugins
    assert [i.path for i in reg.invalid] == [str(pack)]


def test_a_pack_glossary_names_its_codes_and_a_malformed_one_is_refused(tmp_path: Path) -> None:
    root = tmp_path / "plugins"
    shutil.copytree(REPO / "plugins/ccrcc", root / "ccrcc")
    settings = Settings(workspace_root=tmp_path / "ws", builtin_plugins_root=root, _env_file=None)  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        [pack] = client.get(f"{API}/packs").json()
    assert pack["glossary"]["NP"] == "Nephrographic phase"
    assert pack["glossary"]["VOI L"] == "Left kidney crop"
    raw: dict[str, Any] = json.loads((root / "ccrcc/pack.json").read_text())
    (root / "ccrcc/pack.json").write_text(json.dumps({**raw, "glossary": ["NP"]}))
    assert build_plugins(root).packs == {}


def test_a_missing_applied_pack_refuses_only_tasks_that_need_its_profile(
    client: TestClient, data_root: Path
) -> None:
    ctx = ctx_of(client)
    cfg = client.portal.call(ctx.workspace.create, "packs", "", "CT", ["ccrcc"])  # type: ignore[union-attr]
    pid = str(cfg.project_id)
    do_import(client, pid, data_root)
    ctx.workspace.packs = {}  # the pack's plugin is gone from this server

    def start(task: str, settings: dict[str, Any]) -> Any:
        return client.post(
            f"{API}/projects/{pid}/task-runs", json={"task_id": task, "settings": settings}
        )

    refused = start("analyzer.target", {})
    assert refused.status_code == 422 and "not available" in refused.json()["detail"]
    for task, settings in (
        ("analyzer.target", {"target_profile": "kidneys"}),
        ("analyzer.phase", {}),
    ):
        r = start(task, settings)
        assert r.status_code == 202, r.text
        assert wait(client, r.json()["job_id"]).status == "succeeded"
