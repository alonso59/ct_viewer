"""Builtin runtime: the task entry runs in a job worker process.

The entry is `run(job_dir) -> int` and follows the same protocol as an external task.
"""

from __future__ import annotations

import importlib
import traceback
from collections.abc import Callable
from pathlib import Path
from typing import Any

from app.tasks.protocol import LOG


def load_entry(entry: str) -> Callable[..., Any]:
    """`module:function` of a builtin task manifest → the function."""
    module, _, name = entry.partition(":")
    fn: Callable[..., Any] = getattr(importlib.import_module(module), name)
    return fn


def run_entry(entry: str, job_dir: str) -> dict[str, Any]:
    """Worker unit. Never raises: a crash is an exit code plus `task.log`."""
    try:
        fn = load_entry(entry)
        code = fn(job_dir)
        return {"exit_code": int(code or 0)}
    except BaseException:
        (Path(job_dir) / LOG).write_text(traceback.format_exc(), encoding="utf-8")
        return {"exit_code": 1}
