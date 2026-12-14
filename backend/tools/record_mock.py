"""Record the mock API from the real backend on the synthetic fixtures.

cd backend && .venv/bin/python -m tools.record_mock      # or `make record-mock`

Runs the app in-process (inline jobs) on a temporary workspace with ALLOWED_DATA_ROOTS = the
fixtures (read only), plays one demo scenario through the HTTP API (project, import,
curation decisions, a phase selection, label tables, a radiomics run, a DICOM conversion) and
writes every exchange to `frontend/src/api/mock/recorded.json`. The frontend's mock mode
(`VITE_API_MODE=mock`, unit tests) replays these responses and computes nothing itself.

Redaction: the project id becomes a fixed id; the fixture folder is `/data`, the workspace
`/workspace`, the derived folder `/derived`; the recording fails if any other absolute host path
is left. The fixtures are synthetic (no PHI).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from tools.record_dataset_projects import main as record_dataset_projects
from tools.record_open_paging import main as record_open_paging
from tools.record_recycle import main as record_recycle
from tools.recording import (
    API,
    DEMO_PID,
    OUT,
    REPO,
    Recorder,
    app_client,
    dump,
    redact,
    scratch,
    wait_jobs,
    wait_source_operation,
    write,
)

FIXTURES = REPO / ".fixtures" / "synthetic"
AP, MK = {"X-Reviewer": "Dr. AP"}, {"X-Reviewer": "Dr. MK"}


def scenario(rec: Recorder, data: Path, derived: Path) -> None:
    c = rec.c
    call, get = rec.call, rec.get
    p = call("POST", f"{API}/projects", {"name": "Dataset900 (synthetic)", "description": ""})
    pid = p["project_id"]
    P = f"{API}/projects/{pid}"
    call("POST", f"{P}/packs", {"pack_id": "ccrcc"})
    call("PUT", f"{P}/roots/DERIVED", {"path": str(derived), "role": "derived"})
    root = str(data / "Dataset900")
    pv = call(
        "POST",
        f"{P}/imports/preview",
        {
            "root": root,
            "alias": "DATA",
            "detect": True,
            "adapter": None,
            "options": {},
            "add": False,
        },
    )
    call("POST", f"{P}/imports", {"preview_id": pv["preview_id"]})
    wait_jobs(c, pid)

    # The app reports the open; a stale settings write (412), a fresh one, a view link
    call("POST", f"{P}/opened")
    etag = get(P)["etag"]
    call("PATCH", P, {"description": "stale"}, {"If-Match": '"stale"'}, ok=(412,))
    call("PATCH", P, {"description": "Synthetic demo dataset"}, {"If-Match": etag})
    call("POST", f"{P}/view-token")
    call("DELETE", f"{P}/view-token")
    etag = get(P)["etag"]
    labels = get(P)["label_map"]
    call("PATCH", P, {"label_map": labels}, {"If-Match": etag})

    # The demo review story (two reviewers, one case in the queue, one rejected)
    def decide(who: dict[str, str], item: str, target: str, status: str, **extra: Any) -> None:
        ev = {
            "item_id": item,
            "case_id": item.split(".")[0],
            "target": target,
            "status": status,
            "priority": "medium",
            "comment": "",
            "add_to_queue": False,
            "context": {},
            "source": "ui",
        }
        call("POST", f"{P}/curation/events", {**ev, **extra}, who)

    for n in ("01", "02", "03"):
        decide(AP, f"case_00001.{n}.complete.-", "seg", "accepted")
    decide(AP, "case_00002.01.complete.-", "seg", "accepted")
    decide(
        AP,
        "case_00002.03.complete.-",
        "label:2",
        "needs_minor_correction",
        comment="Tumor boundary leaks into renal sinus on slices 20-26",
        context={"viewer": {"axis": "axial", "slice": 24, "ww": 400, "wl": 50}},
    )
    decide(MK, "case_00003.01.complete.-", "seg", "accepted")
    decide(
        MK,
        "case_00014.01.complete.-",
        "label:2",
        "needs_major_correction",
        priority="high",
        comment="Tumor under-segmented; lower pole missing",
        add_to_queue=True,
    )
    decide(
        AP,
        "case_00016.01.complete.-",
        "seg",
        "rejected",
        priority="high",
        comment="Mask shifted ~10 mm against the image",
    )
    # One native phase selection (case_00002 scan 02, CMP at import → NP)
    call(
        "POST",
        f"{P}/phase/events",
        {
            "case_id": "case_00002",
            "scan_idx": "02",
            "value": "NP",
            "source": "manual",
            "session_id": "record",
        },
        AP,
    )
    get(f"{P}/phase/events?case_id=case_00002&scan_idx=02&limit=500")

    # A case table with values, a scan table with a reference column, a deleted table
    T = f"{API}/plugins/labeling/projects/{pid}/tables"
    review = call(
        "POST",
        T,
        {
            "name": "Review",
            "level": "case",
            "columns": [
                {"name": "Grade", "type": "category", "levels": ["G1", "G2"]},
                {"name": "Size", "type": "number", "unit": "mm", "max": 100},
                {"name": "Smoker", "type": "bool"},
                {"name": "Note", "type": "text"},
            ],
        },
    )
    grade, size = (col["column_id"] for col in review["columns"][:2])
    call(
        "POST",
        f"{T}/{review['table_id']}/cells",
        {
            "cells": [
                {"column_id": grade, "target": "case_00001", "value": "G1"},
                {"column_id": size, "target": "case_00001", "value": 42},
                {"column_id": grade, "target": "case_00002", "value": "G2"},
            ]
        },
        AP,
    )
    # A column patch (no change), the answer the table's edits replay
    call(
        "PATCH",
        f"{T}/{review['table_id']}",
        {"columns": [{"column_id": size, "name": "Size", "unit": "mm"}]},
    )
    phase_tab = call(
        "POST",
        T,
        {
            "name": "Phase check",
            "level": "scan",
            "columns": [
                {"name": "App phase", "ref": "phase.effective"},
                {"name": "Mine", "type": "text"},
            ],
        },
    )
    # A reference column is read-only (the refusal is recorded)
    ref = phase_tab["columns"][0]["column_id"]
    call(
        "POST",
        f"{T}/{phase_tab['table_id']}/cells",
        {"cells": [{"column_id": ref, "target": "case_00001.01", "value": "NC"}]},
        AP,
        ok=(400, 409, 422),
    )
    mine = phase_tab["columns"][1]["column_id"]
    call(
        "POST",
        f"{T}/{phase_tab['table_id']}/cells",
        {"cells": [{"column_id": mine, "target": "case_00001.02", "value": "arterial?"}]},
        AP,
    )
    scratch = call(
        "POST",
        T,
        {"name": "Scratch", "level": "case", "columns": [{"name": "Note", "type": "text"}]},
    )
    call("PATCH", f"{T}/{scratch['table_id']}", {"hidden": True})
    for t in (review, phase_tab):
        get(f"{T}/{t['table_id']}/cells", paged=True)
    get(f"{T}/{review['table_id']}/history?target=case_00001&column_id={size}")

    # One derived grouping variable
    call(
        "POST",
        f"{P}/variables/derived",
        {
            "op": "bin",
            "name": "marker_group",
            "source": "marker_a",
            "quantiles": [0.5],
            "labels": ["low", "high"],
        },
    )

    # The engine defaults as a profile, one run (first-order + shape, NP, tumor)
    # validate, estimate and runs are the task routes of `radiomics.pyradiomics`
    rad = "radiomics.pyradiomics"
    get(f"{API}/radiomics/schema")
    check = {"settings": {}, "labels": [2], "n_items": 10}
    call("POST", f"{API}/tasks/{rad}/validate", check)
    call("POST", f"{P}/radiomics/profiles", {"name": "Engine defaults", "settings": {}})
    settings = {"features": {"firstorder": None, "shape": ["MeshVolume"]}}
    sel = {"scope": "complete", "labels": [2], "filter": {"phase": ["NP"]}, "seg_id": "imported"}
    call("POST", f"{P}/tasks/{rad}/estimate", {"settings": settings, "selection": sel})
    run = call(
        "POST",
        f"{P}/task-runs",
        {"task_id": rad, "name": "NP tumor first-order", "settings": settings, "selection": sel},
        AP,
    )
    wait_jobs(c, pid)
    rid = run["run_id"]
    R = f"{P}/radiomics/runs/{rid}"
    get(f"{P}/task-runs?task={rad}")
    get(f"{P}/task-runs/{rid}")
    get(f"{R}/features?format=json&shape=long")
    get(f"{R}/population?label=2")
    get(f"{P}/task-runs/{rid}/errors")
    for view, body in (
        ("run-overview", {}),
        ("outliers", {"threshold": 3}),
        ("missing-matrix", {}),
        ("feature-distribution", {"feature": "original_firstorder_Mean"}),
        ("feature-vs-volume", {"feature": "original_firstorder_Mean"}),
        ("correlation", {}),
        ("embedding", {}),
        ("phase-side-consistency", {"feature": "original_firstorder_Mean"}),
        ("balance", {"variable": "marker_group", "other": "phase.effective"}),
        ("association", {"variable": "marker_a"}),
        ("group-comparison", {"variable": "marker_group", "feature": "original_firstorder_Mean"}),
    ):
        call("POST", f"{P}/tables/{rid}/views/{view}", body, ok=(200, 422))

    # A VOI extraction: its lesions, sampling profile (recomputed, one saved variant) and the
    # lesions table read by the dashboard
    vsel = {"seg_id": "imported", "item_ids": [f"case_{n:05d}.01.complete.-" for n in (1, 2, 3)]}
    vset = {"region": "kidney", "resample_mm": 1.0, "bin_percentiles": [50]}
    vrun = call(
        "POST",
        f"{P}/task-runs",
        {"task_id": "voi.extract", "name": "Kidney VOIs", "settings": vset, "selection": vsel},
        AP,
    )
    wait_jobs(c, pid)
    V = f"{API}/plugins/voi/projects/{pid}/runs/{vrun['run_id']}"
    get(f"{P}/task-runs/{vrun['run_id']}")
    get(f"{V}/results?view=cases&offset=0&limit=1")
    get(f"{V}/results?view=scans&offset=0&limit=50")
    call("POST", f"{V}/profile", {})
    call("POST", f"{V}/profile", {"balancing_alpha": 1})
    call("PUT", f"{V}/profiles/balanced", {"balancing_alpha": 1}, AP)
    get(f"{V}/profiles")
    lesions = f"{vrun['run_id']}-lesions"
    get(f"{P}/tables/{lesions}")
    get(f"{P}/tables/{rid}")
    for view, body in (
        ("run-overview", {}),
        ("missing-matrix", {}),
        ("feature-distribution", {"feature": "volume_ml"}),
    ):
        call("POST", f"{P}/tables/{lesions}/views/{view}", body, ok=(200, 422))
    get(f"{P}/tables")
    get(f"{P}/analyses")

    # The catalogue, the threshold task's validate / preflight / estimate
    tasks = get(f"{API}/tasks")
    for t in tasks["tasks"]:
        get(f"{API}/tasks/{t['manifest']['id']}")
    call("POST", f"{API}/tasks/segment.threshold/validate", {"settings": {}})
    call("POST", f"{P}/tasks/segment.threshold/preflight", {"selection": {}, "settings": {}})
    call("POST", f"{P}/tasks/segment.threshold/estimate", {"selection": {}, "settings": {}})
    get(f"{P}/task-runs")

    # Dry run and conversion of one DICOM patient folder into the workspace
    src = {"source": str(data / "dicom" / "P900")}
    call("POST", f"{API}/tasks/dicom.convert/estimate", {"selection": src, "settings": {}})
    ws = call(
        "POST",
        f"{API}/task-runs",
        {"task_id": "dicom.convert", "settings": {}, "selection": src, "name": None},
    )
    wait_jobs(c)
    get(f"{API}/task-runs")
    get(f"{API}/task-runs/{ws['run_id']}")

    operation = call(
        "POST",
        f"{API}/source-operations",
        {
            "path": src["source"],
            "idempotency_key": "mock-dicom-source-operation",
            "prepare_plan": True,
        },
    )
    wait_jobs(c)
    oid = operation["operation_id"]
    wait_source_operation(c, oid)
    planned = get(f"{API}/source-operations/{oid}")
    if planned["stage"] != "ready":
        raise SystemExit(
            f"record-mock: durable DICOM plan: {planned['status']} / {planned['stage']}"
        )
    get(f"{API}/source-operations/{oid}/plan")
    call(
        "POST",
        f"{API}/source-operations/{oid}/convert",
        {
            "expected_revision": planned["revision"],
            "expected_attempt": planned["attempt"],
            "plan_attempt": planned["plan_attempt"],
            "inventory_generation": planned["summary"]["generation"],
            "name": "background-dataset",
        },
    )
    wait_jobs(c)
    wait_source_operation(c, oid)
    get(f"{API}/source-operations/{oid}")
    get(f"{API}/source-operations")
    get(f"{API}/task-runs")

    imported_seg = call(
        "POST",
        f"{P}/segmentations/imports",
        {
            "seg_id": "reviewed",
            "name": "Reviewed masks",
            "root": root,
            "template": "seg/{scan_idx}_{case_id}.nii.gz",
            "mode": "combined",
            "item_id": None,
        },
    )
    wait_jobs(c, pid)
    assert c.get(f"{API}/jobs/{imported_seg['job_id']}").json()["status"] == "succeeded"
    call("DELETE", f"{P}/segmentations/imported/labels/1")
    call("POST", f"{P}/segmentations/imported/labels/1/restore")
    call("DELETE", f"{P}/segmentations/reviewed")
    call("POST", f"{P}/segmentations/reviewed/restore")
    call("DELETE", f"{P}/segmentations/reviewed")
    call("POST", f"{P}/segmentations/reindex")
    wait_jobs(c, pid)

    # Reads of the final state (what the workbench fetches)
    get(f"{API}/health")
    get(f"{API}/projects?archived=false")
    get(f"{API}/projects?archived=true")
    get(P)
    get(f"{P}/roots")
    get(f"{API}/packs")
    get(f"{API}/plugins")
    get(f"{API}/plugins?project={pid}")
    get(f"{P}/imports")
    get(f"{P}/warnings", paged=True)
    get(f"{P}/variables")
    get(f"{P}/segmentations")
    get(f"{P}/segmentations?removed=true")
    get(f"{P}/layers")
    get(f"{P}/curation/state")
    get(f"{P}/curation/binding")
    get(f"{P}/curation/queue?format=json")
    get(f"{P}/curation/events", paged=True)
    get(f"{P}/phase/events?limit=500")
    get(f"{P}/radiomics/profiles", paged=True)
    get(T)
    get(f"{T}?deleted=true")
    get(f"{API}/jobs?project={pid}")
    cases = get(f"{P}/cases", paged=True)
    get(f"{P}/items", paged=True)
    for q in (
        "phase=NP",
        "curation_status=accepted",
        "curation_status=needs_major_correction",
        "q=case_0001",
    ):
        get(f"{P}/cases?{q}", paged=True)
    for cs in cases["items"]:
        d = get(f"{P}/cases/{cs['case_id']}")
        for scan in d["scans"]:
            for it in scan["items"]:
                get(f"{P}/items/{it['item_id']}")
    # Folder browser over the fixtures
    call("POST", f"{API}/fs/list", {"path": None, "role": "source", "scope": "locations"})
    for sub in ("", "Dataset900", "Dataset900/nifti", "dicom"):
        call(
            "POST",
            f"{API}/fs/list",
            {"path": str(data / sub) if sub else str(data), "role": "source", "scope": "locations"},
        )
    # Settings: storage, compute (no runner: nothing about a scheduler is known) and backups
    get(f"{API}/storage")
    get(f"{API}/compute")
    get(f"{P}/backups")


def main() -> None:
    if not (FIXTURES / "expected.json").exists():
        raise SystemExit("record-mock: run `make fixtures` first (.fixtures/synthetic)")
    with scratch("rw-record-") as s:
        # External manifests used by the mock: CI threshold plus the shipped nnU-Net task.
        (s.plugins / "threshold").symlink_to(REPO / "plugins" / "threshold")
        (s.plugins / "nnunet").symlink_to(REPO / "plugins" / "nnunet")
        data = str(FIXTURES.resolve())
        with app_client(s, allowed_data_roots=data, dicom_memory_mb=1024, job_workers=2) as client:
            rec = Recorder(client)
            scenario(rec, FIXTURES.resolve(), s.derived.resolve())
            pid = next(
                e["response"]["project_id"]
                for e in rec.log.values()
                if e["method"] == "POST" and e["path"] == f"{API}/projects"
            )
            version = client.get(f"{API}/health").json().get("version")
        exchanges = json.loads(
            redact(dump(list(rec.log.values())), pid, FIXTURES, s.workspace, s.derived, s.plugins)
        )
    head = {
        "format": 1,
        "note": "Written by `make record-mock` (backend/tools/record_mock.py); do not edit.",
        "backend_version": version,
        "project_id": DEMO_PID,
    }
    write(head, exchanges)
    kib = OUT.stat().st_size // 1024
    print(f"record-mock: {len(rec.log)} exchanges → {OUT.relative_to(REPO)} ({kib} KiB)")
    # Recycling needs its own disposable source dataset; the demo fixtures stay immutable.
    record_recycle()
    record_dataset_projects()
    record_open_paging()


if __name__ == "__main__":
    main()
