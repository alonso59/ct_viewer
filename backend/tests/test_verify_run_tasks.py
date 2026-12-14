"""Task runs after they end: TSK-22 says repeat while the installed task is the recorded one;
CUR-21 edits by recycle or restore are counted in the run list."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from tests import test_tasks
from tests.test_api_ingest import ctx_of, wait
from tests.test_recycle import preview
from tests.test_tasks import API, ITEMS, finish, run_body, with_derived
from tools import verify_run

plugins_root, env, proj = test_tasks.plugins_root, test_tasks.env, test_tasks.proj  # fixtures


def finished_run(env: TestClient, proj: str, tmp_path: Path) -> str:
    with_derived(env, proj, tmp_path)
    r = env.post(f"{API}/projects/{proj}/task-runs", json=run_body())
    assert r.status_code == 202, r.text
    assert finish(env, proj, r.json())["status"] == "completed"
    return str(r.json()["run_id"])


def test_a_task_run_is_a_repeat_of_its_recorded_attempt(
    env: TestClient, proj: str, tmp_path: Path
) -> None:
    rid = finished_run(env, proj, tmp_path)
    portal = env.portal
    assert portal is not None
    report = portal.call(verify_run.verify, ctx_of(env), proj, rid, 2)
    assert report["ok"] and "recompute" not in report
    assert report["reproduction"] == {"verdict": "repeat", "differences": []}


def test_the_run_list_counts_the_edits_made_after_a_run_ended(
    env: TestClient, proj: str, tmp_path: Path
) -> None:
    rid = finished_run(env, proj, tmp_path)

    def edits() -> list[int]:
        listed = env.get(f"{API}/projects/{proj}/task-runs").json()
        return [r["amendments"] for r in listed if r["run_id"] == rid]

    assert edits() == [0]
    for job in ctx_of(env).jobs.list():  # recycling waits for background jobs
        wait(env, job.job_id)
    plan = preview(env, proj, ITEMS[0])
    done = env.post(
        f"{API}/projects/{proj}/items/{ITEMS[0]}/recycle",
        json={"confirmed": True, "token": plan["token"]},
        headers={"X-Reviewer": "R"},
    )
    assert done.status_code == 200, done.text
    [n] = edits()
    assert n >= 1
