"""Task framework (TSK-01..12, API-42..47): manifests, schema validation, preflight, builtin
runtime on the fake `segment.threshold` plugin, mask registration as a segmentation set,
run record, cancel/resume, derived ledger. Inline jobs (threads)."""

from __future__ import annotations

import hashlib
import json
import os
import time
from collections.abc import Iterator
from contextvars import ContextVar
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.jobs.runs import RunStore
from app.main import create_app
from app.tasks import registration
from app.tasks.models import Requires, TaskManifest, TaskRunOutput
from app.tasks.records import Live
from app.tasks.registry import manifest_hash, parse_manifest
from app.tasks.schema import normalize
from tests.test_api_ingest import ctx_of, do_import, wait
from tests.test_contract import assert_problem
from tests.test_format_v2 import derived_settings
from tests.test_projects_api import patch_project
from tests.test_source_operation_conversion import native_run, prepared_operation
from tests.test_source_operations_api import API as OPERATIONS
from tests.test_source_operations_api import control, wait_operation
from tools.make_fixtures import DATASET

API = "/api/v1"
REPO = Path(__file__).resolve().parents[2]
THRESHOLD = REPO / "plugins" / "threshold" / "task.json"
ITEMS = [f"case_{n:05d}.01.complete.-" for n in (1, 2, 3)]


def builtin_threshold() -> TaskManifest:
    """The CI plugin's manifest with the builtin runtime (TST-14 runs it under both)."""
    m, _ = parse_manifest(THRESHOLD)
    return m.model_copy(
        update={
            "runtime": m.runtime.model_copy(
                update={"type": "builtin", "entry": "plugins.threshold.run:run", "command": None}
            )
        }
    )


@pytest.fixture
def plugins_root(tmp_path: Path) -> Path:
    root = tmp_path / "plugins_root"
    (root / "bad").mkdir(parents=True)
    (root / "bad" / "task.json").write_text("{not json")
    (root / "builtin").mkdir()
    (root / "builtin" / "task.json").write_text(
        json.dumps({**json.loads(THRESHOLD.read_text()), "id": "x.builtin",
                    "runtime": {"type": "builtin", "entry": "a:b"}})
    )  # fmt: skip
    (root / "threshold").symlink_to(THRESHOLD.parent)
    return root


@pytest.fixture
def env(tmp_path: Path, fixtures_copy: Path, plugins_root: Path) -> Iterator[TestClient]:
    derived = tmp_path / "derived"
    derived.mkdir()
    s = derived_settings(tmp_path, fixtures_copy / DATASET, derived)
    s.plugins_root = plugins_root
    with TestClient(create_app(s, inline_jobs=True)) as c:
        reg = ctx_of(c).registry
        reg.tasks.pop("segment.threshold")
        m = builtin_threshold()
        reg.add(m, manifest_hash(m.model_dump_json().encode()), "builtin")
        yield c


@pytest.fixture
def proj(env: TestClient, data_root: Path, tmp_path: Path) -> str:
    pid = str(
        env.post(f"{API}/projects", json={"name": "t", "packs": ["ccrcc"]}).json()["project_id"]
    )
    do_import(env, pid, data_root)
    return pid


def with_derived(c: TestClient, pid: str, tmp_path: Path) -> Path:
    d = tmp_path / "derived"
    r = c.put(f"{API}/projects/{pid}/roots/DERIVED", json={"path": str(d), "role": "derived"})
    assert r.status_code == 200, r.text
    return d


def run_body(**settings: Any) -> dict[str, Any]:
    return {
        "task_id": "segment.threshold",
        "settings": {"threshold": 100, **settings},
        "selection": {"item_ids": ITEMS},
    }


def finish(c: TestClient, pid: str, started: dict[str, Any]) -> dict[str, Any]:
    wait(c, started["job_id"])
    return dict(c.get(f"{API}/projects/{pid}/task-runs/{started['run_id']}").json())


def tree_hashes(root: Path) -> dict[str, str]:
    return {
        str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(root.rglob("*"))
        if p.is_file()
    }


def test_list_tasks_with_invalid_manifests(env: TestClient) -> None:
    body = env.get(f"{API}/tasks").json()
    ids = {t["manifest"]["id"]: t for t in body["tasks"]}
    assert "radiomics.pyradiomics" in ids and "segment.threshold" in ids
    rad = ids["radiomics.pyradiomics"]
    assert rad["source"] == "builtin" and rad["settings_schema_url"] == "/api/v1/radiomics/schema"
    errors = {Path(i["path"]).parent.name: i["error"] for i in body["invalid"]}
    assert "not JSON" in errors["bad"]
    assert "builtin" not in errors
    assert body["runners"] == []
    assert_problem(env.get(f"{API}/tasks/nope.task"), "not-found")


def test_external_manifest_from_plugins_root(tmp_path: Path, plugins_root: Path) -> None:
    s = derived_settings(tmp_path, tmp_path / "data", None)
    s.plugins_root = plugins_root
    with TestClient(create_app(s, inline_jobs=True)) as c:
        t = c.get(f"{API}/tasks/segment.threshold").json()
        assert t["source"] == "plugins_root" and t["manifest"]["runtime"]["type"] == "external"
        assert t["runner_online"] is False and t["manifest"]["test_only"] is True


