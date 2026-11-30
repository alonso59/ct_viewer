"""Hidden folders and files below a root are refused, except project state (`.workbench`)."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.core.errors import PathOutsideRoot
from app.core.paths import PathGuard


def test_hidden_folders_below_a_root_are_refused(tmp_path: Path) -> None:
    root = tmp_path / "data"
    guard = PathGuard([root])
    for hidden in (".ssh/id_rsa", "case/.git/config", ".cache", "case/.DS_Store"):
        with pytest.raises(PathOutsideRoot, match="hidden"):
            guard.check(root / hidden)
        assert not guard.is_allowed(root / hidden)


def test_project_state_and_hidden_roots_stay_reachable(tmp_path: Path) -> None:
    root = tmp_path / ".mounts/data"
    guard = PathGuard([root])
    state = root / "dataset/.workbench/.archive/p1/project.json"
    assert guard.check(state) == state.resolve()
    assert guard.check(root / "case/scan.nii.gz")


def test_an_unrestricted_guard_has_no_hidden_folder_rule(tmp_path: Path) -> None:
    assert PathGuard([]).check(tmp_path / ".cache/x") == (tmp_path / ".cache/x").resolve()
