"""Layer providers: each returns the active layers of one plugin for a project."""

from __future__ import annotations

from dataclasses import dataclass
from dataclasses import field as dc_field
from pathlib import Path
from typing import Any, Literal

from app.core.fsio import iter_jsonl, read_json
from app.review.curation import state as curation_state
from app.review.labeling import state as labeling_state

Level = Literal["item", "case", "scan"]


@dataclass
class Layer:
    id: str
    plugin: str
    field: str
    level: Level
    source: str  # human-readable provenance, e.g. `run 01J… (analyzer.phase 1.0.0)`
    values: dict[str, Any] = dc_field(default_factory=dict)  # item_id / case_id → value

    @property
    def column(self) -> str:
        """Dataset-table header: the field and the layer that produced it."""
        return f"{self.field}@{self.id}"

    def describe(self) -> dict[str, Any]:
        return {"column": self.column, "id": self.id, "plugin": self.plugin, "field": self.field,
                "level": self.level, "source": self.source}  # fmt: skip


@dataclass(frozen=True)
class LayerContext:
    project_dir: Path
    annotation_sources: dict[str, str | None]
    task_owner: dict[str, str]  # task id → plugin id


def annotation_layers(ctx: LayerContext) -> list[Layer]:
    """Active analyzer runs per field: phase, target_match, output_role, readiness…"""
    out: list[Layer] = []
    for fld, run_id in sorted(ctx.annotation_sources.items()):
        if not run_id:
            continue
        run_dir = ctx.project_dir / "tasks" / "runs" / run_id
        try:
            task = read_json(run_dir / "run.json").get("task") or {}
        except (OSError, ValueError):
            task = {}
        task_id, version = str(task.get("id") or "task"), str(task.get("version") or "")
        values = {
            str(r["item_id"]): r.get("value")
            for r in iter_jsonl(run_dir / "annotations.jsonl")
            if r.get("field") == fld and r.get("item_id")
        }
        out.append(
            Layer(
                id=f"{task_id}:{run_id}",
                plugin=ctx.task_owner.get(task_id, task_id.split(".")[0]),
                field=fld,
                level="item",
                source=f"run {run_id} ({task_id} {version})".strip(),
                values=values,
            )
        )
    return out


def curation_layers(ctx: LayerContext) -> list[Layer]:
    """Curation & QC state: the latest item status and its reviewer."""
    items = curation_state.item_states(ctx.project_dir)
    if not items:
        return []
    return [
        Layer("curation", "curation", "curation_status", "item", "curation events",
              {i: s.status for i, s in items.items()}),
        Layer("curation", "curation", "curation_reviewer", "item", "curation events",
              {i: s.reviewer for i, s in items.items()}),
    ]  # fmt: skip


def labeling_layers(ctx: LayerContext) -> list[Layer]:
    """Every visible label column, keyed by case, `case.scan` or item."""
    by_col = labeling_state.by_column(labeling_state.replay(ctx.project_dir)[1])
    out: list[Layer] = []
    for t in labeling_state.active_tables(ctx.project_dir):
        if t.level == "event":  # several rows per case: only its derived event variables exist
            continue
        for c in t.columns:
            if c.hidden or c.ref:  # a reference column mirrors another variable
                continue
            values = {tg: e.get("value")
                      for tg, e in by_col.get((t.table_id, c.column_id), {}).items()}  # fmt: skip
            out.append(Layer(f"labeling:{t.slug}", "labeling", f"lbl.{t.slug}.{c.slug}", t.level,
                             f"label table {t.name!r}, column {c.name!r}", values))  # fmt: skip
    return out


def active_layers(ctx: LayerContext) -> list[Layer]:
    return [*annotation_layers(ctx), *curation_layers(ctx), *labeling_layers(ctx)]
