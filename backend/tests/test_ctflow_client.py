"""CTF-18: the `ctflow` terminal client against a live server (stdlib HTTP, exit codes, attach)."""

from __future__ import annotations

import contextlib
import json
import os
import subprocess
import sys
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.config import Settings
from app.main import create_app
from app.tasks.registry import manifest_hash
from tests.conftest import free_port, make_settings, serve_app
from tests.test_tasks import ITEMS, builtin_threshold
from tools.make_fixtures import DATASET

CTFLOW = Path(__file__).resolve().parents[2] / "scripts" / "ctflow.py"
API = "/api/v1"


def _job_done(c: httpx.Client, job_id: str) -> None:
    deadline = time.monotonic() + 60
    while c.get(f"{API}/jobs/{job_id}").json()["status"] not in {"succeeded", "failed"}:
        assert time.monotonic() < deadline
        time.sleep(0.05)


@contextlib.contextmanager
def workbench(settings: Settings, headers: dict[str, str]) -> Iterator[httpx.Client]:
    """A client of a running app with the builtin threshold task."""
    app = create_app(settings, inline_jobs=True)
    with serve_app(app) as (_, port, _):
        reg = app.state.ctx.registry
        # the external CI manifest, when PLUGINS_ROOT has it
        reg.tasks.pop("segment.threshold", None)
        m = builtin_threshold()
        reg.add(m, manifest_hash(m.model_dump_json().encode()), "builtin")
        url = f"http://127.0.0.1:{port}"
        with httpx.Client(base_url=url, headers=headers, timeout=60) as c:
            yield c


def import_project(c: httpx.Client, root: Path, derived: Path, **source: Any) -> str:
    """A project with `root` imported; its masks go to `derived`."""
    body = {"name": "cli", "packs": ["ccrcc"]}
    pid = str(c.post(f"{API}/projects", json=body).json()["project_id"])
    imports = f"{API}/projects/{pid}/imports"
    preview = c.post(f"{imports}/preview", json={"root": str(root), **source}).json()
    commit = c.post(imports, json={"preview_id": preview["preview_id"]})
    _job_done(c, commit.json()["job_id"])
    roots = f"{API}/projects/{pid}/roots/DERIVED"
    assert c.put(roots, json={"path": str(derived), "role": "derived"}).is_success
    return pid


@pytest.fixture
def live(
    request: pytest.FixtureRequest, tmp_path: Path, fixtures_copy: Path
) -> Iterator[tuple[str, str]]:
    """A running app with an imported project and the builtin threshold task: (url, pid).

    An indirect parameter is a session code: the app requires it, `tmp_path/credential` holds it.
    """
    root, derived = fixtures_copy / DATASET, tmp_path / "derived"
    derived.mkdir()
    settings, headers = make_settings(tmp_path, [root], derived), {}
    if code := getattr(request, "param", None):
        secret = tmp_path / "credential"
        secret.write_text(code)
        settings = settings.model_copy(update={"session_credential_file": secret})
        headers = {"Authorization": f"Bearer {code}"}
    with workbench(settings, headers) as c:
        yield str(c.base_url).rstrip("/"), import_project(c, root, derived)


def ctflow(tmp_path: Path, url: str, *args: str) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "XDG_CONFIG_HOME": str(tmp_path / "config"), "CTFLOW_REVIEWER": "Term T"}
    return subprocess.run(
        [sys.executable, str(CTFLOW), "--url", url, *args],
        capture_output=True, text=True, timeout=120, env=env, stdin=subprocess.DEVNULL,
    )  # fmt: skip


def test_one_command_follows_to_the_end_and_exits_with_the_result(
    live: tuple[str, str], tmp_path: Path
) -> None:
    url, pid = live
    done = ctflow(tmp_path, url, "-p", pid, "segment.threshold", ITEMS[0], "-threshold", "100")
    assert done.returncode == 0, done.stderr
    assert "target: items · 1 items" in done.stdout and "] completed" in done.stdout
    runs = httpx.get(f"{url}{API}/projects/{pid}/task-runs").json()
    assert runs[0]["origin"]["client"] == "terminal" and runs[0]["reviewer"] == "Term T"
    status = ctflow(tmp_path, url, "-p", pid, "--json", "status", runs[0]["run_id"])
    assert json.loads(status.stdout)["steps"][0]["work"]["status"] == "completed"
    assert not (tmp_path / "config").exists()  # one-shot use writes nothing locally


