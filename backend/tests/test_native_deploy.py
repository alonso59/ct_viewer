"""OPS-22: `scripts/rw-native.py` restores what a release needs; systemd is never called here."""

from __future__ import annotations

import importlib.util
import json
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
    assert f"PYTHONPATH={old / 'backend'}:{old / 'plugins/dicom/src'}\n" in env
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
