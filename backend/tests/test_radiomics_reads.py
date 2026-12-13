"""Radiomics feature reads without the engine: wide pivot order, the effective-phase join, the
Measurements population, and per-item input resolution of a run's units."""

from __future__ import annotations

import asyncio
import math
from typing import Any

import pyarrow as pa

from app.radiomics import service
from app.radiomics.models import RadiomicsSettings
from app.radiomics.worker import FEATURE_SCHEMA


def long(rows: list[tuple[str, int, str, str, float | None]], phase: str = "NP") -> pa.Table:
    """(item_id, label, feature_class, feature, value) rows → a features.parquet table."""
    recs = [
        {"run_id": "r", "item_id": i, "case_id": i[:4], "scan_idx": "01", "scope": "complete",
         "side": "-", "phase": phase, "label": lab, "image_type": "original",
         "feature_class": fc, "feature": f, "value": v, "ibsi_code": None, "ibsi_status": None}
        for i, lab, fc, f, v in rows
    ]  # fmt: skip
    return pa.Table.from_pylist(recs, schema=FEATURE_SCHEMA)


def test_wide_keeps_first_seen_rows_and_columns() -> None:
    t = long([
        ("b", 2, "shape", "Volume", 3.0),
        ("b", 2, "firstorder", "Mean", math.nan),
        ("a", 1, "glcm", "Contrast", None),
        ("a", 1, "shape", "Volume", 1.0),
        ("b", 1, "firstorder", "Mean", 4.0),
    ])  # fmt: skip
    w = service.wide(t)
    ids = ["run_id", "item_id", "case_id", "scan_idx", "scope", "side", "phase", "label"]
    names = ["original_shape_Volume", "original_firstorder_Mean", "original_glcm_Contrast"]
    assert w.column_names == ids + names  # not sorted
    assert [(r["item_id"], r["label"]) for r in w.to_pylist()] == [("b", 2), ("a", 1), ("b", 1)]
    assert w["original_shape_Volume"].to_pylist() == [3.0, 1.0, None]
    mean = w["original_firstorder_Mean"].to_pylist()
    assert math.isnan(mean[0]) and mean[1:] == [None, 4.0]  # NaN stays, a missing cell is null
    assert w["original_glcm_Contrast"].to_pylist() == [None, None, None]
    assert w.schema.field("label").type == pa.int64()
    empty = service.wide(FEATURE_SCHEMA.empty_table())
    assert empty.num_rows == 0 and empty.column_names == ids


def test_join_phase_looks_up_each_item_once() -> None:
    class Counted(dict[str, str]):
        calls = 0

        def get(self, key: Any, default: Any = None) -> Any:
            Counted.calls += 1
            return super().get(key, default)

    t = long([(i, 2, "shape", f"F{k}", 1.0) for i in ("a", "b", "c") for k in range(50)])
    out = service.join_phase(t, Counted(b="CMP"))
    assert Counted.calls == 3
    assert out.column_names[6:8] == ["phase", "phase_at_run"]
    assert set(zip(out["item_id"].to_pylist(), out["phase"].to_pylist(), strict=True)) == {
        ("a", "NP"), ("b", "CMP"), ("c", "NP")
    }  # fmt: skip
    assert set(out["phase_at_run"].to_pylist()) == {"NP"}
    assert service.join_phase(FEATURE_SCHEMA.empty_table(), {}).num_rows == 0


def test_population_is_the_measurements_robust_scale() -> None:
    """Upper median; 1.4826 · MAD, or 1.2533 · mean absolute deviation when MAD is 0; only finite
    values of the label count."""
    t = long([
        *(("i" + str(n), 2, "shape", "Volume", v) for n, v in enumerate([1.0, 2.0, 4.0, 10.0])),
        *(("i" + str(n), 2, "glcm", "Flat", v) for n, v in enumerate([5.0, 5.0, 5.0, 9.0])),
        ("i9", 2, "glcm", "Flat", math.inf), ("i9", 2, "shape", "Volume", None),
        ("i0", 1, "shape", "Volume", 1000.0),
    ])  # fmt: skip
    pop = {p.feature: (p.median, p.scale) for p in service.population(t, 2)}
    # Volume: median 4 (upper), deviations 0 2 3 6 → MAD 3
    # Flat: median 5, deviations 0 0 0 4 → MAD 0, mean 1
    assert pop == {"Volume": (4.0, 3.0 * 1.4826), "Flat": (5.0, 1.0 * 1.2533)}
    assert service.population(t, 7) == []


def test_tasks_resolve_each_items_inputs_once() -> None:
    """The labels of one item share its image and mask: one fingerprint check and one path
    resolution per volume, not per label."""
    calls: list[str] = []
    svc = object.__new__(service.RadiomicsService)

    async def changed(pid: str, unit: dict[str, Any]) -> bool:
        calls.append("changed")
        return False

    async def path(pid: str, vol: dict[str, Any], *args: Any) -> str:
        calls.append(vol["ref"])
        return "/abs/" + vol["ref"]

    svc._changed = changed  # type: ignore[method-assign]
    svc._path = path  # type: ignore[method-assign]
    units = [
        {"key": f"{i}__{lab}", "item": {"item_id": i}, "label": lab, "spacing": [1.0, 1.0, 1.0],
         "image": {"ref": f"{i}.img"}, "mask": {"ref": f"{i}.seg"}, "removed_labels": []}
        for i in ("a", "b") for lab in (1, 2, 3)
    ]  # fmt: skip
    tasks, errors = asyncio.run(
        svc.tasks("p", None, "r", units, RadiomicsSettings(), "pyradiomics", check_fp=True)
    )
    assert errors == [] and len(tasks) == 6
    assert calls == ["changed", "a.img", "a.seg", "changed", "b.img", "b.seg"]
    assert {(t["item"]["item_id"], t["mask_path"]) for t in tasks} == {
        ("a", "/abs/a.seg"), ("b", "/abs/b.seg")
    }  # fmt: skip
