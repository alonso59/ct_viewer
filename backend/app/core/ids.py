from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Literal

from ulid import ULID

Scope = Literal["complete", "voi"]
Side = Literal["L", "R", "-"]

# A URL-safe slug without `.` (the item_id separator); `case_\d{5}` is only a template.
CASE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
ULID_RE = re.compile(r"^[0-9A-HJKMNP-TV-Z]{26}$")
ITEM_ID_RE = re.compile(r"^([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]+)\.(complete|voi)\.(L|R|-)$")


def new_ulid() -> str:
    return str(ULID())


def is_ulid(value: str) -> bool:
    return bool(ULID_RE.match(value))


def item_id(case_id: str, scan_idx: str, scope: Scope, side: Side) -> str:
    return f"{case_id}.{scan_idx}.{scope}.{side}"


def parse_item_id(value: str) -> tuple[str, str, Scope, Side] | None:
    m = ITEM_ID_RE.match(value)
    if not m:
        return None
    scope: Scope = "voi" if m.group(3) == "voi" else "complete"
    side_s = m.group(4)
    side: Side = "L" if side_s == "L" else "R" if side_s == "R" else "-"
    return m.group(1), m.group(2), scope, side


ScanOrder = tuple[tuple[int, int | str], ...]


def scan_order(scan_idx: str) -> ScanOrder:
    """Sort key: digit runs compare as numbers, so scan `10` follows scan `9`."""
    parts = re.split(r"(\d+)", scan_idx)
    return tuple((0, int(p)) if p.isdecimal() else (1, p) for p in parts if p)


def utc_now() -> str:
    """UTC ISO-8601 with `Z`, second precision."""
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")