def test_manifest_rejects_unknown_keys_and_bad_schema(tmp_path: Path) -> None:
    raw = json.loads(THRESHOLD.read_text())
    p = tmp_path / "task.json"
    p.write_text(json.dumps({**raw, "typo": 1}))
    with pytest.raises(ValueError, match="typo"):
        parse_manifest(p)
    p.write_text(json.dumps({**raw, "settings_schema": {"type": "tuple"}}))
    with pytest.raises(ValueError, match="type must be"):
        parse_manifest(p)


def test_settings_schema_subset() -> None:
    schema = json.loads(THRESHOLD.read_text())["settings_schema"]
    norm, issues = normalize(schema, {}, {})
    assert norm == {"threshold": 0, "label": 1, "delay_s": 0} and issues == []
    _, issues = normalize(schema, {}, {"label": 0, "threshold": "x", "nope": 1, "seg_id": "A!"})
    rules = {(tuple(i.loc), i.rule) for i in issues}
    assert rules == {
        (("label",), "range"), (("threshold",), "type"), (("nope",), "unknown"),
        (("seg_id",), "pattern"),
    }  # fmt: skip
    norm, issues = normalize(
        {"type": "object", "properties": {"n": {"type": "integer"}}}, {}, {"n": 2.0}
    )
    assert norm == {"n": 2} and issues == []


def test_validate_endpoint(env: TestClient) -> None:
    ok = env.post(f"{API}/tasks/segment.threshold/validate", json={"settings": {}}).json()
    assert ok["ok"] and ok["settings"]["label"] == 1 and ok["settings_hash"].startswith("sha256:")
    bad = env.post(
        f"{API}/tasks/segment.threshold/validate", json={"settings": {"label": 999}}
    ).json()
    assert not bad["ok"] and bad["settings_hash"] is None and bad["issues"][0]["loc"] == ["label"]


def test_preflight_and_suggestions(env: TestClient, proj: str) -> None:
    reg = ctx_of(env).registry
    reads = TaskManifest.model_validate(
        {
            "id": "test.reads-tumor", "version": "1", "title": "t", "kind": "features",
            "input": "items", "outputs": ["features"], "requires": {"seg": {"labels": ["tumor"]}},
            "runtime": {"type": "builtin", "entry": "plugins.threshold.run:run"},
        }
    )  # fmt: skip
    seg = reads.model_copy(
        update={"id": "test.segmenter", "outputs": ["masks"], "requires": Requires()}
    )
    reg.add(reads, "sha256:x", "builtin")
    reg.add(seg, "sha256:y", "builtin")
    r = env.post(f"{API}/projects/{proj}/tasks/test.reads-tumor/preflight", json={})
    assert r.status_code == 200, r.text
    pre = r.json()
    assert pre["n_selected"] > pre["n_ready"] > 0
    # TSK-04: a blocking IMP-08 code on the imported set is a skip reason too (readiness.py)
    known = {"no image", "no mask in imported", "no tumor label in imported"}
    known |= {f"{c} in imported" for c in ("affine_mismatch", "shape_mismatch", "missing_path")}
    known |= {f"{c} in imported" for c in ("unreadable_file", "outside_root", "missing_seg")}
    assert set(pre["missing"]) <= known
    assert "affine_mismatch in imported" in pre["missing"]
    assert "no mask in imported" in pre["missing"]
    assert {s["task_id"] for s in pre["suggestions"]} == {"test.segmenter"}  # test_only hidden
    thr = env.post(
        f"{API}/projects/{proj}/tasks/segment.threshold/preflight",
        json={"selection": {"item_ids": ITEMS}},
    ).json()
    assert thr["n_ready"] == 3 and thr["derived_root_required"] is True
    assert_problem(
        env.post(
            f"{API}/projects/{proj}/tasks/test.reads-tumor/preflight",
            json={"selection": {"seg_id": "nope"}},
        ),
        "validation",
    )


def test_estimate_builtin_sample(env: TestClient, proj: str) -> None:
    body = {"selection": {"item_ids": ITEMS}, "settings": {"threshold": 100}}
    est = env.post(f"{API}/projects/{proj}/tasks/segment.threshold/estimate", json=body).json()
    assert est["basis"] == "sample" and est["n_units"] == 3
    assert est["seconds_per_item"] is not None and est["sample_errors"] == []
    assert est["output_bytes"] and est["output_bytes"] > 0
    scratch = ctx_of(env).settings.workspace_root / ".scratch" / "estimates"
    assert not any(scratch.iterdir())  # sample outputs are disposable


def test_run_requires_derived_root(env: TestClient, proj: str) -> None:
    r = env.post(f"{API}/projects/{proj}/task-runs", json=run_body())
    assert_problem(r, "derived-root-required")
    assert r.json()["actions"] == ["choose_derived_root"]


