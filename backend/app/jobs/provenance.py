"""Per-run provenance sidecar `provenance.json` (format `rw-provenance/1`), amend-only.

One entry per attempt: the task's manifest hash and a digest of its code, the release and
dependency lock the app ran from, host facts, the settings hash and a digest of the pinned inputs.
`run.json` stays as older releases read it; this file sits beside it. Nothing is back-filled:
runs started before the sidecar existed have none, and their first resume says so.
"""

from __future__ import annotations

import hashlib
import json
import platform
import sys
from functools import cache
from pathlib import Path
from typing import Any, Final

from app import __version__
from app.core.fsio import atomic_write_json
from app.core.ids import utc_now

FORMAT: Final = "rw-provenance/1"
FILE: Final = "provenance.json"
# Rewrites of a run's files after it ended (recycle, restore), hash-chained
AMENDMENTS: Final = "amendments.jsonl"
_SKIP_DIRS: Final = frozenset({"__pycache__", "node_modules"})
_APP = Path(__file__).resolve().parents[1]


def code_digest(folder: Path) -> str:
    """`sha256:` over every file of a task's plugin folder (relative path and bytes), in order.

    Caches and hidden entries are left out; they change without a change of behaviour.
    """
    h = hashlib.sha256()
    for path in sorted(folder.rglob("*")):
        rel = path.relative_to(folder)
        if any(p.startswith(".") or p in _SKIP_DIRS for p in rel.parts) or path.suffix == ".pyc":
            continue
        if path.is_file():
            h.update(rel.as_posix().encode() + b"\0")
            h.update(hashlib.sha256(path.read_bytes()).digest())
    return "sha256:" + h.hexdigest()


def _sha256_file(path: Path) -> str | None:
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None


@cache
def environment() -> dict[str, Any]:
    """The release this process runs from. A native release names its commit and lock in
    `release.json`; a development tree has neither commit nor release, and says so."""
    release = _APP.parents[1] / "release.json"
    if release.is_file():
        meta = json.loads(release.read_text())
        return {
            "app_version": __version__,
            "release": meta.get("tag"),
            "commit": meta.get("commit"),
            "lock_sha256": meta.get("lock_sha256"),
        }
    return {
        "app_version": __version__,
        "release": None,
        "commit": None,
        "lock_sha256": _sha256_file(_APP.parent / "requirements-ci.lock"),
    }


def _host() -> dict[str, str]:
    return {
        "python": platform.python_version(),
        "implementation": sys.implementation.name,
        "system": platform.system(),
        "machine": platform.machine(),
    }


def read(run_dir: Path) -> dict[str, Any] | None:
    path = run_dir / FILE
    return json.loads(path.read_text()) if path.is_file() else None


def attempts(run_dir: Path) -> int:
    """How many attempts the record holds (0 without one)."""
    doc = read(run_dir)
    return len(doc["attempt_log"]) if doc else 0


def file_digest(path: Path) -> str:
    """The digest a manifest is identified by (the task registry's manifest hash)."""
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def identity(manifest_hash: str, code_sha256: str | None) -> dict[str, Any]:
    """What a resume must match: task code and manifest, and the release environment."""
    return {
        "manifest_hash": manifest_hash or None,
        "code_sha256": code_sha256,
        "environment": environment(),
    }


def drift(run_dir: Path, current: dict[str, Any], recorded_manifest_hash: str) -> list[str]:
    """What changed since the last recorded attempt. A run from before the sidecar has only its
    manifest hash in `run.json` to compare; its code and environment were never recorded."""
    doc = read(run_dir)
    if not doc or not doc.get("attempt_log"):
        recorded = recorded_manifest_hash or None
        changed = recorded is not None and recorded != current["manifest_hash"]
        return ["the task manifest changed"] if changed else []
    last = doc["attempt_log"][-1]
    out = []
    if last.get("manifest_hash") != current["manifest_hash"]:
        out.append("the task manifest changed")
    if last.get("code_sha256") != current["code_sha256"]:
        out.append("the task code changed")
    if last.get("environment") != current["environment"]:
        out.append("the app release or its dependency lock changed")
    return out


def record_attempt(
    run_dir: Path,
    *,
    task: dict[str, str],
    settings_hash: str,
    seg_id: str | None,
    inputs: list[dict[str, Any]],
    job_id: str,
    attempt: int,
    current: dict[str, Any],
    exception: list[str] | None = None,
) -> None:
    """Append this attempt's entry; earlier entries are kept as written. `task` is
    `{id, version}`; `inputs` the run's input records (digested, not copied)."""
    doc = read(run_dir) or {"format": FORMAT, "run_id": run_dir.name, "attempt_log": []}
    blob = json.dumps(inputs, sort_keys=True)
    entry: dict[str, Any] = {
        "attempt": attempt,
        "job_id": job_id,
        "at": utc_now(),
        "task": task,
        **current,
        "settings_hash": settings_hash,
        "inputs": {
            "seg_id": seg_id,
            "n": len(inputs),
            "sha256": "sha256:" + hashlib.sha256(blob.encode()).hexdigest(),
        },
        "host": _host(),
    }
    if attempt > 1 and len(doc["attempt_log"]) == 0:
        entry["baseline"] = "none: earlier attempts predate this record"
    if exception:
        entry["exception"] = {"accepted_changes": exception}
    doc["attempt_log"].append(entry)
    atomic_write_json(run_dir / FILE, doc)
