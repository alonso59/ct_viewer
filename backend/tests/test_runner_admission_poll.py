"""TSK-11, TSK-15: a waiting GPU job costs one admission, one start per poll, and a pause
deadline that holds across hosts."""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any

from plugins.protocol import pause_expired

from tests.test_runner_paths import setup
from tests.test_runner_safety import load_runner, setup_queue


class WaitingSupervisor:
    """Every start waits for devices, as when the pool's GPUs are busy."""

    record = None
    last_error = ""

    def __init__(self) -> None:
        self.started: list[str] = []

    def start(self, job: Path, manifest: dict[str, Any], plugin: Path, claim: Any) -> bool:
        self.started.append(job.name)
        return False

    def poll(self) -> None:
        pass


def test_one_supervised_start_per_poll_then_a_heartbeat(tmp_path: Path) -> None:
    plugins, job, _ = setup_queue(tmp_path, gpu="required")
    for name in ("J2", "J3"):
        other = job.with_name(name)
        other.mkdir()
        (other / "job.json").write_text((job / "job.json").read_text())
    runner = load_runner().Runner(tmp_path, plugins, set(), 4)
    manifest = json.loads((plugins / "harmless/task.json").read_text())
    runner.manifests = {"test.harmless": (manifest, plugins / "harmless")}
    runner.supervisor = supervisor = WaitingSupervisor()
    beats: list[str] = []
    runner.heartbeat = lambda force=False: beats.append(",".join(supervisor.started))
    runner.step()
    assert supervisor.started == ["J1"]
    assert beats == ["", "J1"]  # refreshed after the start, not only at the poll's beginning
    runner.step()
    assert supervisor.started == ["J1", "J1"]


def test_a_waiting_job_is_admitted_once_until_its_spec_changes(tmp_path: Path) -> None:
    supervisor, job, _, spec = setup(tmp_path)
    (job / "job.json").write_text(json.dumps(spec))
    plugin = tmp_path / "plugin"
    plugin.mkdir()
    count = tmp_path / "admissions"
    (plugin / "admit.py").write_text(
        f"from pathlib import Path\np = Path({str(count)!r})\n"
        "p.write_text(str(int(p.read_text()) + 1 if p.exists() else 1))\n"
    )
    manifest = {"runtime": {"admission": "admit.py"}}
    supervisor.admit(job, manifest, plugin)
    supervisor.admit(job, manifest, plugin)
    assert count.read_text() == "1"
    later = time.time() + 5
    os.utime(job / "job.json", (later, later))
    supervisor.admit(job, manifest, plugin)
    assert count.read_text() == "2"


def test_pause_deadline_uses_the_wall_clock_when_given(tmp_path: Path) -> None:
    (tmp_path / "pause").touch()
    control = tmp_path / "control.json"
    # The API host's monotonic clock is unrelated to this host's: only `deadline_at` counts.
    far = time.monotonic() + 3600
    control.write_text(json.dumps({"deadline_mono": far, "deadline_at": time.time() - 1}))
    assert pause_expired(tmp_path)
    control.write_text(json.dumps({"deadline_mono": 0, "deadline_at": time.time() + 3600}))
    assert not pause_expired(tmp_path)
    control.write_text(json.dumps({"deadline_mono": 0}))  # an API that predates `deadline_at`
    assert pause_expired(tmp_path)
