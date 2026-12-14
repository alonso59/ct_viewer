"""Session characterization (TST-29): one scripted review session on the synthetic dataset freezes
the raw event files of every namespace, the state derived from them (also by a new app instance on
the same workspace) and the body of every GET the session can answer. A failure means persisted
or served data changed; decide whether that was intended before regenerating the golden with
`RW_WRITE_GOLDEN=1`."""

from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

import app
from app.config import Settings
from app.main import create_app
from app.variables.rebuild import rebuild_pending
from tests.test_api_ingest import API, ctx_of, do_import
from tests.test_recycle_bin import settle

GOLDEN = Path(__file__).parent / "data" / "session_dataset900.json"
R = {"X-Reviewer": "Dr. Golden", "X-Session-Id": "tab-1"}
SCAN = ("case_00001", "03")
FULL, VOI_L = "case_00001.03.complete.-", "case_00001.03.voi.L"
EVENT_FILES = (
    "curation/events.jsonl",
    "curation/comments.jsonl",
    "curation/assignments.jsonl",
    "events/phase.jsonl",
    "events/labeling.jsonl",
    "logs/recycle.jsonl",
)
# Values that depend on the clock, the host or the machine's load, never on the session.
VOLATILE = re.compile(
    r"(^|_)(at|time|seconds|duration|elapsed|eta|mtime|uptime|free|pid|version|versions|"
    r"started|finished|updated|created|opened|bytes_per_s|rate|free_bytes|etag|token)$"
)
ULID = re.compile(r"\b[0-9A-HJKMNP-TV-Z]{26}\b")
STAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?")


class Normalizer:
    """Ids become `<ID1>`, `<ID2>`… in order of appearance, so their relations stay checked."""

    def __init__(self, roots: dict[str, Path]) -> None:
        self.roots = sorted(((str(p), name) for name, p in roots.items()), key=lambda r: -len(r[0]))
        self.ids: dict[str, str] = {}

    def text(self, s: str) -> str:
        for path, name in self.roots:
            s = s.replace(path, f"<{name}>")
        s = STAMP.sub("<TS>", s)
        s = s.replace(app.__version__, "<VERSION>")
        return ULID.sub(lambda m: self.ids.setdefault(m.group(0), f"<ID{len(self.ids) + 1}>"), s)

    def __call__(self, v: Any, key: str = "") -> Any:
        if VOLATILE.search(key) and v is not None and not isinstance(v, (dict, list)):
            return "<VOLATILE>"
        if isinstance(v, dict):
            return {self.text(str(k)): self(x, str(k)) for k, x in v.items()}
        if isinstance(v, list):
            return [self(x, key) for x in v]
        if isinstance(v, float):
            return round(v, 9)
        return self.text(v) if isinstance(v, str) else v


def session(client: TestClient, data_root: Path) -> dict[str, str]:
    ctx = ctx_of(client)
    pid = client.post(f"{API}/projects", json={"name": "golden", "packs": ["ccrcc"]}).json()[
        "project_id"
    ]
    do_import(client, pid, data_root)
    settle(ctx)
    base = f"{API}/projects/{pid}"

    def ok(response: Any) -> Any:
        assert response.status_code < 300, response.text
        return response.json() if response.content else None

    # Curation: a decision, its correction, a scan and a case target.
    for body in (
        {"item_id": FULL, "target": "seg", "status": "accepted"},
        {"item_id": FULL, "target": "seg", "status": "needs_minor_correction", "comment": "rim"},
        {"item_id": FULL, "target": "scan", "status": "accepted"},
        {"case_id": SCAN[0], "target": "case", "status": "accepted"},
    ):
        ok(client.post(f"{base}/curation/events", json=body, headers=R))
    # Phase: a selection, then a new one on the same scan (the last one wins).
    for value in ("NC", "CMP"):
        phase = {"case_id": SCAN[0], "scan_idx": SCAN[1], "value": value}
        ok(client.post(f"{base}/phase/events", json=phase, headers=R))
    # Labeling: create, edit, delete and restore a table.
    lab = f"{API}/plugins/labeling/projects/{pid}/tables"
    columns = [{"name": "Grade", "type": "category", "levels": ["G1", "G2", "G3"]}]
    table = ok(client.post(lab, json={"name": "Review", "level": "case", "columns": columns}))
    tid, grade = table["table_id"], table["columns"][0]["column_id"]
    for value in ("G2", "G3"):
        cells = {"cells": [{"column_id": grade, "target": SCAN[0], "value": value}]}
        ok(client.post(f"{lab}/{tid}/cells", json=cells, headers=R))
    ok(client.patch(f"{lab}/{tid}", json={"name": "Review v2"}))
    ok(client.patch(f"{lab}/{tid}", json={"hidden": True}))
    ok(client.patch(f"{lab}/{tid}", json={"hidden": False}))
    # Recycle one VOI and restore it.
    url = f"{base}/items/{VOI_L}/recycle"
    plan = ok(client.get(url, params={"scope": "voi"}))
    confirm = {"confirmed": True, "token": plan["token"]}
    rid = ok(client.post(url, params={"scope": "voi"}, json=confirm, headers=R))["recycle_id"]
    settle(ctx)
    restore = ok(client.get(f"{base}/recycle-bin/{rid}/restore"))
    confirm = {"confirmed": True, "token": restore["token"]}
    ok(client.post(f"{base}/recycle-bin/{rid}/restore", json=confirm, headers=R))
    settle(ctx)
    deadline = time.monotonic() + 60
    while rebuild_pending(pid):
        assert time.monotonic() < deadline, "variables never rebuilt"
        time.sleep(0.1)
    return {"pid": pid, "tid": tid, "rid": rid}


