"""Radiomics work units. Runs in job worker processes.

Workers receive absolute paths resolved in the API process; the engine opens them read-only.
The only files a worker writes are its own part under `radiomics/runs/{run_id}/parts/`
(temp file + rename). Diagnostics travel in the part's parquet schema metadata, so one atomic
file marks the unit done.
"""

from __future__ import annotations

import json
import multiprocessing
import os
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq

from app.radiomics import ibsi
from app.radiomics.engine import get_engine

PARTS = "parts"
JOB_UNITS = "units.jsonl"  # a scheduler job's work units, in its job folder
DIAG_META = b"radiomics.diagnostics"
ITEM_COLS = ("case_id", "scan_idx", "scope", "side", "phase")
FEATURE_SCHEMA = pa.schema(
    [
        ("run_id", pa.string()),
        ("item_id", pa.string()),
        ("case_id", pa.string()),
        ("scan_idx", pa.string()),
        ("scope", pa.string()),
        ("side", pa.string()),
        ("phase", pa.string()),
        ("label", pa.int64()),
        ("image_type", pa.string()),
        ("feature_class", pa.string()),
        ("feature", pa.string()),
        ("value", pa.float64()),
        ("ibsi_code", pa.string()),
        ("ibsi_status", pa.string()),
    ]
)


def unit_key(item_id: str, label: int) -> str:
    return f"{item_id}__{int(label)}"


def part_path(run_dir: Path, key: str) -> Path:
    return run_dir / PARTS / f"{key}.parquet"


def _write_part(run_dir: Path, key: str, table: pa.Table) -> None:
    dst = part_path(run_dir, key)
    if dst.parent != run_dir / PARTS:
        raise ValueError("part output must live under the run's parts/ folder")
    dst.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f".{dst.name}.", suffix=".tmp", dir=dst.parent)
    os.close(fd)
    try:
        pq.write_table(table, tmp)
        os.replace(tmp, dst)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def _extract(task: dict[str, Any]) -> tuple[pa.Table, dict[str, Any]]:
    engine = get_engine(task["engine"])
    # `label` is the project label; `mask_label` the value in this set's mask
    value = int(task["mask_label"])
    res = engine.extract(task["image_path"], task["mask_path"], value, task["settings"])
    item = task["item"]
    rows: dict[str, list[Any]] = {n: [] for n in FEATURE_SCHEMA.names}
    for f in res.features:
        code, status = ibsi.export_info(f.image_type, f.feature_class, f.feature)
        rows["run_id"].append(task["run_id"])
        rows["item_id"].append(item["item_id"])
        for c in ITEM_COLS:
            rows[c].append(item[c])
        rows["label"].append(int(task["label"]))
        rows["image_type"].append(f.image_type)
        rows["feature_class"].append(f.feature_class)
        rows["feature"].append(f.feature)
        rows["value"].append(f.value)
        rows["ibsi_code"].append(code)
        rows["ibsi_status"].append(status)
    table = pa.Table.from_pydict(rows, schema=FEATURE_SCHEMA)
    return table, res.diagnostics


def extract_unit(task: dict[str, Any]) -> dict[str, Any]:
    """Work unit: one (item, label). Never raises for per-item failures."""
    t0 = time.perf_counter()
    base = {"key": task["key"], "item_id": task["item"]["item_id"], "label": task["label"]}
    try:
        table, diag = _extract(task)
        meta = {DIAG_META: json.dumps(diag, sort_keys=True).encode("utf-8")}
        table = table.replace_schema_metadata(meta)
        _write_part(Path(task["run_dir"]), task["key"], table)
    except Exception as exc:
        return {
            **base,
            "ok": False,
            "error": f"{type(exc).__name__}: {exc}",
            "elapsed_s": time.perf_counter() - t0,
        }
    return {**base, "ok": True, "n_features": table.num_rows, "elapsed_s": time.perf_counter() - t0}


def run(job_dir: str) -> int:
    """A whole run as one process tree: the units of `units.jsonl`, one progress line each."""
    job = Path(job_dir)
    with (job / JOB_UNITS).open(encoding="utf-8") as handle:
        tasks = [json.loads(line) for line in handle if line.strip()]
    counts = {"ok": 0, "failed": 0}
    workers = max(1, int(os.environ.get("RW_CPU_WORKERS", "1")))
    spawn = multiprocessing.get_context("spawn")
    with (
        (job / "progress.jsonl").open("a", encoding="utf-8") as progress,
        ProcessPoolExecutor(max_workers=workers, mp_context=spawn) as pool,
    ):
        pending = (
            [] if (job / "cancel").exists() else [pool.submit(extract_unit, task) for task in tasks]
        )
        for done in as_completed(pending):
            if (job / "cancel").exists():
                for future in pending:
                    future.cancel()
                break
            res = done.result()
            line = {
                "t": "item",
                "item_id": res["item_id"],
                "label": res["label"],
                "status": "ok" if res["ok"] else "failed",
                "message": res.get("error"),
            }
            counts[line["status"]] += 1
            progress.write(json.dumps(line) + "\n")
            progress.flush()
    result = job / "result.json"
    status = (
        "cancelled"
        if (job / "cancel").exists()
        else "completed_with_errors"
        if counts["failed"]
        else "completed"
    )
    result.with_suffix(".tmp").write_text(json.dumps({"status": status, "counts": counts}))
    os.replace(result.with_suffix(".tmp"), result)
    return 0


def estimate_sample(tasks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Time extractions of a small sample; writes nothing."""
    out = []
    for task in tasks:
        t0 = time.perf_counter()
        error = None
        try:
            _extract(task)
        except Exception as exc:
            error = f"{type(exc).__name__}: {exc}"
        out.append(
            {
                "item_id": task["item"]["item_id"],
                "label": task["label"],
                "elapsed_s": time.perf_counter() - t0,
                "error": error,
            }
        )
    return out


def read_diagnostics(path: Path) -> dict[str, Any]:
    meta = pq.read_schema(path).metadata or {}
    raw = meta.get(DIAG_META)
    data: dict[str, Any] = json.loads(raw.decode("utf-8")) if raw else {}
    return data
