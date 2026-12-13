"""ct_viewer's view of the converter's durable inventory (`rw_dicom.inventory`).

Adds paged series reads, the aggregate inventory budget and problem+json errors; the inventory
itself (schema, scanning, reuse, series) lives in the converter package.
"""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path

from rw_dicom import inventory as core

from app.core.errors import JobConflict, NotFound, Problem, SourceMissing, ValidationProblem

PROBLEMS: dict[str, type[Problem]] = {
    "conflict": JobConflict,
    "not_found": NotFound,
    "missing": SourceMissing,
    "invalid": ValidationProblem,
}


def inventory_limit(root: Path, target: Path, per_mb: int, total_mb: int) -> int:
    """Allocate the sole writer's SQLite allowance while execution.lock is held."""
    if target.name != "inventory.sqlite" or not target.parent.is_relative_to(root):
        raise ValidationProblem("Inventory budget needs a managed operation inventory")
    others = 0
    directories = {path.parent for path in root.glob("*/inventory.sqlite*")}
    for directory in directories:
        if directory.is_symlink():
            raise JobConflict("Inventory state contains an unsafe directory")
        if directory == target.parent:
            continue
        size = 0
        for name in ("inventory.sqlite", "inventory.sqlite-wal", "inventory.sqlite-shm"):
            path = directory / name
            try:
                if path.is_symlink():
                    raise JobConflict("Inventory state contains an unsafe database file")
                size += path.stat(follow_symlinks=False).st_size
            except FileNotFoundError:
                pass
        # A read-only connection may recreate its 32 KiB SQLite shared-memory index.
        others += size + 64 * 1024
    remaining = total_mb * 1024**2 - others
    allowance = min(per_mb, remaining // 1024**2)
    if allowance < 1:
        raise ValidationProblem(
            "The aggregate inventory budget is exhausted; retain recoverable work and increase "
            "DICOM_INVENTORY_TOTAL_MB before resuming",
            actions=["configure:DICOM_INVENTORY_TOTAL_MB"],
        )
    return allowance


def checked_folders(source: Path, folders: Sequence[str]) -> list[str]:
    """Validated top-level folder scope in the converter's patient order (case-insensitive)."""
    try:
        return core.checked_folders(source, folders)
    except ValueError as exc:
        raise ValidationProblem(str(exc)) from None


class SourceInventory(core.SourceInventory):
    def _error(self, kind: str, message: str) -> Exception:
        return PROBLEMS[kind](message)
