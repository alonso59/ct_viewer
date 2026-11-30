"""Read-only verifier for one run: integrity, repeat or replication, and a sampled recompute.

    python -m tools.verify_run PROJECT_ID RUN_ID [--recompute N] [--tolerance T]

Run from `backend/` with the app's environment (WORKSPACE_ROOT, ALLOWED_DATA_ROOTS, ...). It
writes nothing: the amendments journal and the provenance record are read and checked, and the
recompute extracts the sampled radiomics units in memory and compares them with the stored
values. Prints a JSON report; exit code 1 when a check fails.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import math
import random
import sys
from pathlib import Path
from typing import Any

import pyarrow.compute as pc
import pyarrow.parquet as pq

from app.config import get_settings
from app.context import AppContext, build_context
from app.core.errors import NotFound
from app.core.fsio import iter_jsonl, read_jsonl
from app.ingest.recycle import AMENDMENTS
from app.jobs import provenance
from app.radiomics import worker
from app.radiomics.service import FEATURES, UNITS, _identity
from app.tasks.radiomics_task import RadiomicsTask
from app.tasks.service import TaskService


def journal_problems(journal: Path) -> list[str]:
    """Breaks in the hash chain of a run's amendments journal (none when there is no journal)."""
    out: list[str] = []
    prev = None
    for n, entry in enumerate(iter_jsonl(journal), start=1):
        body = {k: v for k, v in entry.items() if k != "hash"}
        if entry.get("seq") != n:
            out.append(f"entry {n}: sequence {entry.get('seq')}")
        if entry.get("prev") != prev:
            out.append(f"entry {n}: does not follow the previous entry")
        if hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest() != entry.get(
            "hash"
        ):
            out.append(f"entry {n}: its hash does not match its content")
        prev = entry.get("hash")
    return out


def reproduction(run_dir: Path, current: dict[str, Any]) -> dict[str, Any]:
    """`repeat` when the code, manifest and environment equal the last recorded attempt,
    `replication` when any differs, `unknown` without a provenance record."""
    if not (provenance.read(run_dir) or {}).get("attempt_log"):
        return {"verdict": "unknown", "differences": []}
    differences = provenance.drift(run_dir, current, "")
    return {"verdict": "replication" if differences else "repeat", "differences": differences}


def _values(table: Any) -> dict[tuple[str, str, str], float]:
    cols = table.to_pydict()
    keys = zip(cols["image_type"], cols["feature_class"], cols["feature"], strict=True)
    return dict(zip(keys, cols["value"], strict=True))


def _same(a: float, b: float, tolerance: float) -> bool:
    if math.isnan(a) or math.isnan(b):
        return math.isnan(a) and math.isnan(b)
    return abs(a - b) <= tolerance * max(1.0, abs(a))


async def recompute(
    rad: RadiomicsTask, pid: str, rid: str, sample: int, tolerance: float
) -> dict[str, Any]:
    """Extract `sample` stored units again, in memory, and compare every feature value."""
    run_dir = rad.runs.run_dir(pid, rid)
    rec = rad.runs.read(run_dir)
    stored = pq.read_table(run_dir / FEATURES)
    units = read_jsonl(run_dir / UNITS)
    picked = random.Random(rid).sample(units, min(sample, len(units)))
    tasks, errors = await rad.tasks(pid, None, rid, picked, rec.settings, rec.engine.name)
    out: list[dict[str, Any]] = [
        {"item_id": e.item_id, "label": e.label, "error": e.error} for e in errors
    ]
    for task in tasks:
        item_id, label = task["item"]["item_id"], int(task["label"])
        mine = stored.filter(
            pc.and_(pc.equal(stored["item_id"], item_id), pc.equal(stored["label"], label))
        )
        table, _ = await asyncio.to_thread(worker._extract, task)
        before, after = _values(mine), _values(table)
        differ = sorted(
            "/".join(k)
            for k in before.keys() | after.keys()
            if k not in before or k not in after or not _same(before[k], after[k], tolerance)
        )
        out.append({"item_id": item_id, "label": label, "n_features": len(after), "differ": differ})
    return {"tolerance": tolerance, "units": out}


def task_hash(tasks: TaskService, task_id: str) -> str:
    """The installed manifest's hash; empty when the task is no longer installed."""
    try:
        return str(tasks.get(task_id).manifest_hash)
    except NotFound:
        return ""


async def verify(
    ctx: AppContext, pid: str, rid: str, sample: int = 0, tolerance: float = 1e-9
) -> dict[str, Any]:
    rad = RadiomicsTask(ctx.workspace, ctx.index, ctx.jobs, ctx.bus, ctx.locks)
    if rad.has_run(pid, rid):
        run_dir, current = rad.runs.run_dir(pid, rid), _identity()
    else:
        tasks = TaskService(
            ctx.settings, ctx.registry, ctx.workspace, ctx.index, ctx.jobs, ctx.bus, ctx.locks
        )
        run_dir = tasks.runs.run_dir(pid, rid)
        task = tasks.runs.read(run_dir).task
        current = provenance.identity(task_hash(tasks, task.id), tasks.code_sha256(task.id))
    report: dict[str, Any] = {
        "run_id": rid,
        "journal": journal_problems(run_dir / AMENDMENTS),
        "reproduction": reproduction(run_dir, current),
    }
    if sample and rad.has_run(pid, rid) and (run_dir / FEATURES).is_file():
        report["recompute"] = await recompute(rad, pid, rid, sample, tolerance)
    units = report.get("recompute", {}).get("units", [])
    report["ok"] = not report["journal"] and not any(
        u.get("differ") or u.get("error") for u in units
    )
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("project_id")
    parser.add_argument("run_id")
    parser.add_argument("--recompute", type=int, default=0, help="units to extract again")
    parser.add_argument("--tolerance", type=float, default=1e-9, help="relative, per value")
    args = parser.parse_args()
    ctx = build_context(get_settings(), inline_jobs=True)
    report = asyncio.run(verify(ctx, args.project_id, args.run_id, args.recompute, args.tolerance))
    print(json.dumps(report, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
