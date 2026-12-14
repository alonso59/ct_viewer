"""OPS-03: the production entry point refuses unrestricted path access in native mode too
(assessment finding RB3: native deploys set CONTAINER_MODE=0, which skipped the refusal)."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize("container_mode", ["0", "1"])
def test_empty_data_roots_refuse_to_start(tmp_path: Path, container_mode: str) -> None:
    env = {
        **os.environ,
        "PYTHONPATH": str(REPO / "backend"),
        "WORKSPACE_ROOT": str(tmp_path / "workspace"),
        "ALLOWED_DATA_ROOTS": "",
        "CONTAINER_MODE": container_mode,
        "PORT": "65000",  # never bound: a missing refusal would serve until the timeout
    }
    done = subprocess.run(
        [sys.executable, str(REPO / "scripts" / "container_app.py")],
        env=env,
        cwd=tmp_path,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert done.returncode == 1
    assert done.stderr.strip().startswith("refusing to start: ALLOWED_DATA_ROOTS")