def test_builtin_run_registers_segmentation_set(
    env: TestClient, proj: str, tmp_path: Path, data_root: Path
) -> None:
    derived = with_derived(env, proj, tmp_path)
    before = tree_hashes(data_root)
    r = env.post(f"{API}/projects/{proj}/task-runs", json=run_body(), headers={"X-Reviewer": "T"})
    assert r.status_code == 202, r.text
    run = finish(env, proj, r.json())
    assert run["status"] == "completed", run
    assert run["counts"] == {"items": 3, "ok": 3, "failed": 0, "skipped": 0, "pending": 0}
    rid = run["run_id"]
    seg_id = f"threshold-{rid[:8].lower()}"
    # TSK-10 run record
    assert run["task"]["id"] == "segment.threshold" and run["task"]["version"] == "0.1.0"
    assert run["settings"]["threshold"] == 100 and run["settings_hash"].startswith("sha256:")
    assert run["reviewer"] == "T" and run["runtime"] == "builtin" and run["attempts"] == 1
    assert [i["item_id"] for i in run["inputs"]] == ITEMS and run["inputs"][0]["image_fp"]
    assert run["versions"]["segment.threshold"] == "0.1.0" and "numpy" in run["versions"]
    out_dir = Path(run["output_dir"])
    assert out_dir == derived.resolve() / proj / "segment.threshold" / "runs" / rid
    # outputs only inside the run's output_dir (ADR-0014); sources untouched (R1)
    assert sorted(p.name for p in derived.rglob("*") if p.is_file()) == sorted(
        f"{i}.nii.gz" for i in ITEMS
    )
    assert all(out_dir in p.parents for p in derived.rglob("*.nii.gz"))
    assert tree_hashes(data_root) == before
    # segmentation set (ADR-0015) + label mapping by name (unmatched → label_{value})
    sets = {s["seg_id"]: s for s in env.get(f"{API}/projects/{proj}/segmentations").json()}
    s = sets[seg_id]
    assert s["kind"] == "task" and s["producer"]["run_id"] == rid and s["n_items"] == 3
    assert s["unmatched"] == [1] and s["label_mapping"] == {"1": 4}
    labels = {e["value"]: e["name"] for e in env.get(f"{API}/projects/{proj}").json()["label_map"]}
    assert labels[4] == "foreground"
    item = env.get(f"{API}/projects/{proj}/items/{ITEMS[0]}").json()
    assert (
        item["masks"][seg_id]["ref"]
        == f"DERIVED:{proj}/segment.threshold/runs/{rid}/{ITEMS[0]}.nii.gz"
    )
    assert item["mask"] == item["masks"]["imported"]  # default_seg unchanged
    mask = env.get(f"{API}/projects/{proj}/items/{ITEMS[0]}/mask", params={"seg": seg_id})
    assert mask.status_code == 200 and mask.content == (out_dir / f"{ITEMS[0]}.nii.gz").read_bytes()
    # default_seg switches the deprecated alias
    assert patch_project(env, proj, {"default_seg": seg_id}).status_code == 200
    item = env.get(f"{API}/projects/{proj}/items/{ITEMS[0]}").json()
    assert item["mask"] == item["masks"][seg_id]
    # outputs + ledger
    outs = env.get(f"{API}/projects/{proj}/task-runs/{rid}/outputs").json()
    assert {o["kind"] for o in outs} == {"mask", "segmentation_set"}
    pdir = ctx_of(env).workspace.project_dir(proj)
    ledger = [
        json.loads(line) for line in (pdir / "derived" / "runs.jsonl").read_text().splitlines()
    ]
    assert ledger[0]["run_id"] == rid and len(ledger[0]["outputs"]) == 3
    sha = hashlib.sha256((out_dir / f"{ITEMS[0]}.nii.gz").read_bytes()).hexdigest()
    assert sha in {o["sha256"] for o in ledger[0]["outputs"]}
    # a re-import (index rebuild) keeps the task set (the index is derived, PRJ-10)
    do_import(env, proj, data_root)
    item = env.get(f"{API}/projects/{proj}/items/{ITEMS[0]}").json()
    assert seg_id in item["masks"]
    assert env.get(f"{API}/projects/{proj}/task-runs").json()[0]["run_id"] == rid
    assert env.get(f"{API}/projects/{proj}/task-runs/{rid}/errors").json() == []
    scratch = ctx_of(env).settings.workspace_root / ".scratch" / "jobs"
    assert not scratch.exists() or not any(scratch.iterdir())


def test_explicit_seg_id_and_conflicts(env: TestClient, proj: str, tmp_path: Path) -> None:
    with_derived(env, proj, tmp_path)
    assert_problem(
        env.post(f"{API}/projects/{proj}/task-runs", json=run_body(seg_id="imported")),
        "validation",
    )
    r = env.post(f"{API}/projects/{proj}/task-runs", json=run_body(seg_id="thr-a", delay_s=0.3))
    assert r.status_code == 202
    # TSK-12: one run per (project, task)
    assert_problem(env.post(f"{API}/projects/{proj}/task-runs", json=run_body()), "job-conflict")
    run = finish(env, proj, r.json())
    assert run["status"] == "completed"
    assert "thr-a" in {s["seg_id"] for s in env.get(f"{API}/projects/{proj}/segmentations").json()}


