"""OPS-22: `scripts/rw-native.py` restores what a release needs; systemd is never called here."""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

TOOL = Path(__file__).resolve().parents[2] / "scripts" / "rw-native.py"


@pytest.fixture
def tool(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> ModuleType:
    spec = importlib.util.spec_from_file_location("rw_native", TOOL)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["rw_native"] = module
    spec.loader.exec_module(module)
    calls: list[tuple[Any, ...]] = []
    monkeypatch.setattr(module, "systemctl", lambda *args: calls.append(args))
    monkeypatch.setattr(module.subprocess, "run", lambda *args, **kwargs: calls.append(args))
    monkeypatch.setattr(module, "UNITS", tmp_path / "units")
    (tmp_path / "units").mkdir()
    return module


def _backup(tmp_path: Path, tool: ModuleType, release: dict[str, Any]) -> tuple[Path, Path]:
    state = tmp_path / "state"
    (state / "config").mkdir(parents=True)
    backup = tmp_path / "backup"
    backup.mkdir()
    (backup / "release.json").write_text(json.dumps(release))
    (backup / tool.APP_UNIT).write_text("previous unit\n")
    tool.write_native_env(state, state / "releases/new", tmp_path / "pool")
    return backup, state


def test_rollback_to_a_native_release_points_its_environment_back(
    tmp_path: Path, tool: ModuleType
) -> None:
    release = {"deployment_kind": "native-conda", "tag": "old"}
    backup, state = _backup(tmp_path, tool, release)
    tool.restore(backup, state, tmp_path / "pool")
    env = (state / "config/native.env").read_text()
    old = state / "releases/old"
    assert f"PYTHONPATH={old / 'backend'}:{old}:{old / 'plugins/dicom/src'}\n" in env
    assert f"STATIC_ROOT={old / 'static'}\n" in env
    assert "releases/new" not in env
    assert json.loads((state / "config/release.json").read_text()) == release
    assert (tool.UNITS / tool.APP_UNIT).read_text() == "previous unit\n"


def test_rollback_to_a_container_release_leaves_the_unused_file(
    tmp_path: Path, tool: ModuleType
) -> None:
    backup, state = _backup(tmp_path, tool, {"deployment_kind": "container"})
    before = (state / "config/native.env").read_text()
    tool.restore(backup, state, tmp_path / "pool")
    assert (state / "config/native.env").read_text() == before
    assert (tool.UNITS / tool.APP_UNIT).read_text() == "previous unit\n"


def test_a_deploy_refuses_roots_that_expose_app_state_or_leave_a_project_out(
    tmp_path: Path, tool: ModuleType
) -> None:
    home, data = tmp_path / "home", tmp_path / "home/data"
    env = {
        "ALLOWED_DATA_ROOTS": f"{data / 'a'}:{data / 'b'}",
        "WORKSPACE_ROOT": str(home / "rw/workspace"),
    }
    kept = {"project_id": "P1", "name": "kept", "paths": [str(data / "a/x"), str(data / "a/x/d")]}
    archived = {"project_id": "P2", "name": "archived", "paths": [str(data / "c")]}
    hidden = {"project_id": "P3", "name": "hidden", "paths": [str(data / "b/.cache/x")]}
    assert tool.root_problems(env, [kept]) == []
    found = tool.root_problems(env, [kept, archived, hidden])
    assert [p.split("(")[1][:2] for p in found] == ["P2", "P3"]
    assert tool.root_problems({**env, "ALLOWED_DATA_ROOTS": str(home)}, [kept]) == [
        "ALLOWED_DATA_ROOTS exposes WORKSPACE_ROOT; list the dataset folders instead"
    ]
    behind_hidden = {"ALLOWED_DATA_ROOTS": str(home), "WORKSPACE_ROOT": str(home / ".rw/workspace")}
    assert tool.root_problems(behind_hidden, [kept]) == []


def test_the_root_check_reads_an_archived_project_from_its_listing(tool: ModuleType) -> None:
    """An archived project cannot be opened (404), so its dataset folder comes from the list."""

    class Listing:
        def rows(self, path: str) -> list[dict[str, Any]]:
            active = {"project_id": "P1", "name": "open", "dataset_root": None}
            archived = {"project_id": "P2", "name": "old", "dataset_root": "/data/old"}
            return [archived] if path.endswith("archived=true") else [active]

        def get(self, path: str) -> dict[str, Any]:
            assert path == "/projects/P1", f"{path} is archived and answers 404"
            return {"roots": [{"path": "/data/open"}]}

    assert tool.project_paths(Listing()) == [
        {"project_id": "P1", "name": "open", "paths": ["/data/open"]},
        {"project_id": "P2", "name": "old", "paths": ["/data/old"]},
    ]


def test_runner_readiness_is_what_fresh_heartbeats_advertise(
    tmp_path: Path, tool: ModuleType
) -> None:
    runners = tmp_path / "workspace/queue/runners"
    runners.mkdir(parents=True)
    assert tool.runner_tasks(tmp_path) is None
    (runners / "gpu.json").write_text(json.dumps({"tasks": ["segment.nnunet"]}))
    (runners / "cpu.json").write_text(json.dumps({"tasks": ["analyzer.phase"]}))
    stale = runners / "old.json"
    stale.write_text(json.dumps({"tasks": ["segment.old"]}))
    os.utime(stale, (0, 0))
    assert tool.runner_tasks(tmp_path) == {"segment.nnunet", "analyzer.phase"}


def _release(tmp_path: Path, lock: str) -> tuple[Path, Path]:
    state, prefix = tmp_path / "state", tmp_path / "env"
    release = state / "releases/r1"
    (release / "static").mkdir(parents=True)
    (release / "static/index.html").write_text("<html></html>")
    prefix.mkdir()
    (prefix / "rw-lock.sha256").write_text("installed\n")
    index = hashlib.sha256(b"<html></html>").hexdigest()
    meta = {"python_env": str(prefix), "lock_sha256": lock, "index_sha256": index}
    (release / "release.json").write_text(json.dumps(meta))
    return state, prefix


def test_a_deploy_refuses_an_environment_changed_since_the_release(
    tmp_path: Path, tool: ModuleType
) -> None:
    state, _ = _release(tmp_path, lock="prepared")
    args = argparse.Namespace(state=state, tag="r1", allocation=tmp_path / "pool")
    with pytest.raises(SystemExit, match="no longer matches this release's lock"):
        tool.deploy(args)


def test_a_rollback_waits_for_active_work(
    tmp_path: Path, tool: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "config").mkdir()
    (tmp_path / "config/runtime.env").write_text("PORT=5180\n")
    monkeypatch.setattr(tool.Api, "blockers", lambda self, pool: ["J1:running"])
    with pytest.raises(SystemExit, match="Work is active"):
        tool.rollback(argparse.Namespace(state=tmp_path, allocation=tmp_path / "pool"))


def test_a_release_is_prepared_only_from_a_commit_on_main(
    tmp_path: Path, tool: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    """main accepts only pull requests with green CI (O-6)."""
    import subprocess

    def git(argv: list[str], **_: Any) -> subprocess.CompletedProcess[str]:
        merged = "--is-ancestor" not in argv
        return subprocess.CompletedProcess(argv, 0 if merged else 1, stdout="abc1234def\n")

    monkeypatch.setattr(tool.subprocess, "run", git)
    with pytest.raises(SystemExit, match="abc1234 is not on origin/main"):
        tool.prepare(argparse.Namespace(state=tmp_path, node_env=None, python_env="rw"))
    assert not (tmp_path / "releases").exists()


def test_the_first_release_is_prepared_in_an_empty_state_folder(
    tmp_path: Path, tool: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    import subprocess
    import tarfile

    files = tmp_path / "files"
    for name in (
        "backend/app/__init__.py",
        "backend/tools/__init__.py",
        "backend/requirements-ci.lock",
        "plugins/manifest.json",
        "scripts/container_app.py",
        "frontend/dist/index.html",
    ):
        (files / name).parent.mkdir(parents=True, exist_ok=True)
        (files / name).write_text("")

    def run(*argv: str, **_: Any) -> None:
        if "archive" in argv:
            with tarfile.open(argv[argv.index("-o") + 1], "w") as tar:
                for top in files.iterdir():
                    tar.add(top, arcname=top.name)

    monkeypatch.setattr(
        tool.subprocess,
        "run",
        lambda argv, **_: subprocess.CompletedProcess(argv, 0, stdout="abc1234def\n"),
    )
    monkeypatch.setattr(tool, "run", run)
    monkeypatch.setattr(tool, "build_web", lambda *_: None)
    monkeypatch.setattr(tool, "python_env", lambda *_: tmp_path / "env")
    state = tmp_path / "state"
    state.mkdir()
    assert tool.prepare(argparse.Namespace(state=state, node_env=None, python_env="rw")) == 0
    assert [p.name for p in (state / "releases").glob("native-*-abc1234/release.json")]
