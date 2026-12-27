from __future__ import annotations

import math
from collections import Counter
from collections.abc import Iterable, Sequence
from typing import Any

from app.core.ids import ScanOrder, scan_order
from app.ingest.models import CaseSummary, Item, Phase, QcWarning
from app.ingest.normalize import PhaseRules, order_phases


def _fact(item: Item, name: str) -> str | None:
    value = item.extra.get(name)
    return (str(value).strip() or None) if value is not None else None


def _number(item: Item, name: str) -> float:
    """A numeric fact; a missing one, or free text, sorts last."""
    try:
        value = float(_fact(item, name) or "inf")
    except ValueError:
        return math.inf
    return value if math.isfinite(value) else math.inf


def order_scans(items: Iterable[Item]) -> list[str]:
    """One case's scan numbers in reading order, which the Explorer and the viewer keep.

    Exams by day, then their series by number, then a series before its parts; ties and unknown
    values go by the lowest scan number. Scans without an exam come last.
    """
    scans: dict[str, Item] = {}
    for i in items:
        if i.scan_idx not in scans or i.scope == "complete":  # a VOI holds no DICOM facts
            scans[i.scan_idx] = i
    facts: dict[str, tuple[ScanOrder, str | None, str, bool]] = {}
    exams: dict[str, tuple[float, ScanOrder]] = {}
    series: dict[tuple[str, str], tuple[float, ScanOrder]] = {}
    for idx, i in scans.items():
        n, study = scan_order(idx), _fact(i, "study_uid")
        uid, part, _ = (_fact(i, "series_uid") or f"scan:{idx}").partition("#")
        facts[idx] = (n, study, uid, bool(part))
        if study is None:
            continue
        day, low = exams.get(study, (math.inf, n))
        exams[study] = (min(day, _number(i, "days_from_first_scan")), min(low, n))
        number, low = series.get((study, uid), (math.inf, n))
        series[study, uid] = (min(number, _number(i, "series_number")), min(low, n))

    def key(idx: str) -> tuple[Any, ...]:
        n, study, uid, part = facts[idx]
        return (1, n) if study is None else (0, exams[study], series[study, uid], part, n)

    return sorted(scans, key=key)


def first_scans(items: Iterable[Item]) -> dict[str, str]:
    """Case id → its first active full scan with an image, in reading order."""
    by_case: dict[str, list[Item]] = {}
    for i in items:
        by_case.setdefault(i.case_id, []).append(i)
    first: dict[str, str] = {}
    for case_id, its in by_case.items():
        full = {
            i.scan_idx: i.item_id
            for i in its
            if i.scope == "complete" and i.status == "active" and i.image
        }
        if full:
            first[case_id] = next(full[idx] for idx in order_scans(its) if idx in full)
    return first


def build_cases(
    items: Sequence[Item], warnings: Sequence[QcWarning], rules: PhaseRules
) -> list[CaseSummary]:
    n_warn = Counter(w.case_id for w in warnings if w.case_id)
    by_case: dict[str, list[Item]] = {}
    for it in items:
        by_case.setdefault(it.case_id, []).append(it)
    out: list[CaseSummary] = []
    for case_id in sorted(by_case):
        all_items = by_case[case_id]
        live = [i for i in all_items if i.status != "excluded_upstream"]
        phases: set[Phase] = {i.phase.canonical for i in live}
        out.append(
            CaseSummary(
                case_id=case_id,
                patient_id=next((i.patient_id for i in all_items if i.patient_id), None),
                phases=order_phases(phases, rules.vocabulary),
                n_scans=len({i.scan_idx for i in live}),
                n_items=len(live),
                has_seg=any(i.scope == "complete" and bool(i.masks) for i in live),
                has_voi_L=any(i.scope == "voi" and i.side == "L" for i in live),
                has_voi_R=any(i.scope == "voi" and i.side == "R" for i in live),
                n_warnings=n_warn[case_id],
            )
        )
    return out
