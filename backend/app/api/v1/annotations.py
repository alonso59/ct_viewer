from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.v1.deps import Ctx
from app.api.v1.imports import ingest_service
from app.core.errors import NotFound, ValidationProblem
from app.core.fsio import iter_jsonl
from app.core.ids import is_ulid
from app.jobs.runs import ANNOTATIONS

router = APIRouter(tags=["annotations"])


class SourceBody(BaseModel):
    run_id: str | None = None


class AnnotationSources(BaseModel):
    annotation_sources: dict[str, str | None]
    job_id: str | None = None  # the reindex job


@router.put("/projects/{pid}/annotation-sources/{field}", response_model=AnnotationSources)
async def put_source(ctx: Ctx, pid: str, field: str, body: SourceBody) -> AnnotationSources:
    """Activate a run for one field (or `null`), then rebuild the index."""
    if body.run_id is not None:
        path = ctx.workspace.project_dir(pid) / "tasks" / "runs" / body.run_id / ANNOTATIONS
        if not is_ulid(body.run_id) or not path.is_file():
            raise NotFound(f"Annotation run {body.run_id!r} not found")
        if not any(r.get("field") == field for r in iter_jsonl(path)):
            raise ValidationProblem(
                f"Run {body.run_id} has no {field!r} annotations",
                errors=[{"loc": ["path", "field"], "msg": "not in this run"}],
            )
    await ctx.workspace.set_annotation_source(pid, field, body.run_id)
    ctx.bus.publish(pid, "project.updated", {"fields": ["annotation_sources"]})
    job_id = await ingest_service(ctx).reindex(pid)
    return AnnotationSources(
        annotation_sources=ctx.workspace.get(pid).annotation_sources, job_id=job_id
    )
