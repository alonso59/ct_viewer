"""RB9, OPS-17: GPU attempts hide the user's session bus where the host allows it, and the
runner reports whether they did instead of assuming it."""

from __future__ import annotations

import json
import os
import socket
import subprocess
from pathlib import Path
from typing import Any

import pytest
from plugins.runner import service

from tests.test_runner_host_probe import CHECKS
from tools import runner_host_probe as probe


def test_session_sockets_include_the_configured_bus_address(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(
        "DBUS_SESSION_BUS_ADDRESS", "unix:path=/elsewhere/bus,guid=x;unix:abstract=/tmp/dbus-1"
    )
    runtime = f"/run/user/{os.getuid()}"
    assert service.session_sockets() == [
        f"{runtime}/bus",
        f"{runtime}/systemd/private",
        "/elsewhere/bus",
        "@/tmp/dbus-1",
    ]


def test_reachable_lists_only_sockets_that_accept_a_connection(tmp_path: Path) -> None:
    path = tmp_path / "bus"
    with socket.socket(socket.AF_UNIX) as listener:
        listener.bind(str(path))
        listener.listen(1)
        assert service.reachable([str(path), str(tmp_path / "missing")]) == [str(path)]


def test_attempt_units_ask_systemd_to_hide_the_session_sockets(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    seen: list[list[str]] = []

    def command(argv: list[str], timeout: float = 15) -> subprocess.CompletedProcess[str]:
        seen.append(argv)
        return subprocess.CompletedProcess(argv, 0, "", "")

    monkeypatch.setattr(service, "command", command)
    limits = {"cpus": 1, "memory_mb": 64, "tasks": 8, "seconds": 60}
    service.launch({"attempt": "a" * 32}, limits, Path("/usr/bin/python3"), tmp_path)
    runtime = f"/run/user/{os.getuid()}"
    assert f"--property=InaccessiblePaths=-{runtime}/bus -{runtime}/systemd" in seen[0]


@pytest.mark.parametrize("bus", [[], ["/run/user/1/bus"], None])
def test_probe_reports_the_bus_without_blocking_readiness(
    monkeypatch: pytest.MonkeyPatch, bus: list[str] | None
) -> None:
    monkeypatch.setattr(probe.shutil, "which", lambda name: name)
    sockets: list[str] = []

    def run(argv: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        if argv[0] == "systemctl":
            return subprocess.CompletedProcess(
                argv, 0, "LoadState=loaded\nActiveState=inactive\n", ""
            )
        sockets.extend(argv[argv.index("-c") + 2 : -2])
        out: dict[str, Any] = {"checks": CHECKS}
        if bus is not None:
            out["session_bus_reachable"] = bus
        return subprocess.CompletedProcess(argv, 0, json.dumps(out), "")

    monkeypatch.setattr(probe.subprocess, "run", run)
    report = probe.run_probe()
    assert report["ready"] is True
    assert sockets == service.session_sockets()
    contained = bus == []  # an old or failed probe is never reported as contained
    assert report["session_bus"] == {"contained": contained, "reachable": bus}
