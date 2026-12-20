"""Task manifest registry: every task belongs to a first-party plugin.

Builtin: `app/radiomics/task.json` and every `{builtin_plugins_root}/*/task*.json` whose runtime
is `builtin` (external manifests shipped next to them, e.g. the CI `segment.threshold`, are for
`PLUGINS_ROOT`). External: `PLUGINS_ROOT/*/task.json`, from the host runner's copy of
first-party plugins. Builtin task manifests in that tree are ignored; external task ids must be
contributed by a `plugin.json`. Invalid manifests are listed with their error and never loaded.
"""

from __future__ import annotations

import ast
import hashlib
import importlib.util
import json
import sys
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ValidationError

from app.core.errors import NotFound
from app.radiomics.service import MANIFEST as RADIOMICS_MANIFEST
from app.tasks.models import InvalidManifest, RunnerInfo, TaskInfo, TaskManifest
from app.tasks.schema import check_schema

RADIOMICS_TASK = "radiomics.pyradiomics"
RUNNER_FRESH_S = 30.0  # 3 missed 10 s heartbeats


def ensure_importable(builtin_root: Path) -> None:
    """Make the `plugins` package importable (workers inherit `sys.path` under spawn)."""
    parent = str(builtin_root.resolve().parent)
    if builtin_root.is_dir() and parent not in sys.path:
        sys.path.append(parent)


def manifest_hash(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


def load_manifest[M: BaseModel](data: bytes, model: type[M]) -> M:
    """Raise ValueError with a readable reason for a manifest that is not valid JSON or `model`."""
    try:
        raw = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"not JSON: {exc}") from None
    try:
        return model.model_validate(raw)
    except ValidationError as exc:
        e = exc.errors()[0]
        loc = ".".join(str(x) for x in e["loc"]) or "manifest"
        raise ValueError(f"{loc}: {e['msg']}") from None


def parse_manifest(path: Path) -> tuple[TaskManifest, str]:
    """Raise ValueError with a readable reason for any invalid manifest."""
    data = path.read_bytes()
    m = load_manifest(data, TaskManifest)
    check_schema(m.settings_schema)
    return m, manifest_hash(data)


def _entry_available(entry: str) -> str | None:
    """None, or why the entry cannot load: its module, or a package it imports at module level
    (an optional library such as the DICOM converter), is not installed. Nothing is imported."""
    module = entry.partition(":")[0]
    try:
        spec = importlib.util.find_spec(module)
    except (ImportError, ValueError):
        spec = None
    if spec is None:
        return f"entry module {module!r} is not installed"
    if not spec.origin or not spec.origin.endswith(".py"):
        return None
    own = module.partition(".")[0]
    tree = ast.parse(Path(spec.origin).read_text(encoding="utf-8"))
    for node in tree.body:
        names = (
            [node.module or ""]
            if isinstance(node, ast.ImportFrom) and node.level == 0
            else [a.name for a in node.names]
            if isinstance(node, ast.Import)
            else []
        )
        for name in names:
            top = name.partition(".")[0]
            local = not top or top == own or top in sys.stdlib_module_names
            if not local and importlib.util.find_spec(top) is None:
                return f"needs {top!r}, which is not installed"
    return None


@dataclass
class Registry:
    tasks: dict[str, TaskInfo] = field(default_factory=dict)
    paths: dict[str, Path] = field(default_factory=dict)
    invalid: list[InvalidManifest] = field(default_factory=list)
    # Task id -> owning plugin id, from the plugin manifests (None = no ownership check).
    owners: dict[str, str] | None = None

    def add(
        self,
        m: TaskManifest,
        mhash: str,
        source: Literal["builtin", "plugins_root"],
        path: Path | None = None,
    ) -> None:
        if m.id in self.tasks:
            self.invalid.append(
                InvalidManifest(path=str(path or m.id), error=f"duplicate task id {m.id!r}")
            )
            return
        name = m.command.name if m.command else None
        if name and any(
            i.manifest.command and i.manifest.command.name == name for i in self.tasks.values()
        ):
            self.invalid.append(
                InvalidManifest(path=str(path or m.id), error=f"duplicate command name {name!r}")
            )
            return
        reason = _entry_available(m.runtime.entry) if m.runtime.entry else None
        if (
            m.id == RADIOMICS_TASK
            and reason is None
            and importlib.util.find_spec("radiomics") is None
        ):
            reason = "PyRadiomics is not installed (the [radiomics] extra)"
        self.tasks[m.id] = TaskInfo(
            manifest=m,
            source=source,
            manifest_hash=mhash,
            available=reason is None,
            unavailable_reason=reason,
            settings_schema_url="/api/v1/radiomics/schema" if m.id == RADIOMICS_TASK else None,
            plugin=(self.owners or {}).get(m.id),
        )
        if path is not None:
            self.paths[m.id] = path

    def load(self, files: Iterable[Path], source: Literal["builtin", "plugins_root"]) -> None:
        for p in sorted(files):
            try:
                m, h = parse_manifest(p)
                if source == "plugins_root" and m.runtime.type != "external":
                    continue  # mounting the complete shipped plugins tree is supported
                if source == "plugins_root" and self.owners is not None and m.id not in self.owners:
                    raise ValueError(f"task {m.id!r} is not contributed by a first-party plugin")
            except (OSError, ValueError) as exc:
                self.invalid.append(InvalidManifest(path=str(p), error=str(exc)))
                continue
            if source == "builtin" and m.runtime.type != "builtin":
                continue  # shipped for PLUGINS_ROOT (e.g. the CI plugin)
            self.add(m, h, source, p)

    def get(self, task_id: str) -> TaskInfo:
        info = self.tasks.get(task_id)
        if info is None:
            raise NotFound(f"Task {task_id!r} not found")
        return info

    def plugin_dir(self, task_id: str) -> Path | None:
        p = self.paths.get(task_id)
        return p.parent if p is not None else None


def build_registry(
    builtin_root: Path, plugins_root: Path | None, owners: dict[str, str] | None = None
) -> Registry:
    ensure_importable(builtin_root)
    reg = Registry(owners=owners)
    reg.load([RADIOMICS_MANIFEST], "builtin")
    if builtin_root.is_dir():
        reg.load(builtin_root.glob("*/task*.json"), "builtin")
    if plugins_root is not None and plugins_root.is_dir():
        reg.load(plugins_root.glob("*/task.json"), "plugins_root")
    return reg


def runners(queue_dir: Path, now: datetime | None = None) -> list[RunnerInfo]:
    """Runner heartbeats `queue/runners/{runner_id}.json`."""
    now = now or datetime.now(UTC)
    out: list[RunnerInfo] = []
    for p in sorted((queue_dir / "runners").glob("*.json")):
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                continue
            at = datetime.fromisoformat(str(raw["at"]).replace("Z", "+00:00"))
            runner = RunnerInfo(
                runner_id=p.stem,
                tasks=[str(t) for t in raw.get("tasks") or []],
                gpu=raw.get("gpu"),
                pid=raw.get("pid"),
                at=str(raw["at"]),
                fresh=-5 <= (now - at).total_seconds() <= RUNNER_FRESH_S,
                model_catalog=raw.get("model_catalog"),
                execution=raw.get("execution"),
            )
        except (OSError, ValueError, KeyError, TypeError):
            continue
        out.append(runner)
    return out


def runner_online(queue_dir: Path, task_id: str) -> bool:
    return any(r.fresh and (not r.tasks or task_id in r.tasks) for r in runners(queue_dir))
