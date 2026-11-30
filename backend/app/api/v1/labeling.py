from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, File, Header, UploadFile
from fastapi.responses import Response

from app.api.v1.deps import Ctx
from app.api.v1.paging import Paging, offset_of
from app.context import AppContext
from app.labeling.service import LabelingService
from app.review.labeling.models import (
    CellEvent,
    CellsPage,
    CellsWrite,
    CellsWritten,
    ImportReport,
    LabelTable,
    RowEvent,
    RowIn,
    TableCreate,
    TableInfo,
    TablePatch,
)
from app.variables.rebuild import schedule_variables_rebuild
from app.variables.service import VariableService

router = APIRouter(prefix="/plugins/labeling/projects/{pid}", tags=["labeling"])
Reviewer = Annotated[str | None, Header(alias="X-Reviewer")]
Session = Annotated[str | None, Header(alias="X-Session-Id")]


def svc(ctx: AppContext) -> LabelingService:
    return LabelingService(ctx.workspace, ctx.index, ctx.locks, ctx.bus)


def _rebuild_variables(ctx: AppContext, pid: str) -> None:
    schedule_variables_rebuild(
        pid, VariableService(ctx.workspace, ctx.index, ctx.locks, ctx.bus).rebuild
    )


@router.get("/tables", response_model=list[TableInfo])
def list_tables(ctx: Ctx, pid: str, deleted: bool = False) -> list[TableInfo]:
    """`?deleted=true` lists only the deleted tables."""
    return svc(ctx).tables(pid, deleted)


@router.post("/tables", response_model=LabelTable, status_code=201)
async def create_table(ctx: Ctx, pid: str, body: TableCreate) -> LabelTable:
    t = await svc(ctx).create(pid, body)
    _rebuild_variables(ctx, pid)
    return t


@router.patch("/tables/{tid}", response_model=LabelTable)
async def patch_table(ctx: Ctx, pid: str, tid: str, body: TablePatch) -> LabelTable:
    t = await svc(ctx).patch(pid, tid, body)
    _rebuild_variables(ctx, pid)
    return t


@router.get("/tables/{tid}/cells", response_model=CellsPage)
async def get_cells(
    ctx: Ctx, pid: str, tid: str, paging: Paging, q: str | None = None
) -> CellsPage:
    s = svc(ctx)
    refs = await s.ref_values(pid, tid)
    return s.cells(pid, tid, offset_of(paging.cursor), paging.limit, q, refs)


@router.post("/tables/{tid}/cells", response_model=CellsWritten)
async def write_cells(
    ctx: Ctx, pid: str, tid: str, body: CellsWrite, x_reviewer: Reviewer = None,
    x_session_id: Session = None,
) -> CellsWritten:  # fmt: skip
    out = await svc(ctx).write(pid, tid, body.cells, x_reviewer, x_session_id)
    _rebuild_variables(ctx, pid)
    return out


@router.post("/tables/{tid}/rows", response_model=RowEvent, status_code=201)
async def add_row(
    ctx: Ctx, pid: str, tid: str, body: RowIn, x_reviewer: Reviewer = None,
    x_session_id: Session = None,
) -> RowEvent:  # fmt: skip
    """A new row (one event of a case) in an event table; its target is `{case_id}#{n}`."""
    out = await svc(ctx).add_row(pid, tid, body.case_id, x_reviewer, x_session_id)
    _rebuild_variables(ctx, pid)
    return out


@router.delete("/tables/{tid}/rows/{target}", response_model=RowEvent)
async def remove_row(
    ctx: Ctx, pid: str, tid: str, target: str, x_reviewer: Reviewer = None,
    x_session_id: Session = None,
) -> RowEvent:  # fmt: skip
    """Remove an event row; its history stays and its number is not reused."""
    out = await svc(ctx).remove_row(pid, tid, target, x_reviewer, x_session_id)
    _rebuild_variables(ctx, pid)
    return out


@router.get("/tables/{tid}/history", response_model=list[CellEvent])
def cell_history(
    ctx: Ctx, pid: str, tid: str, target: str | None = None, column_id: str | None = None
) -> list[CellEvent]:
    return svc(ctx).history(pid, tid, target, column_id)


@router.post("/tables/{tid}/import", response_model=ImportReport)
async def import_table(
    ctx: Ctx, pid: str, tid: str, file: Annotated[UploadFile, File()],
    x_reviewer: Reviewer = None, x_session_id: Session = None,
) -> ImportReport:  # fmt: skip
    report = await svc(ctx).import_csv(pid, tid, await file.read(), x_reviewer, x_session_id)
    _rebuild_variables(ctx, pid)
    return report


@router.get(
    "/tables/{tid}/export",
    response_class=Response,
    responses={200: {"content": {"text/csv": {}, "application/vnd.apache.parquet": {}}}},
)
async def export_table(
    ctx: Ctx, pid: str, tid: str, format: Literal["csv", "parquet"] = "csv"
) -> Response:
    s = svc(ctx)
    t = s.table(pid, tid)
    body = s.export(pid, tid, format, await s.ref_values(pid, tid))
    media = "text/csv" if format == "csv" else "application/vnd.apache.parquet"
    return Response(
        body, media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{t.slug}.{format}"'},
    )  # fmt: skip
