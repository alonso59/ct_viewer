from __future__ import annotations

import asyncio
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request, Response
from pydantic import BaseModel, Field

from app.api.v1.deps import Ctx
from app.api.v1.paging import Page, Paging, paginate
from app.imaging import streaming
from app.sources import open as open_mode
from app.sources.detect import DetectResult, detect
from app.sources.open_service import OpenService, SaveBody, Saved
from app.tasks import source_open_session
from app.tasks.dicom_open import convert_volume

router = APIRouter(tags=["sources"])

_VOLUME: dict[int | str, dict[str, Any]] = {
    200: {"content": {streaming.VOLUME_MEDIA_TYPE: {}}, "description": "NIfTI bytes"},
    206: {"description": "Partial content (HTTP Range)"},
}
_PNG: dict[int | str, dict[str, Any]] = {
    200: {"content": {"image/png": {}}, "description": "Middle axial slice"}
}


class PathBody(BaseModel):
    path: str = Field(min_length=1)


@router.post("/sources/detect", response_model=DetectResult)
async def detect_source(ctx: Ctx, body: PathBody) -> DetectResult:
    """Candidate adapters with reasons, counts and confidence."""
    real = svc(ctx).guarded(body.path)
    task = ctx.registry.tasks.get("dicom.convert")
    available = task is not None and task.available
    return await asyncio.to_thread(detect, real, dicom_available=available)


def svc(ctx: Ctx) -> OpenService:
    return OpenService(
        guard=ctx.guard,
        derived_guard=ctx.workspace.derived_guard,
        reserved_derived=ctx.workspace.reserved_derived,
        jobs=ctx.jobs,
        sessions=ctx.open_sessions,
        workspace_root=ctx.settings.workspace_root,
        convert_dicom=lambda root, files, dst, fp: convert_volume(
            ctx.settings, root, files, dst, expected_fingerprint=fp
        ),
        on_cache_write=ctx.cache_budget.request,
        restore_session=lambda sid: source_open_session.open_session(ctx.source_operations, sid),
        persist_session=lambda session: source_open_session.save_open_session(
            ctx.source_operations, session
        ),
    )


@router.post("/open", response_model=open_mode.OpenSession, status_code=201)
async def open_path(ctx: Ctx, body: PathBody) -> open_mode.OpenSession:
    """A file or folder → an ephemeral session, headers only."""
    return await svc(ctx).open(body.path)


@router.post("/open/sample", response_model=open_mode.OpenSession, status_code=201)
async def open_sample(ctx: Ctx) -> open_mode.OpenSession:
    return await svc(ctx).open_sample()


@router.get("/open/{sid}", response_model=open_mode.OpenSession)
def get_open(
    ctx: Ctx, sid: str, item: Annotated[int | None, Query(ge=0)] = None
) -> open_mode.OpenSession:
    session = svc(ctx).session(sid)
    return open_mode.focused(session, item) if item is not None else open_mode.preview(session)


@router.get("/open/{sid}/items", response_model=Page[open_mode.OpenItem])
def open_items(
    ctx: Ctx, sid: str, pg: Paging, kind: open_mode.ItemKind | None = None
) -> Page[open_mode.OpenItem]:
    """Stable paging over complete series, never a prefix of slices."""
    items = svc(ctx).session(sid).items
    return paginate([item for item in items if item.kind == kind] if kind else items, pg)


@router.delete("/open/{sid}", status_code=204)
def close_open(ctx: Ctx, sid: str) -> Response:
    source_open_session.close_open_session(ctx.source_operations, sid)
    ctx.open_sessions.drop(sid)
    return Response(status_code=204)


@router.get(
    "/open/{sid}/items/{n}/image",
    response_class=Response,
    responses=_VOLUME,
    summary="Open-mode volume bytes (NIfTI; NumPy converted into .scratch/)",
)
async def open_image(
    ctx: Ctx,
    sid: str,
    n: int,
    request: Request,
    axis_order: Literal["xyz", "zyx"] | None = None,
) -> Response:
    """NumPy without a decisive order → `ambiguous-axis-order`."""
    path, etag = await svc(ctx).volume(sid, n, axis_order)
    name = path.name if path.name != "volume.nii.gz" else f"open-{n}.nii.gz"
    return streaming.volume_response(path, etag, name, request)


@router.get("/open/{sid}/items/{n}/dicom-tags", response_model=dict[str, Any])
async def open_dicom_tags(ctx: Ctx, sid: str, n: int) -> dict[str, Any]:
    """Header info for a DICOM item: its first file's DICOM JSON, never PixelData."""
    return await svc(ctx).dicom_tags(sid, n)


@router.get(
    "/open/{sid}/items/{n}/preview",
    response_class=Response,
    responses=_PNG,
    summary="NumPy middle slice in one axis order (the Open dialog)",
)
async def open_preview(
    ctx: Ctx, sid: str, n: int, axis_order: Literal["xyz", "zyx"] = "xyz"
) -> Response:
    png = await svc(ctx).preview_png(sid, n, axis_order)
    return Response(png, media_type="image/png", headers={"Cache-Control": "no-cache"})


@router.post("/open/{sid}/items/{n}/attach", response_model=open_mode.OpenSession)
async def open_attach(ctx: Ctx, sid: str, n: int, body: PathBody) -> open_mode.OpenSession:
    """Attach a segmentation for item n from anywhere under ALLOWED_DATA_ROOTS, only if the
    geometry matches."""
    return await svc(ctx).attach(sid, n, body.path)


@router.post("/open/{sid}/items/{n}/save", response_model=Saved, status_code=201)
async def open_save(ctx: Ctx, sid: str, n: int, body: SaveBody) -> Saved:
    """Write the open volume as a new `.nii.gz` under ALLOWED_DERIVED_ROOTS, once."""
    return await svc(ctx).save(sid, n, body)
