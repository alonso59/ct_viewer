"""Scientific integrity evidence for Wave 1 (AP-05..AP-08; ADR-0068).

Wave 0 recorded each defect as a strict xfail; Wave 1 fixed them and the markers were removed,
so these now guard the corrected behaviour.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import shutil
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.jobs.provenance import code_digest
from app.tasks.registry import parse_manifest
from tests.test_api_ingest import ctx_of, do_import, wait
from tests.test_format_v2 import ITEM, dclient, derived_dir, new_project  # noqa: F401

API = "/api/v1"
HDR = {"X-Reviewer": "Dr. AP", "X-Session-Id": "tab-1"}
REPO = Path(__file__).resolve().parents[2]


def import_set(client: TestClient, pid: str, root: Path, seg_id: str) -> dict[str, Any]:
    started = client.post(
        f"{API}/projects/{pid}/segmentations/imports",
        json={"seg_id": seg_id, "root": str(root), "template": "seg/{scan_idx}_{case_id}.nii.gz"},
    )
    assert started.status_code == 202, started.text
    assert wait(client, started.json()["job_id"]).status == "succeeded"
    return dict(started.json())


def changed_copy(data_root: Path, name: str) -> Path:
    """A second mask folder under the data root whose ITEM mask is re-compressed: same voxels and
    geometry, different file bytes and fingerprint, as when a set is re-exported."""
    root = data_root / name
    shutil.copytree(data_root / "seg", root / "seg")
    target = root / "seg" / "01_case_00001.nii.gz"
    raw = gzip.decompress(target.read_bytes())
    target.write_bytes(gzip.compress(raw, compresslevel=1, mtime=12345))
    return root


def mask_fp(client: TestClient, pid: str, seg_id: str) -> str:
    item = client.get(f"{API}/projects/{pid}/items/{ITEM}").json()
    return str(item["masks"][seg_id]["fp"])


def decide(client: TestClient, pid: str, seg_id: str, **context: Any) -> dict[str, Any]:
    body = {"item_id": ITEM, "target": "seg", "seg_id": seg_id, "status": "accepted"}
    if context:
        body["context"] = context
    response = client.post(f"{API}/projects/{pid}/curation/events", json=body, headers=HDR)
    assert response.status_code == 201, response.text
    return dict(response.json())


@pytest.fixture
def two_sets(dclient: TestClient, data_root: Path) -> tuple[TestClient, str]:  # noqa: F811
    pid = new_project(dclient)
    do_import(dclient, pid, data_root)
    import_set(dclient, pid, changed_copy(data_root, "reviewed-masks"), "reviewed")
    assert mask_fp(dclient, pid, "reviewed") != mask_fp(dclient, pid, "imported")
    return dclient, pid


def test_decision_records_the_decided_set_id(two_sets: tuple[TestClient, str]) -> None:
    client, pid = two_sets
    assert decide(client, pid, "reviewed")["seg_id"] == "reviewed"


def test_decision_fingerprints_the_content_of_the_decided_set(
    two_sets: tuple[TestClient, str],
) -> None:
    client, pid = two_sets
    event = decide(client, pid, "reviewed")
    assert event["context"]["mask_fp"] == mask_fp(client, pid, "reviewed")
    ref = client.get(f"{API}/projects/{pid}/items/{ITEM}").json()["masks"]["reviewed"]["ref"]
    path = ctx_of(client).workspace.resolver(pid).resolve(ref)
    expected = hashlib.sha256(path.read_bytes()).hexdigest()
    assert event["context"]["bind"]["mask_sha256"] == expected


def test_server_audit_stamps_cannot_be_replaced_by_the_client(
    two_sets: tuple[TestClient, str],
) -> None:
    client, pid = two_sets
    forged = {k: "forged" for k in ("mask_fp", "image_fp", "import_id", "phase", "actor")}
    event = decide(client, pid, "imported", bind={"mask_sha256": "forged"}, **forged)
    assert "forged" not in {event["context"][k] for k in forged}
    assert event["context"]["bind"]["mask_sha256"] != "forged"
    assert event["context"]["actor"] == "system"  # no browser fetch metadata, no declaration


def test_reimport_under_a_removed_seg_id_is_distinguishable_from_the_judged_content(
    dclient: TestClient,  # noqa: F811
    data_root: Path,
) -> None:
    pid = new_project(dclient)
    do_import(dclient, pid, data_root)
    first = import_set(dclient, pid, data_root, "reviewed")
    judged = decide(dclient, pid, "reviewed")
    assert dclient.delete(f"{API}/projects/{pid}/segmentations/reviewed").status_code == 204
    second = import_set(dclient, pid, changed_copy(data_root, "reissued"), "reviewed")
    assert second["import_id"] != first["import_id"]
    current = {s["seg_id"]: s for s in dclient.get(f"{API}/projects/{pid}/segmentations").json()}
    bound = judged["context"]["bind"]
    assert bound["seg_artifact_id"] is not None
    assert bound["seg_artifact_id"] != current["reviewed"]["artifact_id"]
    assert bound["mask_sha256"] is not None


@pytest.mark.parametrize(
    ("headers", "actor"),
    [
        ({"Sec-Fetch-Site": "same-origin"}, "human"),
        ({"Sec-Fetch-Site": "same-origin", "X-Client": "agent"}, "agent"),
        ({"X-Client": "agent"}, "agent"),
        ({"X-Client": "script"}, "system"),
        ({}, "system"),
    ],
)
def test_the_server_records_the_actor_kind(
    two_sets: tuple[TestClient, str], headers: dict[str, str], actor: str
) -> None:
    """AP-08: only a browser request that declares no automation is recorded as human."""
    client, pid = two_sets
    body = {"item_id": ITEM, "target": "seg", "seg_id": "reviewed", "status": "accepted"}
    response = client.post(
        f"{API}/projects/{pid}/curation/events", json=body, headers={**HDR, **headers}
    )
    assert response.status_code == 201, response.text
    assert response.json()["context"]["actor"] == actor


def test_a_case_decision_carries_the_actor_but_no_content_binding(
    two_sets: tuple[TestClient, str],
) -> None:
    client, pid = two_sets
    case_id = client.get(f"{API}/projects/{pid}/items/{ITEM}").json()["case_id"]
    body = {"case_id": case_id, "target": "case", "status": "accepted"}
    response = client.post(f"{API}/projects/{pid}/curation/events", json=body, headers=HDR)
    assert response.status_code == 201, response.text
    assert response.json()["context"] == {"actor": "system"}


def test_task_identity_changes_when_task_code_changes(tmp_path: Path) -> None:
    """S19, AP-06: the manifest hash covers task.json only (pinned goldens); the provenance
    record carries a digest of the task's code beside it."""
    plugin = tmp_path / "threshold"
    shutil.copytree(REPO / "plugins" / "threshold", plugin)
    _, manifest_before = parse_manifest(plugin / "task.json")
    before = code_digest(plugin)
    with (plugin / "run.py").open("a") as code:
        code.write("\n# a behavioural change would go here\n")
    _, manifest_after = parse_manifest(plugin / "task.json")
    assert manifest_after == manifest_before
    assert code_digest(plugin) != before


