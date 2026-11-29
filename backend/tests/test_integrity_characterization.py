"""Scientific integrity evidence for Wave 1 (AP-05..AP-08; ADR-0068).

Each `xfail(strict=True)` states the corrected behaviour and fails today because of a known
defect; it turns into an unexpected pass, and so a failing gate, the moment the defect is fixed,
so the marker must then be removed. The plain tests characterize current behaviour that Wave 1
must keep. None of them asserts the defective value as correct.
"""

from __future__ import annotations

import gzip
import shutil
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.tasks.registry import parse_manifest
from tests.test_api_ingest import do_import, wait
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


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="Known defect (RB6): the audit stamp names the item's imported mask, not the set "
    "the reviewer judged",
)
def test_decision_fingerprints_the_content_of_the_decided_set(
    two_sets: tuple[TestClient, str],
) -> None:
    client, pid = two_sets
    event = decide(client, pid, "reviewed")
    assert event["context"]["mask_fp"] == mask_fp(client, pid, "reviewed")


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="Known defect (RB6, S8): client-supplied context replaces the server's audit stamp",
)
def test_server_audit_stamps_cannot_be_replaced_by_the_client(
    two_sets: tuple[TestClient, str],
) -> None:
    client, pid = two_sets
    event = decide(client, pid, "imported", mask_fp="forged", image_fp="forged")
    assert "forged" not in (event["context"]["mask_fp"], event["context"]["image_fp"])


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="Known defect (RB6): a set re-imported under a removed seg_id keeps the logical id, so "
    "earlier decisions on that id silently apply to different content",
)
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
    # Corrected behaviour: the earlier decision is bound to content that can be told apart from
    # the current set; today the event carries only the reused logical id.
    current = {s["seg_id"]: s for s in dclient.get(f"{API}/projects/{pid}/segmentations").json()}
    bound = judged["context"].get("seg_artifact_id") or judged["context"].get("mask_sha256")
    assert bound is not None and bound != current["reviewed"]["artifact_id"]


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="Known defect (S19, AP-06): the run identity hashes task.json bytes only, so a change "
    "to the task's code is invisible to resume and provenance",
)
def test_task_identity_changes_when_task_code_changes(tmp_path: Path) -> None:
    plugin = tmp_path / "threshold"
    shutil.copytree(REPO / "plugins" / "threshold", plugin)
    _, before = parse_manifest(plugin / "task.json")
    with (plugin / "run.py").open("a") as code:
        code.write("\n# a behavioural change would go here\n")
    _, after = parse_manifest(plugin / "task.json")
    assert after != before
