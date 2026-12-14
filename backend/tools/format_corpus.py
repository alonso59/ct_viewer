"""Cross-release format check: write a small project with one release, open it with another.

Run from the `backend/` folder of the release whose `app` should be used; the script talks to
that release only through `create_app` and the HTTP API, so the same file drives old releases:

    python /path/to/tools/format_corpus.py write <workspace> <data_root>
    python /path/to/tools/format_corpus.py check <workspace> <data_root>

`write` builds a project on the synthetic fixtures (import, a mask decision, a phase selection
and a label cell, a builtin task run when the release has the CI task); `check` opens every
project of a workspace, reads its event logs, then opens it again with each `project.json`
replaced by its `project.json.bak` (the rollback copy), and fails on any refused read. Both
print a JSON summary. Synthetic data only.
"""

from __future__ import annotations

import json
import shutil
import sys
import time
from pathlib import Path
from typing import Any

REPO = Path.cwd().parent  # run from backend/: that release's `app` and plugins are used
sys.path[:0] = [str(Path.cwd()), str(REPO)]

from fastapi.testclient import TestClient  # noqa: E402

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402

API = "/api/v1"
HDR = {"X-Reviewer": "format-corpus"}


def _builtin_threshold(c: TestClient) -> bool:
    """The CI task as a builtin (as the tests register it), when this release allows that."""
    try:
        from app.tasks.registry import manifest_hash, parse_manifest

        path = REPO / "plugins" / "threshold" / "task.json"
        m, _ = parse_manifest(path)
        runtime = {"type": "builtin", "entry": "plugins.threshold.run:run", "command": None}
        m = m.model_copy(update={"runtime": m.runtime.model_copy(update=runtime)})
        reg = c.app.state.ctx.registry  # type: ignore[attr-defined]
        reg.tasks.pop(m.id, None)
        reg.add(m, manifest_hash(m.model_dump_json().encode()), "builtin", path)
        return True
    except Exception:  # an older registry: the corpus then has no task run
        return False


def _client(workspace: Path, data_root: Path) -> TestClient:
    settings = Settings(
        workspace_root=workspace,
        allowed_data_roots=str(data_root.resolve()),
        allowed_derived_roots=str((workspace.parent / "derived").resolve()),
        _env_file=None,
    )  # type: ignore[call-arg]
    return TestClient(create_app(settings, inline_jobs=True), base_url="http://localhost")


def _ok(response: Any) -> Any:
    if response.status_code >= 400:
        raise SystemExit(f"{response.request.method} {response.request.url.path}: {response.text}")
    return response.json() if response.content else None


def _optional(response: Any) -> Any:
    """None when this release has no such route (an older release)."""
    return None if response.status_code in {404, 405} else _ok(response)


def _wait(c: TestClient, job_id: str) -> None:
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        if _ok(c.get(f"{API}/jobs/{job_id}"))["status"] in {"succeeded", "failed", "cancelled"}:
            return
        time.sleep(0.05)
    raise SystemExit(f"job {job_id} did not finish")


