"""Consistency pairing (DB-12): rows that a pair key cannot use are counted, not lost silently,
and the side key tells lesions of one scan apart."""

from __future__ import annotations

from typing import Any

import numpy as np

from app.analytics.data import Frame, TableData, VarTable
from app.analytics.models import ConsistencyRequest, PairSpec
from app.analytics.views import consistency

# case, scan, side, phase, instance, value
ROWS = [
    ("c1", "01", "-", "NP", "1", 10.0),
    ("c1", "02", "-", "CMP", "1", 12.0),
    ("c1", "10", "-", "NP", "1", 99.0),  # a later scan of the same phase: left out, counted
    ("c2", "01", "-", "NP", "1", 20.0),
    ("c2", "02", "-", "CMP", "1", 23.0),
    ("c3", "01", "L", "NP", "1", 5.0),
    ("c3", "01", "L", "NP", "2", 6.0),
    ("c3", "01", "R", "NP", "1", 7.0),
    ("c3", "01", "R", "NP", "2", 9.0),
]


def _frame() -> Frame:
    def col(k: int) -> Any:
        return np.asarray([r[k] for r in ROWS], dtype=object)

    n = len(ROWS)
    rd = TableData(
        table_id="t",
        features=["f"],
        group=["firstorder"],
        item_id=np.asarray([f"{r[0]}.{r[1]}.complete.-" for r in ROWS], dtype=object),
        case_id=col(0),
        scan_idx=col(1),
        scope=np.asarray(["complete"] * n, dtype=object),
        side=col(2),
        phase=col(3),
        label=np.ones(n, dtype=np.int64),
        instance=col(4),
        x=np.asarray([[r[5]] for r in ROWS], dtype=np.float64),
        present=np.ones((n, 1), dtype=bool),
        phase_at_run=col(3),
    )
    status = np.asarray(["not_reviewed"] * n, dtype=object)
    return Frame(rd, status, VarTable(None, {}, {}), ["NP", "CMP"], n)  # type: ignore[arg-type]


def test_a_repeated_phase_scan_is_reported_as_dropped() -> None:
    body = consistency(_frame(), ConsistencyRequest(feature="f", pair=PairSpec(kind="phase")))
    assert (body.a, body.b, body.n_pairs, body.n_dropped) == ("NP", "CMP", 2, 1)
    # the earlier scan (01, not 10) is the one paired: scans sort by number
    assert sorted(p.diff for p in body.points) == [2.0, 3.0]


def test_side_pairs_keep_every_lesion_of_a_scan() -> None:
    body = consistency(_frame(), ConsistencyRequest(feature="f", pair=PairSpec(kind="side")))
    assert (body.n_pairs, body.n_dropped) == (2, 0)
    assert sorted(p.diff for p in body.points) == [2.0, 3.0]