def binding_report(client: TestClient, pid: str) -> dict[str, Any]:
    response = client.get(f"{API}/projects/{pid}/curation/binding")
    assert response.status_code == 200, response.text
    return dict(response.json())


def test_a_decision_on_a_reimported_set_reads_as_earlier_content(
    dclient: TestClient,  # noqa: F811
    data_root: Path,
) -> None:
    """ADR-0068 §4 read rule: annotate, never rewrite; the decision still counts in the state."""
    pid = new_project(dclient)
    do_import(dclient, pid, data_root)
    import_set(dclient, pid, data_root, "reviewed")
    judged = decide(dclient, pid, "reviewed")
    report = binding_report(dclient, pid)
    assert report["counts"] == {"current": 1, "earlier-content": 0, "legacy-unverified": 0}
    assert report["by_actor"] == {"system": 1}

    assert dclient.delete(f"{API}/projects/{pid}/segmentations/reviewed").status_code == 204
    import_set(dclient, pid, changed_copy(data_root, "reissued"), "reviewed")
    state_before = dclient.get(f"{API}/projects/{pid}/curation/state").json()["items"]
    report = binding_report(dclient, pid)
    assert report["counts"] == {"current": 0, "earlier-content": 1, "legacy-unverified": 0}
    assert [r["event_id"] for r in report["earlier_content"]] == [judged["event_id"]]
    assert dclient.get(f"{API}/projects/{pid}/curation/state").json()["items"] == state_before


def test_a_decision_on_a_scan_without_a_mask_stays_current(
    dclient: TestClient,  # noqa: F811
    data_root: Path,
) -> None:
    """Nothing changed since the decision, so it must not read as earlier content."""
    pid = new_project(dclient)
    do_import(dclient, pid, data_root)
    body = {"item_id": "case_00013.01.complete.-", "target": "seg", "status": "accepted"}
    response = dclient.post(f"{API}/projects/{pid}/curation/events", json=body, headers=HDR)
    assert response.status_code == 201, response.text
    report = binding_report(dclient, pid)
    assert report["counts"] == {"current": 1, "earlier-content": 0, "legacy-unverified": 0}


def test_an_unbound_historical_decision_reads_as_legacy_unverified(
    two_sets: tuple[TestClient, str],
) -> None:
    """History is never given a binding it did not record."""
    client, pid = two_sets
    event = decide(client, pid, "imported")
    legacy = {**event, "event_id": "01M8LEGACY0000000000000000", "seg_id": "reviewed"}
    legacy["context"] = {k: v for k, v in event["context"].items() if k not in {"bind", "actor"}}
    events = ctx_of(client).workspace.project_dir(pid) / "curation" / "events.jsonl"
    with events.open("a") as fh:
        fh.write(json.dumps(legacy) + "\n")
    report = binding_report(client, pid)
    assert report["counts"] == {"current": 1, "earlier-content": 0, "legacy-unverified": 1}
    assert report["by_actor"] == {"system": 1, "unrecorded": 1}


def test_an_imported_dataset_run_keeps_the_conversion_identity(tmp_path: Path) -> None:
    """S20: the run record had an empty settings hash and no link to the conversion run."""
    from app.tasks.workspace_runs import write_imported_run

    meta = {
        "name": "d",
        "task": {"id": "dicom.convert", "version": "3"},
        "run_id": "01CONVERSION00000000000000",
        "settings_hash": "sha256:abc",
        "settings": {"a": 1},
    }
    write_imported_run(tmp_path / "run", meta, [])
    record = json.loads((tmp_path / "run" / "run.json").read_text())
    assert record["settings_hash"] == "sha256:abc"
    assert record["provenance"]["conversion_run_id"] == "01CONVERSION00000000000000"
    assert record["task"]["manifest_hash"] == ""  # never recorded by the converter, never invented