def derived(client: TestClient, ids: dict[str, str]) -> dict[str, Any]:
    base = f"{API}/projects/{ids['pid']}"
    lab = f"{API}/plugins/labeling/projects/{ids['pid']}/tables"
    reads = {
        "curation_state": f"{base}/curation/state",
        "cases": f"{base}/cases?limit=2000",
        "phase_state": f"{base}/phase/state",
        "label_tables": lab,
        "label_cells": f"{lab}/{ids['tid']}/cells",
        "recycle_bin": f"{base}/recycle-bin",
    }
    return {name: client.get(path).json() for name, path in reads.items()}


def fill(path: str, ids: dict[str, str]) -> str | None:
    """A GET path with the session's ids, or None when the session has nothing to answer it."""
    values = {"pid": ids["pid"], "iid": FULL, "cid": SCAN[0], "case_id": SCAN[0]}
    if path.startswith(f"{API}/plugins/labeling/"):
        values["tid"] = ids["tid"]
    elif path.startswith(f"{API}/tasks/"):
        values["tid"] = "radiomics.pyradiomics"
    elif path.endswith("/mesh/{label}"):
        values["label"] = "1"
    elif path.endswith("/recycle-bin/{rid}/restore"):
        values["rid"] = ids["rid"]
    elif path.startswith(f"{API}/plugins/") and path.endswith("{plugin_id}"):
        values["plugin_id"] = "labeling"
    names = re.findall(r"\{(\w+)\}", path)
    if path == f"{API}/projects/{{pid}}/events" or any(n not in values for n in names):
        return None  # the SSE stream never ends
    url = re.sub(r"\{(\w+)\}", lambda m: values[m.group(1)], path)
    return f"{url}?case_id={SCAN[0]}" if path.endswith("/curation/threads") else url


def surface(client: TestClient, ids: dict[str, str], norm: Normalizer) -> dict[str, Any]:
    out: dict[str, Any] = {}
    skipped: list[str] = []
    for path, ops in sorted(client.app.openapi()["paths"].items()):  # type: ignore[attr-defined]
        if "get" not in ops:
            continue
        url = fill(path, ids)
        if url is None:
            skipped.append(path)
            continue
        r = client.get(url)
        if r.status_code == 202:
            settle(ctx_of(client))  # the work this read started must not race the next reads
        kind = r.headers.get("content-type", "").split(";")[0]
        entry: dict[str, Any] = {"status": r.status_code, "type": kind}
        if kind.endswith("json"):
            body = r.json()
            if path == f"{API}/jobs":  # jobs started in the same instant may list in any order
                body = sorted(body, key=lambda j: (j["kind"], j["created_at"]))
            entry["body"] = norm(body)
        elif kind.startswith("text/"):
            entry["body"] = norm.text(r.text)
        out[path] = entry
    return {"answered": out, "skipped": skipped}


def raw_events(workspace: Path, pid: str, norm: Normalizer) -> dict[str, Any]:
    pdir = workspace / "projects" / pid
    files = {name: pdir / name for name in EVENT_FILES}
    return {
        name: [norm(json.loads(line)) for line in path.read_text().splitlines() if line.strip()]
        for name, path in files.items()
        if path.exists()
    }


def test_session_events_state_and_api_surface_are_frozen(
    data_root: Path, settings: Settings
) -> None:
    roots = {"WORKSPACE": settings.workspace_root, "DATA": data_root.parent}
    norm = Normalizer(roots)
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        ids = session(client, data_root)
        state = derived(client, ids)
        api = surface(client, ids, norm)
    events = raw_events(settings.workspace_root, ids["pid"], norm)
    # The next instance replays the same files into the same state (CT-04).
    with TestClient(create_app(settings, inline_jobs=True)) as again:
        assert Normalizer(roots)(derived(again, ids)) == Normalizer(roots)(state)
    golden = {"events": events, "state": norm(state), "api": api}
    if os.environ.get("RW_WRITE_GOLDEN") == "1":
        GOLDEN.write_text(json.dumps(golden, indent=1, sort_keys=True) + "\n")
    expected = json.loads(GOLDEN.read_text())
    changed = [
        p for p, v in golden["api"]["answered"].items() if v != expected["api"]["answered"].get(p)
    ]
    assert golden == expected, f"changed routes: {changed}"
