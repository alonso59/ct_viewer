"""Identity characterization (TST-28): the full item and case id sets of the synthetic dataset are
frozen, and a reindex reissues exactly the same ids. A failure means persisted identity changed;
decide whether that was intended before regenerating the golden with `RW_WRITE_GOLDEN=1`."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from tests.test_api_ingest import ctx_of, do_import, ingest_service, wait

GOLDEN = Path(__file__).parent / "data" / "identity_dataset900.json"


def _ids(client: TestClient, pid: str) -> dict[str, Any]:
    idx = ctx_of(client).index.load(pid)
    return {
        "items": sorted(i.item_id for i in idx.items),
        "cases": sorted(c.case_id for c in idx.cases),
    }


def test_ids_are_frozen_and_survive_a_reindex(client: TestClient, data_root: Path) -> None:
    ctx = ctx_of(client)
    pid = str(client.portal.call(ctx.workspace.create, "ids", "", "CT", ["ccrcc"]).project_id)  # type: ignore[union-attr]
    do_import(client, pid, data_root)
    first = _ids(client, pid)
    if os.environ.get("RW_WRITE_GOLDEN") == "1":
        GOLDEN.write_text(json.dumps(first, indent=1) + "\n")
    assert first == json.loads(GOLDEN.read_text())
    job = client.portal.call(ingest_service(ctx).reindex, pid)  # type: ignore[union-attr]
    assert job is not None and wait(client, job).status == "succeeded"
    assert _ids(client, pid) == first
