"""Redacted output of source operations, workspace runs and project runs, read by cursor."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Query
from starlette.concurrency import run_in_threadpool

from app.api.v1.deps import Ctx
from app.core.errors import ValidationProblem
from app.tasks.logs import LIMIT, LogKind, LogPage, read_logs, read_project_run

router = APIRouter(tags=["logs"])


@router.get("/logs/{kind}/{ref}", response_model=LogPage)
async def read(
    ctx: Ctx,
    kind: LogKind,
    ref: str,
    cursor: str | None = None,
    limit: Annotated[int, Query(ge=1, le=2000)] = LIMIT,
    project: Annotated[str | None, Query(description="The project of a project-run")] = None,
    client: Annotated[
        Literal["agent"] | None, Query(description="`agent`: hide the case names of its projects")
    ] = None,
    ids: Annotated[
        list[str] | None, Query(description="Projects whose case names an agent may be told")
    ] = None,
) -> LogPage:
    shown = None if client is None else frozenset(ids or [])
    if kind == "project-run":
        if project is None:
            raise ValidationProblem("A project run's log needs ?project=")
        return await read_project_run(
            ctx.source_operations.tasks, project, ref, cursor, limit, shown
        )
    if kind == "script-run":
        return ctx.ctflow_runs.logs(ref, cursor, limit, shown)
    # these readers stay off the event loop, as before
    return await run_in_threadpool(
        read_logs, ctx.source_operations, kind, ref, cursor, limit, shown
    )
