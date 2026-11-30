"""TSK-22 for a task run: repeat while the installed task is the recorded one."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from tests import test_tasks
from tests.test_api_ingest import ctx_of
from tests.test_tasks import API, finish, run_body, with_derived
from tools import verify_run

plugins_root, env, proj = test_tasks.plugins_root, test_tasks.env, test_tasks.proj  # fixtures


def test_a_task_run_is_a_repeat_of_its_recorded_attempt(
    env: TestClient, proj: str, tmp_path: Path
) -> None:
    with_derived(env, proj, tmp_path)
    r = env.post(f"{API}/projects/{proj}/task-runs", json=run_body())
    assert r.status_code == 202, r.text
    started = r.json()
    assert finish(env, proj, started)["status"] == "completed"
    portal = env.portal
    assert portal is not None
    report = portal.call(verify_run.verify, ctx_of(env), proj, started["run_id"], 2)
    assert report["ok"] and "recompute" not in report
    assert report["reproduction"] == {"verdict": "repeat", "differences": []}
