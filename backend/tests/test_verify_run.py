"""TSK-22: the read-only verifier checks a run's journal, says repeat or replication, recomputes a
sample, and writes nothing."""

from __future__ import annotations

import json
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from fastapi.testclient import TestClient

from tests import test_radiomics_api
from tests.test_api_ingest import ctx_of
from tests.test_radiomics_api import run_dir, sel, start
from tools import verify_run
from tools.make_fixtures import tree_hashes

proj = test_radiomics_api.proj  # its project fixture, reused


def test_a_run_verifies_then_tampering_is_found_and_nothing_is_written(
    client: TestClient, proj: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    run = start(client, proj, {"selection": sel()})
    rid, ctx, portal = run["run_id"], ctx_of(client), client.portal
    assert portal is not None
    d = run_dir(client, proj, rid)

    def verify(sample: int = 2) -> dict:
        before = tree_hashes(d)
        report = portal.call(verify_run.verify, ctx, proj, rid, sample)
        assert tree_hashes(d) == before  # read-only
        return report

    report = verify()
    assert report["ok"] and report["journal"] == []
    assert report["reproduction"] == {"verdict": "repeat", "differences": []}
    assert [u["differ"] for u in report["recompute"]["units"]] == [[], []]

    # A stored value that no longer matches its inputs is reported per feature
    table = pq.read_table(d / "features.parquet")
    values = table.column("value").to_pylist()
    values[0] = values[0] + 1.0
    pq.write_table(
        table.set_column(table.schema.get_field_index("value"), "value", pa.array(values)),
        d / "features.parquet",
    )
    found = verify(sample=10)
    assert not found["ok"] and any(u["differ"] for u in found["recompute"]["units"])

    # A rewritten journal entry breaks the chain
    entry = {"seq": 1, "at": "x", "kind": "recycle", "file": "run.json", "prev": None, "hash": "0"}
    (d / "amendments.jsonl").write_text(json.dumps(entry) + "\n")
    assert verify(sample=0)["journal"] == ["entry 1: its hash does not match its content"]

    # Other code than recorded: a replication, not a repeat
    real = verify_run._identity
    monkeypatch.setattr(verify_run, "_identity", lambda: {**real(), "code_sha256": "sha256:other"})
    assert verify(sample=0)["reproduction"] == {
        "verdict": "replication",
        "differences": ["the task code changed"],
    }


def test_journal_chain_of_a_real_amendment_is_intact(tmp_path: Path) -> None:
    from app.ingest.recycle import _amendments

    run = tmp_path / "proj" / "tasks" / "runs" / "01JRUN"
    run.mkdir(parents=True)
    (run / "items.jsonl").write_text("a\n")
    writes = _amendments({run / "items.jsonl": b"b\n"}, "rid1", "recycle")
    (run / "amendments.jsonl").write_bytes(writes[run / "amendments.jsonl"])
    more = _amendments({run / "items.jsonl": b"c\n"}, "rid2", "restore")
    (run / "amendments.jsonl").write_bytes(more[run / "amendments.jsonl"])
    assert verify_run.journal_problems(run / "amendments.jsonl") == []