def test_detach_returns_at_once_and_attach_follows_later(
    live: tuple[str, str], tmp_path: Path
) -> None:
    url, pid = live
    script = "segment.threshold all -delay-s 0.1"
    started = ctflow(tmp_path, url, "-p", pid, "--detach", "-c", script)
    assert started.returncode == 0, started.stderr
    run_id = next(
        w for line in started.stdout.splitlines() if line.startswith("follow with:")
        for w in line.split()[-1:]
    )  # fmt: skip
    attached = ctflow(tmp_path, url, "-p", pid, "attach", run_id)
    # the fixture holds one corrupt image: the run ends with errors, and so does attach
    assert attached.returncode == 1 and "] completed_with_errors" in attached.stdout
    assert "case_00011.01.complete.- failed:" in attached.stdout
    logs = ctflow(tmp_path, url, "-p", pid, "logs", run_id)
    assert logs.returncode == 0


def test_refusals_print_the_cause_and_next_actions(live: tuple[str, str], tmp_path: Path) -> None:
    url, pid = live
    refused = ctflow(tmp_path, url, "segment.threshold", ITEMS[0])  # no project
    assert refused.returncode == 2
    assert "needs a project" in refused.stderr and "next: choose_project" in refused.stderr
    plan = ctflow(
        tmp_path, url, "-p", pid, "--plan", "segment.threshold", ITEMS[0], "-label", "999"
    )
    assert (
        plan.returncode == 2
        and "settings need changes" in plan.stdout
        and "label: Must be" in plan.stdout
    )
    down = ctflow(tmp_path, f"http://127.0.0.1:{free_port()}", "runs")
    assert down.returncode == 2 and "is the app running" in down.stderr


def test_interactive_console_keeps_the_project_and_saves_history_without_paths(
    live: tuple[str, str], tmp_path: Path
) -> None:
    url, pid = live
    lines = f"project {pid}\ncases\nstatus /data/patient-name\nhelp segment.threshold\nexit\n"
    env = {**os.environ, "XDG_CONFIG_HOME": str(tmp_path / "config"), "CTFLOW_REVIEWER": "Term T"}
    session = subprocess.run(
        [sys.executable, str(CTFLOW), "--url", url],
        input=lines, capture_output=True, text=True, timeout=60, env=env,
    )  # fmt: skip
    assert session.returncode in {0, 2}, session.stderr
    assert f"ctflow[{pid}]>" in session.stdout and "case_00001" in session.stdout
    history = tmp_path / "config" / "ctflow" / "history"
    if history.exists():  # readline is present
        saved = history.read_text()
        assert "cases" in saved and "patient-name" not in saved


def test_a_local_script_file_plans_or_runs_on_the_server(
    live: tuple[str, str], tmp_path: Path
) -> None:
    url, pid = live
    path = tmp_path / "count.ctf"
    path.write_text(
        "# count the active cases, then plan one segmentation\n"
        "set n [llength [cases]]\n"
        'puts "cases: $n"\n'
        f"segment.threshold {ITEMS[0]} -threshold 100\n"
    )
    done = ctflow(tmp_path, url, "-p", pid, "--plan", str(path))
    assert done.returncode == 0, done.stderr
    assert "cases: " in done.stdout and "plan segment.threshold: ok, ready 1 of 1" in done.stdout
    broken = tmp_path / "broken.ctf"
    broken.write_text("set a 1\nnot-a-command\n")
    failed = ctflow(tmp_path, url, "-p", pid, str(broken))  # a durable script run, followed
    assert failed.returncode == 1 and "line 2: unknown command" in failed.stdout
    assert "] failed" in failed.stdout
    later = tmp_path / "later.ctf"
    later.write_text(f"segment.threshold {ITEMS[0]}\nputs finished\n")
    detached = ctflow(tmp_path, url, "-p", pid, "--detach", str(later))
    rid = detached.stdout.split()[2]
    assert detached.returncode == 0 and "follow with: ctflow attach" in detached.stdout
    attached = ctflow(tmp_path, url, "attach", rid)
    assert attached.returncode == 0 and "finished" in attached.stdout


def test_a_library_script_runs_by_name_with_parameters(
    live: tuple[str, str], tmp_path: Path
) -> None:
    url, pid = live
    text = "# One item.\n# param item -  the item\nwait [segment.threshold $item]\nputs ok-$item\n"
    assert httpx.put(f"{url}{API}/ctflow/scripts/one-item.ctf", json={"text": text}).is_success
    done = ctflow(tmp_path, url, "-p", pid, "one-item.ctf", "--param", f"item={ITEMS[0]}")
    assert done.returncode == 0, done.stdout + done.stderr
    assert f"ok-{ITEMS[0]}" in done.stdout
    planned = ctflow(
        tmp_path, url, "-p", pid, "--plan", "--param", f"item={ITEMS[0]}", "one-item.ctf"
    )
    assert planned.returncode == 0 and "plan segment.threshold: ok" in planned.stdout