def write(workspace: Path, data_root: Path) -> dict[str, Any]:
    (workspace.parent / "derived").mkdir(parents=True, exist_ok=True)
    with _client(workspace, data_root) as c:
        pid = _ok(c.post(f"{API}/projects", json={"name": "corpus", "packs": ["ccrcc"]}))[
            "project_id"
        ]
        preview = _ok(
            c.post(f"{API}/projects/{pid}/imports/preview", json={"root": str(data_root)})
        )
        _wait(
            c,
            _ok(
                c.post(f"{API}/projects/{pid}/imports", json={"preview_id": preview["preview_id"]})
            )["job_id"],
        )
        items = _ok(c.get(f"{API}/projects/{pid}/items?limit=2000"))["items"]
        item = next(i for i in items if i.get("masks") or i.get("mask"))
        body = {"item_id": item["item_id"], "target": "seg", "status": "accepted"}
        _ok(c.post(f"{API}/projects/{pid}/curation/events", json=body, headers=HDR))
        scan = {"case_id": item["case_id"], "scan_idx": item["scan_idx"]}
        value = "NC" if (item.get("phase") or {}).get("canonical") != "NC" else "CMP"
        phase = {**scan, "value": value}
        _optional(c.post(f"{API}/projects/{pid}/phase/events", json=phase, headers=HDR))
        lab = f"{API}/plugins/labeling/projects/{pid}/tables"
        columns = [{"name": "Grade", "type": "category", "levels": ["G1", "G2"]}]
        table = _optional(c.post(lab, json={"name": "corpus", "level": "case", "columns": columns}))
        if table:
            cell = {"column_id": table["columns"][0]["column_id"], "target": item["case_id"]}
            cells = {"cells": [{**cell, "value": "G2"}]}
            _ok(c.post(f"{lab}/{table['table_id']}/cells", json=cells, headers=HDR))
        run = None
        if _builtin_threshold(c):
            derived = str((workspace.parent / "derived").resolve())
            _ok(
                c.put(
                    f"{API}/projects/{pid}/roots/DERIVED", json={"path": derived, "role": "derived"}
                )
            )
            started = _ok(
                c.post(
                    f"{API}/projects/{pid}/task-runs",
                    json={
                        "task_id": "segment.threshold",
                        "settings": {"threshold": 100},
                        "selection": {"item_ids": [item["item_id"]]},
                    },
                )
            )
            _wait(c, started["job_id"])
            run = started["run_id"]
        return {"project_id": pid, "items": len(items), "task_run": run}


def check(workspace: Path, data_root: Path) -> dict[str, Any]:
    out = _read_all(workspace, data_root)
    rollback = workspace.with_name(workspace.name + ".rollback")  # same parent: same roots
    shutil.rmtree(rollback, ignore_errors=True)
    shutil.copytree(workspace, rollback, symlinks=True)
    try:
        baks = sorted(rollback.glob("projects/**/project.json.bak"))
        for bak in baks:
            bak.replace(bak.with_name("project.json"))
        _read_all(rollback, data_root)
    finally:
        shutil.rmtree(rollback, ignore_errors=True)
    return {**out, "rollback_projects": len(baks)}


def _read_all(workspace: Path, data_root: Path) -> dict[str, Any]:
    out: dict[str, Any] = {}
    with _client(workspace, data_root) as c:
        for row in _ok(c.get(f"{API}/projects")):
            pid = row["project_id"]
            _ok(c.get(f"{API}/projects/{pid}"))
            items = _ok(c.get(f"{API}/projects/{pid}/items?limit=2000"))["items"]
            events = _ok(c.get(f"{API}/projects/{pid}/curation/events?limit=500"))
            state = _ok(c.get(f"{API}/projects/{pid}/curation/state"))
            runs = _ok(c.get(f"{API}/projects/{pid}/task-runs"))
            for run in runs:
                _ok(c.get(f"{API}/projects/{pid}/task-runs/{run['run_id']}"))
            phase = _optional(c.get(f"{API}/projects/{pid}/phase/state"))
            lab = f"{API}/plugins/labeling/projects/{pid}/tables"
            tables = _optional(c.get(lab)) or []
            labels = [len(_ok(c.get(f"{lab}/{t['table_id']}/history"))) for t in tables]
            out[pid] = {
                "items": len(items),
                "events": len(events["items"] if isinstance(events, dict) else events),
                "state_events": state["n_events"],
                "phase_events": phase["n_events"] if phase else None,
                "label_events": labels,
                "task_runs": [r["status"] for r in runs],
            }
    return out


if __name__ == "__main__":
    command, workspace, data_root = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
    import app

    result = {"write": write, "check": check}[command](workspace.resolve(), data_root.resolve())
    print(json.dumps({"app": app.__version__, "app_path": app.__file__, **result}, indent=2))
