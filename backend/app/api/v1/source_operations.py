"""Source operations are controlled by durable IDs, never paths in URLs."""

from __future__ import annotations

import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.api.v1.deps import Ctx, Reviewer
from app.api.v1.folder_redaction import FolderRedactingRoute
from app.api.v1.paging import Page, Paging, paginate
from app.core.errors import NotFound
from app.sources import open as open_mode
from app.sources.detect import DetectResult
from app.tasks import source_import, source_open_session, source_queries
from app.tasks.source_inventory import InventoryPage
from app.tasks.source_models import (
    SourceImportCommit,
    SourceImportUpdate,
    SourceOperation,
    SourceOperationControl,
    SourceOperationConvert,
    SourceOperationEstimate,
    SourceOperationStart,
)
from app.tasks.source_plans import SourcePlanPage

router = APIRouter(tags=["source-operations"], route_class=FolderRedactingRoute)


@router.post("/source-operations/{oid}/import-draft", response_model=SourceOperation)
async def import_draft(ctx: Ctx, oid: str, body: SourceImportUpdate) -> SourceOperation:
    return await source_import.save_import(ctx.source_operations, oid, body)


@router.post(
    "/source-operations/{oid}/import-preview", response_model=SourceOperation, status_code=202
)
async def import_preview(ctx: Ctx, oid: str, body: SourceOperationControl) -> SourceOperation:
    return await source_import.start_import(ctx.source_operations, oid, body)


@router.post(
    "/source-operations/{oid}/import-commit", response_model=SourceOperation, status_code=202
)
async def import_commit(ctx: Ctx, oid: str, body: SourceImportCommit) -> SourceOperation:
    return await source_import.start_import(ctx.source_operations, oid, body, commit=True)


@router.post("/source-operations", response_model=SourceOperation, status_code=202)
async def start(
    ctx: Ctx, body: SourceOperationStart, x_reviewer: Reviewer = None
) -> SourceOperation:
    return await ctx.source_operations.start(body, x_reviewer)


async def _list_row(ctx: Ctx, row: SourceOperation) -> SourceOperation:
    """One row whose live state cannot be read never hides the others: it is listed as stored."""
    try:
        return await ctx.source_operations.view(row.operation_id, include_run=False)
    except NotFound as exc:
        return row.model_copy(update={"error": f"Live state unavailable: {exc.detail}"})


@router.get("/source-operations", response_model=Page[SourceOperation])
async def list_operations(ctx: Ctx, pg: Paging) -> Page[SourceOperation]:
    page = paginate(ctx.source_operations.list(), pg)
    return page.model_copy(update={"items": [await _list_row(ctx, row) for row in page.items]})


@router.get("/source-operations/{oid}", response_model=SourceOperation)
async def get(ctx: Ctx, oid: str) -> SourceOperation:
    return await ctx.source_operations.view(oid)


@router.get("/source-operations/{oid}/detection", response_model=DetectResult)
def detection(ctx: Ctx, oid: str) -> DetectResult:
    return source_queries.detection(
        ctx.source_operations, oid, dicom_available="dicom.convert" in ctx.registry.tasks
    )


@router.post("/source-operations/{oid}/open", response_model=open_mode.OpenSession, status_code=201)
def open_result(ctx: Ctx, oid: str) -> open_mode.OpenSession:
    session = source_open_session.open_session(ctx.source_operations, oid, reopen=True)
    ctx.open_sessions.put(session)
    return open_mode.preview(session)


@router.get("/source-operations/{oid}/series", response_model=InventoryPage)
async def series(
    ctx: Ctx,
    oid: str,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    cursor: str | None = None,
) -> InventoryPage:
    page = await asyncio.to_thread(
        source_queries.series_page, ctx.source_operations, oid, limit, cursor
    )
    return InventoryPage.model_validate(page)


@router.post("/source-operations/{oid}/cancel", response_model=SourceOperation)
async def cancel(ctx: Ctx, oid: str, body: SourceOperationControl) -> SourceOperation:
    return await ctx.source_operations.cancel(oid, body)


@router.post("/source-operations/{oid}/resume", response_model=SourceOperation, status_code=202)
async def resume(ctx: Ctx, oid: str, body: SourceOperationControl) -> SourceOperation:
    return await ctx.source_operations.resume(oid, body)


@router.post(
    "/source-operations/{oid}/retry-failed", response_model=SourceOperation, status_code=202
)
async def retry_failed(ctx: Ctx, oid: str, body: SourceOperationControl) -> SourceOperation:
    return await ctx.source_operations.resume(oid, body, failed_only=True)


@router.post("/source-operations/{oid}/estimate", response_model=SourceOperation, status_code=202)
async def estimate(ctx: Ctx, oid: str, body: SourceOperationEstimate) -> SourceOperation:
    return await ctx.source_operations.estimate(oid, body)


@router.post("/source-operations/{oid}/convert", response_model=SourceOperation, status_code=202)
async def convert(
    ctx: Ctx, oid: str, body: SourceOperationConvert, x_reviewer: Reviewer = None
) -> SourceOperation:
    return await ctx.source_operations.convert(oid, body, x_reviewer)


@router.get("/source-operations/{oid}/plan", response_model=SourcePlanPage)
async def plan(
    ctx: Ctx,
    oid: str,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    cursor: str | None = None,
    action: Literal["convert", "skip"] | None = None,
) -> SourcePlanPage:
    return await asyncio.to_thread(
        source_queries.plan_page, ctx.source_operations, oid, limit, cursor, action
    )
