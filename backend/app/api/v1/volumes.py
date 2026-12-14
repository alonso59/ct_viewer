from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Request, Response

from app.api.v1.deps import Ctx
from app.context import AppContext
from app.core.cache_budget import touch
from app.core.errors import NotFound, SourceMissing, ValidationProblem
from app.imaging import maskset, npy_convert, streaming, thumbnails
from app.imaging.fingerprint import quick_fingerprint

router = APIRouter(tags=["volumes"])

_VOLUME_RESPONSES: dict[int | str, dict[str, Any]] = {
    200: {"content": {streaming.VOLUME_MEDIA_TYPE: {}}, "description": "Volume bytes"},
    206: {"description": "Partial content (HTTP Range)"},
    304: {"description": "Not modified (If-None-Match)"},
}
_THUMB_RESPONSES: dict[int | str, dict[str, Any]] = {
    200: {"content": {streaming.WEBP_MEDIA_TYPE: {}}, "description": "WebP thumbnail"},
    304: {"description": "Not modified (If-None-Match)"},
}


async def composed_mask(
    ctx: AppContext,
    pid: str,
    folder: Path,
    labels: dict[str, int],
    removed: list[int] | None = None,
) -> tuple[Path, str]:
    """A mask set's cached label map and its content key (the ETag)."""
    project_dir = ctx.workspace.project_dir(pid)
    try:
        fp = await asyncio.to_thread(quick_fingerprint, folder)
    except ValueError as exc:
        raise ValidationProblem(f"Cannot read mask set: {exc}") from None
    dst = maskset.cache_path(project_dir, fp, labels, removed)
    cached = dst.is_file()
    path = await maskset.ensure_composed(ctx.jobs, project_dir, folder, fp, labels, removed)
    if not cached:
        ctx.cache_budget.request()
    return path, dst.name.removesuffix(".nii.gz")


async def local_volume(
    ctx: AppContext,
    pid: str,
    iid: str,
    kind: Literal["image", "mask"],
    seg: str | None = None,
) -> tuple[Path, str, str]:
    """A NIfTI file for an item's image or mask: `(path, content key, download name)`.

    Mask sets are composed, `.npy` converted and removed labels filtered, all cached.
    """
    item = ctx.index.get_item(pid, iid)
    removed: list[int] = []
    if kind == "image":
        vol = item.image
        if vol is None:
            raise NotFound("item has no image")
    else:
        cfg = ctx.workspace.get(pid)
        seg_id = seg or cfg.default_seg
        segmentation = cfg.segmentation(seg_id)
        if segmentation is None:
            raise NotFound(f"Segmentation set {seg_id!r} is removed or unknown")
        removed = segmentation.removed_labels
        vol = item.masks.get(seg_id)
        if vol is None:
            raise NotFound(f"item has no mask in segmentation set {seg_id!r}")
    path = ctx.workspace.resolver(pid).resolve(vol.ref)
    if vol.format == "nifti_dir" and vol.labels and path.is_dir():  # a mask set
        name = f"{path.name}.nii.gz"
        path, etag = await composed_mask(ctx, pid, path, vol.labels, removed)
        return path, etag, name
    if not path.is_file():
        raise SourceMissing(f"{kind} file is missing")
    fp = await asyncio.to_thread(quick_fingerprint, path)
    name = path.name
    if vol.format == "npy":
        name = npy_convert.nifti_name(name)
        spacing = item.geometry.spacing if item.geometry is not None else [1.0, 1.0, 1.0]
        order = npy_convert.axis_order_of(item.extra.get("axis_order")) or "xyz"
        dst = npy_convert.cache_path(ctx.workspace.project_dir(pid), fp, order)
        cached = dst.is_file()
        path = await npy_convert.ensure_nifti(ctx.jobs, path, dst, spacing, order)
        if not cached:
            ctx.cache_budget.request()
    if removed:
        if vol.format == "npy":
            fp = await asyncio.to_thread(quick_fingerprint, path)
        project_dir = ctx.workspace.project_dir(pid)
        cached = maskset.filtered_path(project_dir, fp, removed).is_file()
        path = await maskset.ensure_filtered(ctx.jobs, project_dir, path, fp, removed)
        fp = path.name.removesuffix(".nii.gz")
        if name.lower().endswith(".nii"):
            name += ".gz"
        if not cached:
            ctx.cache_budget.request()
    return path, fp, name


async def _serve(
    ctx: AppContext,
    pid: str,
    iid: str,
    kind: Literal["image", "mask"],
    request: Request,
    seg: str | None = None,
) -> Response:
    path, etag, name = await local_volume(ctx, pid, iid, kind, seg)
    if streaming.is_not_modified(request, etag):
        return streaming.not_modified(streaming.quote_etag(etag))
    return streaming.volume_response(path, etag, name, request)


@router.get(
    "/projects/{pid}/items/{iid}/image",
    response_class=Response,
    responses=_VOLUME_RESPONSES,
    summary="Image bytes (Range, ETag)",
)
async def get_image(pid: str, iid: str, request: Request, ctx: Ctx) -> Response:
    return await _serve(ctx, pid, iid, "image", request)


@router.head("/projects/{pid}/items/{iid}/image", include_in_schema=False)
async def head_image(pid: str, iid: str, request: Request, ctx: Ctx) -> Response:
    return await _serve(ctx, pid, iid, "image", request)


@router.get(
    "/projects/{pid}/items/{iid}/mask",
    response_class=Response,
    responses=_VOLUME_RESPONSES,
    summary="Mask bytes of one segmentation set (Range, ETag; default `default_seg`)",
)
async def get_mask(
    pid: str, iid: str, request: Request, ctx: Ctx, seg: str | None = None
) -> Response:
    return await _serve(ctx, pid, iid, "mask", request, seg)


@router.head("/projects/{pid}/items/{iid}/mask", include_in_schema=False)
async def head_mask(
    pid: str, iid: str, request: Request, ctx: Ctx, seg: str | None = None
) -> Response:
    return await _serve(ctx, pid, iid, "mask", request, seg)


@router.get(
    "/projects/{pid}/items/{iid}/thumbnail",
    response_class=Response,
    responses=_THUMB_RESPONSES,
    summary="WebP thumbnail (404 until generated)",
)
async def get_thumbnail(pid: str, iid: str, request: Request, ctx: Ctx) -> Response:
    item = ctx.index.get_item(pid, iid)
    if item.image is None or item.image.fp is None:
        raise NotFound("thumbnail not generated")
    cfg = ctx.workspace.get(pid)
    ww, wl = cfg.display.ct_window()
    colors = {e.value: thumbnails.hex_to_rgb(e.color) for e in cfg.label_map}
    key = thumbnails.thumb_key(item, ww, wl, colors)
    path = thumbnails.thumb_path(ctx.workspace.project_dir(pid), key)
    if not path.is_file():
        # evicted by CACHE_MAX_GB, never made, or its mask, window or colours changed:
        # the next thumbnail pass renders it
        await thumbnails.regenerate_soon(ctx.workspace, ctx.index, ctx.jobs, pid)
        raise NotFound("thumbnail not generated")
    touch(path)  # LRU use
    return streaming.webp_response(path, key, request)