def test_cancel_then_resume_skips_ok_items(
    env: TestClient, proj: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading
    from concurrent.futures import ThreadPoolExecutor

    from plugins.threshold import run as threshold

    with_derived(env, proj, tmp_path)
    entered, release = threading.Event(), threading.Event()
    job_dirs = []
    original = threshold._segment

    def held_segment(job, item):
        if item["item_id"] == ITEMS[1]:
            job_dirs.append(job.dir)
            entered.set()
            assert release.wait(20), "test did not release its worker"
        return original(job, item)

    monkeypatch.setattr(threshold, "_segment", held_segment)
    r = env.post(f"{API}/projects/{proj}/task-runs", json=run_body())
    assert r.status_code == 202, r.text
    started = r.json()
    rid = started["run_id"]
    pdir = ctx_of(env).workspace.project_dir(proj)
    try:
        assert entered.wait(10), "second item did not reach the cancellation barrier"
        with ThreadPoolExecutor(max_workers=1) as pool:
            cancelling = pool.submit(env.post, f"{API}/projects/{proj}/task-runs/{rid}/cancel")
            try:
                deadline = time.monotonic() + 10
                while not (job_dirs[0] / "cancel").exists():
                    assert time.monotonic() < deadline
                    time.sleep(0.01)
            finally:
                release.set()
            response = cancelling.result(timeout=20)
        assert response.status_code == 200, response.text
    finally:
        release.set()
    run = finish(env, proj, started)
    assert run["status"] == "cancelled", run
    assert 1 <= run["counts"]["ok"] < 3
    r = env.post(f"{API}/projects/{proj}/task-runs/{rid}/resume")
    assert r.status_code == 202, r.text
    run = finish(env, proj, r.json())
    assert run["status"] == "completed" and run["counts"]["ok"] == 3 and run["attempts"] == 2
    lines = (pdir / "tasks" / "runs" / rid / "items.jsonl").read_text().splitlines()
    assert len(lines) == 3  # resumed attempt ran only the remaining items
    assert_problem(env.post(f"{API}/projects/{proj}/task-runs/{rid}/resume"), "job-conflict")


def test_a_cancelled_builtin_run_stays_exclusive_until_its_worker_returns(
    env: TestClient, proj: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """S9: cancel used to release the run while the entry kept running in its pool slot."""
    import threading
    from concurrent.futures import ThreadPoolExecutor

    from plugins.threshold import run as threshold

    with_derived(env, proj, tmp_path)
    entered, release = threading.Event(), threading.Event()
    original = threshold._segment

    def held_segment(job, item):
        if item["item_id"] == ITEMS[1]:
            entered.set()
            assert release.wait(20), "test did not release its worker"
        return original(job, item)

    monkeypatch.setattr(threshold, "_segment", held_segment)
    started = env.post(f"{API}/projects/{proj}/task-runs", json=run_body()).json()
    rid = started["run_id"]
    try:
        assert entered.wait(10)
        with ThreadPoolExecutor(max_workers=1) as pool:
            cancelling = pool.submit(env.post, f"{API}/projects/{proj}/task-runs/{rid}/cancel")
            deadline = time.monotonic() + 10
            while env.get(f"{API}/projects/{proj}/task-runs/{rid}").json()["status"] != (
                "cancelling"
            ):
                assert time.monotonic() < deadline, "the run never showed cancelling"
                time.sleep(0.05)
            assert_problem(
                env.post(f"{API}/projects/{proj}/task-runs", json=run_body()), "job-conflict"
            )
            assert cancelling.result(timeout=5).json()["status"] == "cancelling"
            release.set()
            assert finish(env, proj, started)["status"] == "cancelled"
    finally:
        release.set()
    again = env.post(f"{API}/projects/{proj}/task-runs", json=run_body())
    assert again.status_code == 202, again.text
    wait(env, again.json()["job_id"])


def test_failed_items_do_not_stop_the_run(env: TestClient, proj: str, tmp_path: Path) -> None:
    with_derived(env, proj, tmp_path)
    idx = ctx_of(env).index.load(proj)
    img = ctx_of(env).workspace.resolver(proj).resolve(idx.by_id[ITEMS[1]].image.ref)  # type: ignore[union-attr]
    os.chmod(img, 0)  # unreadable for the task only
    try:
        run = finish(
            env, proj, env.post(f"{API}/projects/{proj}/task-runs", json=run_body()).json()
        )
    finally:
        os.chmod(img, 0o644)
    assert run["status"] == "completed_with_errors"
    assert run["counts"]["ok"] == 2 and run["counts"]["failed"] == 1
    errs = env.get(f"{API}/projects/{proj}/task-runs/{run['run_id']}/errors").json()
    assert [e["item_id"] for e in errs] == [ITEMS[1]] and errs[0]["status"] == "failed"


def test_unknown_run_and_items(env: TestClient, proj: str) -> None:
    assert_problem(
        env.get(f"{API}/projects/{proj}/task-runs/01JAAAAAAAAAAAAAAAAAAAAAAA"), "not-found"
    )
    body = {**run_body(), "selection": {"item_ids": ["nope.01.complete.-"]}}
    assert_problem(env.post(f"{API}/projects/{proj}/task-runs", json=body), "validation")


def test_radiomics_on_a_task_segmentation_set(env: TestClient, proj: str, tmp_path: Path) -> None:
    """RAD-05 / NFR-15: a run on a chosen `seg_id` records it; API-45 is an alias (RAD-13)."""
    pytest.importorskip("radiomics")
    with_derived(env, proj, tmp_path)
    seg = finish(
        env, proj, env.post(f"{API}/projects/{proj}/task-runs", json=run_body(seg_id="thr")).json()
    )
    assert seg["status"] == "completed"
    fg = next(
        e["value"]
        for e in env.get(f"{API}/projects/{proj}").json()["label_map"]
        if e["name"] == "foreground"
    )
    body = {
        "task_id": "radiomics.pyradiomics",
        "selection": {"item_ids": ITEMS[:2], "labels": [fg], "seg_id": "thr"},
        "settings": {"settings": {"binWidth": 25}},
    }
    r = env.post(f"{API}/projects/{proj}/task-runs", json=body, headers={"X-Reviewer": "T"})
    assert r.status_code == 202, r.text
    wait(env, r.json()["job_id"])
    run = env.get(f"{API}/projects/{proj}/task-runs/{r.json()['run_id']}").json()["radiomics"]
    errs = env.get(f"{API}/projects/{proj}/task-runs/{run['run_id']}/errors").json()
    assert run["status"] == "completed", errs
    assert run["selection"]["seg_id"] == "thr" and {i["seg_id"] for i in run["inputs"]} == {"thr"}
    idx = ctx_of(env).index.load(proj)
    assert run["inputs"][0]["mask_fp"] == idx.by_id[ITEMS[0]].masks["thr"].fp
    feats = env.get(
        f"{API}/projects/{proj}/radiomics/runs/{run['run_id']}/features", params={"format": "json"}
    ).json()
    assert feats["total"] > 0 and {row["label"] for row in feats["rows"]} == {fg}
    # the task view of a radiomics run (API-45..47, RAD-13): task shape + the RAD-09 record
    alias = {
        "task_id": "radiomics.pyradiomics",
        "settings": {"settings": {"binWidth": 25}},
        "selection": body["selection"],
    }
    r = env.post(f"{API}/projects/{proj}/task-runs", json=alias, headers={"X-Reviewer": "T"})
    assert r.status_code == 202, r.text
    wait(env, r.json()["job_id"])
    t = env.get(f"{API}/projects/{proj}/task-runs/{r.json()['run_id']}").json()
    assert t["task"]["id"] == "radiomics.pyradiomics" and t["selection"]["seg_id"] == "thr"
    assert (
        t["radiomics"]["run_id"] == t["run_id"] and t["radiomics"]["selection"]["seg_id"] == "thr"
    )
    assert {
        o["kind"] for o in env.get(f"{API}/projects/{proj}/task-runs/{t['run_id']}/outputs").json()
    } == {"features"}
    listed = {
        x["run_id"]: x["task"]["id"] for x in env.get(f"{API}/projects/{proj}/task-runs").json()
    }
    assert listed[t["run_id"]] == "radiomics.pyradiomics"
    assert_problem(
        env.post(
            f"{API}/projects/{proj}/task-runs",
            json={**body, "selection": {**body["selection"], "seg_id": "nope"}},
            headers={"X-Reviewer": "T"},
        ),
        "validation",
    )


def test_task_set_maps_the_labels_the_run_wrote(env: TestClient, proj: str, tmp_path: Path) -> None:
    """TSK-09 / ADR-0015 (AUD-A5-12): the set's `label_mapping` follows the values the run
    wrote (`progress.jsonl` output `labels`), not the manifest's static names; the new label
    gets a palette colour not already in use, and radiomics on the set extracts that label."""
    pytest.importorskip("radiomics")
    ctx_of(env).jobs.workers = 1
    with_derived(env, proj, tmp_path)
    before = {e["color"].upper() for e in env.get(f"{API}/projects/{proj}").json()["label_map"]}
    run = finish(
        env,
        proj,
        env.post(f"{API}/projects/{proj}/task-runs", json=run_body(label=2, seg_id="thr2")).json(),
    )
    assert run["status"] == "completed", run
    s = {x["seg_id"]: x for x in env.get(f"{API}/projects/{proj}/segmentations").json()}["thr2"]
    label_map = env.get(f"{API}/projects/{proj}").json()["label_map"]
    fg = next(e for e in label_map if e["name"] == "foreground")
    assert s["label_mapping"] == {"2": fg["value"]}
    assert fg["color"].upper() not in before
    body = {
        "task_id": "radiomics.pyradiomics",
        "selection": {"item_ids": ITEMS[:1], "labels": [fg["value"]], "seg_id": "thr2"},
        "settings": {"features": {"firstorder": ["Mean"]}, "settings": {"binWidth": 25}},
    }
    r = env.post(f"{API}/projects/{proj}/task-runs", json=body, headers={"X-Reviewer": "T"})
    assert r.status_code == 202, r.text
    wait(env, r.json()["job_id"])
    rad = env.get(f"{API}/projects/{proj}/task-runs/{r.json()['run_id']}").json()["radiomics"]
    assert rad["status"] == "completed" and rad["counts"]["ok"] == 1, rad


def test_curation_decisions_per_segmentation_set(
    env: TestClient, proj: str, tmp_path: Path
) -> None:
    """CUR-08: mask targets carry `seg_id`; the state key is (item, target, seg_id)."""
    with_derived(env, proj, tmp_path)
    finish(
        env, proj, env.post(f"{API}/projects/{proj}/task-runs", json=run_body(seg_id="thr")).json()
    )
    who = {"X-Reviewer": "T"}
    base = {"item_id": ITEMS[0], "target": "seg"}
    r1 = env.post(
        f"{API}/projects/{proj}/curation/events", json={**base, "status": "accepted"}, headers=who
    )
    r2 = env.post(
        f"{API}/projects/{proj}/curation/events",
        json={**base, "status": "needs_major_correction", "seg_id": "thr"},
        headers=who,
    )
    assert r1.status_code == 201 and r1.json()["seg_id"] == "imported", r1.text
    assert r2.status_code == 201 and r2.json()["seg_id"] == "thr"
    state = env.get(f"{API}/projects/{proj}/curation/state").json()
    targets = next(i for i in state["items"] if i["item_id"] == ITEMS[0])["targets"]
    assert {(t["target"], t["seg_id"], t["status"]) for t in targets} == {
        ("seg", "imported", "accepted"),
        ("seg", "thr", "needs_major_correction"),
    }
    queue = env.get(f"{API}/projects/{proj}/curation/queue").json()
    row = next(q for q in queue if q["item_id"] == ITEMS[0])
    # AUD-A2-16 (CUR-09): the row names the set, and the mask path is that set's file
    assert row["seg_id"] == "thr" and "/segment.threshold/runs/" in row["mask_path_abs"]
    csv_text = env.get(f"{API}/projects/{proj}/curation/queue", params={"format": "csv"}).text
    assert ",seg,thr,needs_major_correction," in csv_text
    bad = {**base, "status": "accepted", "seg_id": "nope"}
    assert_problem(
        env.post(f"{API}/projects/{proj}/curation/events", json=bad, headers=who), "validation"
    )
    side = {"item_id": ITEMS[0], "target": "side", "status": "accepted", "seg_id": "thr"}
    assert_problem(
        env.post(f"{API}/projects/{proj}/curation/events", json=side, headers=who), "validation"
    )


def test_mask_task_reads_filtered_cache_and_refuses_a_removed_required_label(
    env: TestClient, proj: str, tmp_path: Path, data_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """SRC-20/TSK-03: consumers receive retained labels, never an edited source mask."""
    import nibabel as nib
    import numpy as np

    from app.tasks import dicom_execution
    from app.tasks.models import SegRequirement

    received = []
    original_entry = dicom_execution.run_entry

    def capture_inputs(entry, job_dir):
        received.append(json.loads((Path(job_dir) / "job.json").read_text()))
        return original_entry(entry, job_dir)

    monkeypatch.setattr(dicom_execution, "run_entry", capture_inputs)
    with_derived(env, proj, tmp_path)
    before = tree_hashes(data_root)
    ctx = ctx_of(env)
    manifest = ctx.registry.get("segment.threshold").manifest
    manifest.requires.seg = SegRequirement()
    removed = env.delete(f"{API}/projects/{proj}/segmentations/imported/labels/1")
    assert removed.status_code == 204
    body = run_body()
    body["selection"] = {"item_ids": [ITEMS[0]], "seg_id": "imported"}
    started = env.post(f"{API}/projects/{proj}/task-runs", json=body)
    assert started.status_code == 202, started.text
    run = finish(env, proj, started.json())
    assert run["status"] == "completed", run
    assert len(received) == 1
    spec = received[0]
    mask = spec["items"][0]["masks"]["imported"]
    assert "cache" in Path(mask["path"]).parts and mask["format"] == "nifti"
    values = nib.load(mask["path"]).get_fdata()
    assert not np.any(values == 1) and np.any(values == 2)
    manifest.requires.seg = SegRequirement(labels=[ctx.workspace.get(proj).label_map[0].name])
    preflight = env.post(
        f"{API}/projects/{proj}/tasks/segment.threshold/preflight",
        json={"selection": body["selection"], "settings": {}},
    )
    assert preflight.status_code == 200, preflight.text
    assert preflight.json()["n_ready"] == 0
    assert tree_hashes(data_root) == before


@pytest.mark.parametrize("outcome", ["cancel", "fail"])
def test_mask_preparation_is_background_work_with_terminal_cleanup(
    env: TestClient,
    proj: str,
    tmp_path: Path,
    data_root: Path,
    monkeypatch: pytest.MonkeyPatch,
    outcome: str,
) -> None:
    """SRC-20/TSK-11: cache preparation cannot launch a cancelled task or strand a failed run."""
    import threading

    from app.imaging import maskset
    from app.tasks import dicom_execution
    from app.tasks.models import SegRequirement

    with_derived(env, proj, tmp_path)
    ctx = ctx_of(env)
    ctx.registry.get("segment.threshold").manifest.requires.seg = SegRequirement()
    before = tree_hashes(data_root)
    entered, release = threading.Event(), threading.Event()
    original = maskset.filter_labels
    launches = []
    original_entry = dicom_execution.run_entry

    def held_filter(*args):
        entered.set()
        assert release.wait(10), "test did not release its worker"
        return "synthetic filtering failure" if outcome == "fail" else original(*args)

    def capture_entry(*args):
        launches.append(args)
        return original_entry(*args)

    monkeypatch.setattr(maskset, "filter_labels", held_filter)
    monkeypatch.setattr(dicom_execution, "run_entry", capture_entry)
    assert env.delete(f"{API}/projects/{proj}/segmentations/imported/labels/1").status_code == 204
    body = run_body()
    body["selection"] = {"item_ids": [ITEMS[0]], "seg_id": "imported"}
    try:
        started = env.post(f"{API}/projects/{proj}/task-runs", json=body)
        assert started.status_code == 202, started.text
        assert entered.wait(5)
        assert not launches
        if outcome == "cancel":
            from concurrent.futures import ThreadPoolExecutor

            with ThreadPoolExecutor(max_workers=1) as pool:
                cancelling = pool.submit(
                    env.post, f"{API}/projects/{proj}/task-runs/{started.json()['run_id']}/cancel"
                )
                try:
                    deadline = time.monotonic() + 5
                    while ctx.jobs.get(started.json()["job_id"]).status != "cancelled":
                        assert time.monotonic() < deadline
                        time.sleep(0.01)
                    # answered before the held worker returns; the run stays exclusive meanwhile
                    assert cancelling.result(timeout=5).json()["status"] == "cancelling"
                    assert (
                        env.post(f"{API}/projects/{proj}/task-runs", json=body).status_code == 409
                    )
                finally:
                    release.set()
                cancelled = cancelling.result(timeout=5)
                assert cancelled.status_code == 200, cancelled.text
        release.set()
        run = finish(env, proj, started.json())
        assert run["status"] == ("cancelled" if outcome == "cancel" else "failed"), run
        assert not launches
        assert run["inputs"][0]["removed_labels"] == [1]
        if outcome == "cancel":
            assert (
                env.post(
                    f"{API}/projects/{proj}/segmentations/imported/labels/1/restore"
                ).status_code
                == 204
            )
            resumed = env.post(f"{API}/projects/{proj}/task-runs/{run['run_id']}/resume")
            assert resumed.status_code == 409 and "label selection changed" in resumed.text
        assert tree_hashes(data_root) == before
    finally:
        release.set()


def test_project_run_records_reviewer_and_origin_and_logs_its_failures(
    env: TestClient, proj: str, tmp_path: Path
) -> None:
    """CTF-15/16: an API-45 run is stamped `gui` with its reviewer; API-71 lists its failures."""
    with_derived(env, proj, tmp_path)
    idx = ctx_of(env).index.load(proj)
    img = ctx_of(env).workspace.resolver(proj).resolve(idx.by_id[ITEMS[1]].image.ref)  # type: ignore[union-attr]
    os.chmod(img, 0)  # unreadable for the task only
    try:
        started = env.post(
            f"{API}/projects/{proj}/task-runs", json=run_body(), headers={"X-Reviewer": " Dr. A "}
        ).json()
        run = finish(env, proj, started)
    finally:
        os.chmod(img, 0o644)
    assert run["reviewer"] == "Dr. A" and run["origin"]["client"] == "gui"
    listed = env.get(f"{API}/projects/{proj}/task-runs").json()
    assert next(r for r in listed if r["run_id"] == run["run_id"])["origin"]["client"] == "gui"
    page = env.get(f"{API}/logs/project-run/{run['run_id']}", params={"project": proj}).json()
    assert page["done"] is True
    failures = [line["text"] for line in page["lines"] if " failed: " in line["text"]]
    assert [f.split(" failed: ")[0] for f in failures] == [ITEMS[1]]
    assert all(str(tmp_path) not in line["text"] for line in page["lines"])  # redacted (NFR-17)


def finished_live(env: TestClient, proj: str, tmp_path: Path) -> tuple[Any, Live]:
    """A completed threshold run reopened as `running`, with the Live of its attempt."""
    with_derived(env, proj, tmp_path)
    started = env.post(f"{API}/projects/{proj}/task-runs", json=run_body()).json()
    run = finish(env, proj, started)
    service = ctx_of(env).source_operations.tasks
    run_dir = service.runs.run_dir(proj, run["run_id"])
    manifest = service.get("segment.threshold").manifest

    def reopen(record: Any) -> None:
        record.status = "running"

    env.portal.call(service.runs.update, proj, run_dir, reopen)
    live = Live(
        proj,
        run["run_id"],
        run_dir,
        service.job_dir(manifest, started["job_id"]),
        manifest,
        registered=True,
        output_dir=run["output_dir"],
        target_seg=f"threshold-{run['run_id'][:8].lower()}",
    )
    return service, live


def test_task_relay_validates_mask_outputs_without_rereading_the_run_record(
    env: TestClient, proj: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, live = finished_live(env, proj, tmp_path)
    reads: list[str] = []
    read = RunStore.read
    monkeypatch.setattr(
        RunStore, "read", lambda self, run_dir: reads.append(run_dir.name) or read(self, run_dir)
    )
    out_dir = Path(str(live.output_dir))
    lines = [
        {
            "t": "item",
            "item_id": item,
            "status": "ok",
            "outputs": [{"kind": "mask", "path": str(out_dir / f"{item}.nii.gz")}],
            "_offset": n,
        }
        for n, item in enumerate(ITEMS)
    ]
    env.portal.call(service._on_lines, live, lines)
    assert reads == [live.rid, live.rid]  # the relay's check and its locked write
    outputs = read(service.runs, live.run_dir).outputs
    assert len(live.outputs) == 3 and [o.kind for o in outputs].count("mask") == 3  # no repeats


def test_gpu_ledger_is_read_once_per_attempt(
    env: TestClient, proj: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    service, live = finished_live(env, proj, tmp_path)
    rec = service.runs.read(live.run_dir)
    live.outputs = [o for o in rec.outputs if o.kind == "mask"]  # ledgered when the run finished
    reads: list[Path] = []
    iter_jsonl = registration.iter_jsonl
    monkeypatch.setattr(
        registration, "iter_jsonl", lambda path: reads.append(path) or iter_jsonl(path)
    )
    service._record_gpu_ledger(live, rec)
    live.outputs.append(TaskRunOutput(kind="mask", item_id=ITEMS[0], ref="DERIVED:x", sha256="1"))
    service._record_gpu_ledger(live, rec)
    service._record_gpu_ledger(live, rec)
    assert len(reads) == 1
    ledger = ctx_of(env).workspace.project_dir(proj) / "derived" / "runs.jsonl"
    rows = [json.loads(line) for line in ledger.read_text().splitlines()]
    assert [row["outputs"] for row in rows[1:]] == [[{"ref": "DERIVED:x", "sha256": "1"}]]


def test_run_list_reads_each_settled_record_once(
    env: TestClient, proj: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with_derived(env, proj, tmp_path)
    started = env.post(f"{API}/projects/{proj}/task-runs", json=run_body()).json()
    finish(env, proj, started)
    reads: list[str] = []
    read = RunStore.read
    monkeypatch.setattr(
        RunStore, "read", lambda self, run_dir: reads.append(run_dir.name) or read(self, run_dir)
    )
    listed = env.get(f"{API}/projects/{proj}/task-runs").json()
    assert [r["run_id"] for r in listed] == [started["run_id"]]
    assert reads == [started["run_id"]]


def test_conversion_waiting_for_resources_writes_its_record_once_per_batch(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    batch_writes: ContextVar[list[str] | None] = ContextVar("batch_writes", default=None)
    write = RunStore.write

    def counted_write(self: Any, run_dir: Path, rec: Any) -> None:
        writes = batch_writes.get()
        if writes is not None:
            writes.append(run_dir.name)
        write(self, run_dir, rec)

    monkeypatch.setattr(RunStore, "write", counted_write)
    with prepared_operation(tmp_path, True) as prepared:
        client, settings, _, _, record, request = prepared
        settings.dicom_memory_mb = 512
        operation = record["operation_id"]
        assert client.post(f"{OPERATIONS}/{operation}/convert", json=request).status_code == 202
        native = native_run(client, operation)
        assert wait_operation(client, operation)["status"] == "waiting_for_resources"
        service = ctx_of(client).source_operations.tasks
        run_dir = service.runs.run_dir(record["project_id"], native["run_id"])
        live = Live(
            record["project_id"],
            native["run_id"],
            run_dir,
            run_dir / "attempts" / native["job_id"],
            service.get("dicom.convert").manifest,
        )
        wait_row = {"reason": "dicom_allocation", "remedy": "wait:host_allocation"}
        row = {"t": "stage", "stage": "waiting_for_resources", "resource_wait": wait_row}

        async def relay() -> list[str]:
            writes: list[str] = []
            batch_writes.set(writes)
            await service._on_lines(live, [row, row])
            return writes

        assert client.portal.call(relay).count(native["run_id"]) == 1
        assert (service.runs.read(run_dir).execution or {})["resource_wait"] == wait_row
        assert control(client, operation, "cancel").status_code == 200
        wait(client, native["job_id"])


@pytest.fixture
def copied_plugin(env: TestClient, tmp_path: Path) -> Path:
    """The threshold task registered from a private copy of its folder, so its code can change."""
    import shutil

    folder = tmp_path / "threshold-copy"
    shutil.copytree(THRESHOLD.parent, folder, ignore=shutil.ignore_patterns("__pycache__"))
    reg = ctx_of(env).registry
    m = builtin_threshold()
    reg.tasks.pop("segment.threshold")
    reg.add(m, manifest_hash(m.model_dump_json().encode()), "builtin", folder / "task.json")
    return folder


def interrupted_run(env: TestClient, pid: str) -> tuple[str, Path]:
    run = finish(env, pid, env.post(f"{API}/projects/{pid}/task-runs", json=run_body()).json())
    run_dir = ctx_of(env).workspace.project_dir(pid) / "tasks" / "runs" / run["run_id"]
    record = json.loads((run_dir / "run.json").read_text())
    (run_dir / "run.json").write_text(json.dumps({**record, "status": "interrupted"}))
    return str(run["run_id"]), run_dir


def test_a_run_records_its_provenance(
    env: TestClient, proj: str, tmp_path: Path, copied_plugin: Path
) -> None:
    """AP-06: task code, release and inputs of each attempt, beside run.json."""
    with_derived(env, proj, tmp_path)
    _, run_dir = interrupted_run(env, proj)
    doc = json.loads((run_dir / "provenance.json").read_text())
    assert doc["format"] == "rw-provenance/1"
    [entry] = doc["attempt_log"]
    assert entry["attempt"] == 1 and entry["task"]["id"] == "segment.threshold"
    assert entry["code_sha256"].startswith("sha256:")
    assert (
        entry["manifest_hash"]
        == json.loads((run_dir / "run.json").read_text())["task"]["manifest_hash"]
    )
    assert entry["environment"]["app_version"]
    assert entry["inputs"]["n"] == 3 and entry["inputs"]["sha256"].startswith("sha256:")
    assert "exception" not in entry


def test_resume_after_a_task_code_change_is_refused_unless_accepted(
    env: TestClient, proj: str, tmp_path: Path, copied_plugin: Path
) -> None:
    """ADR-0068 §7: refused by default; an accepted exception is recorded with the run."""
    with_derived(env, proj, tmp_path)
    rid, run_dir = interrupted_run(env, proj)
    with (copied_plugin / "run.py").open("a") as code:
        code.write("\n# a behavioural change\n")
    refused = env.post(f"{API}/projects/{proj}/task-runs/{rid}/resume")
    assert_problem(refused, "job-conflict")
    assert "the task code changed" in refused.json()["detail"]
    assert len(json.loads((run_dir / "provenance.json").read_text())["attempt_log"]) == 1

    accepted = env.post(
        f"{API}/projects/{proj}/task-runs/{rid}/resume", json={"accept_changes": True}
    )
    assert accepted.status_code == 202, accepted.text
    wait(env, accepted.json()["job_id"])
    first, second = json.loads((run_dir / "provenance.json").read_text())["attempt_log"]
    assert second["attempt"] == 2 and second["code_sha256"] != first["code_sha256"]
    assert second["exception"] == {"accepted_changes": ["the task code changed"]}


def test_resume_with_unchanged_code_needs_no_exception(
    env: TestClient, proj: str, tmp_path: Path, copied_plugin: Path
) -> None:
    with_derived(env, proj, tmp_path)
    rid, run_dir = interrupted_run(env, proj)
    resumed = env.post(f"{API}/projects/{proj}/task-runs/{rid}/resume")
    assert resumed.status_code == 202, resumed.text
    wait(env, resumed.json()["job_id"])
    log = json.loads((run_dir / "provenance.json").read_text())["attempt_log"]
    assert [e["attempt"] for e in log] == [1, 2] and "exception" not in log[1]
