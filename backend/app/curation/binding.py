"""Server stamps that tie a decision to the content that was judged.

They live in the event's free-form `context`, so releases that predate them keep them when they
rewrite a project. A client never supplies them: its values for these keys are dropped.
"""

from __future__ import annotations

import asyncio
import hashlib
from collections import OrderedDict
from pathlib import Path
from typing import Any, Final, Literal

from app.core.errors import Problem
from app.core.paths import PathResolver, open_source
from app.ingest.models import Item, VolumeRef
from app.projects.models import SegmentationSet

ActorKind = Literal["human", "agent", "system"]
SERVER_KEYS: Final = frozenset({"image_fp", "mask_fp", "phase", "import_id", "bind", "actor"})
_CACHE_MAX: Final = 4096
_sha_cache: OrderedDict[tuple[str, int, int, int], str] = OrderedDict()


def actor_kind(sec_fetch_site: str | None, client: str | None) -> ActorKind:
    """Advisory, like the reviewer name: `human` only for a browser request whose client did not
    declare automation. A script or agent calling the API directly is never counted as human."""
    declared = (client or "").strip().lower()
    if declared == "agent":
        return "agent"
    if declared in {"script", "system"} or not sec_fetch_site:
        return "system"
    return "human"


def revision(seg: SegmentationSet | None, item: Item) -> str | None:
    """The import or run that produced the set's current content; changes on every re-import."""
    if seg is None:
        return None
    if seg.artifact_id:
        return seg.artifact_id
    if seg.producer is not None:
        return seg.producer.run_id
    return item.import_id if seg.kind == "imported" else None


def _sha256(path: Path) -> str | None:
    """Full digest of one file, cached by identity and modification; a folder set has none."""
    if path.is_dir():
        return None
    st = path.stat()
    key = (str(path), st.st_size, st.st_mtime_ns, st.st_ino)
    if (hit := _sha_cache.get(key)) is not None:
        _sha_cache.move_to_end(key)
        return hit
    h = hashlib.sha256()
    with open_source(path) as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    _sha_cache[key] = digest = h.hexdigest()
    while len(_sha_cache) > _CACHE_MAX:
        _sha_cache.popitem(last=False)
    return digest


async def _mask_sha256(vol: VolumeRef, resolver: PathResolver) -> str | None:
    if vol.sha256:
        return vol.sha256
    try:
        return await asyncio.to_thread(_sha256, resolver.resolve(vol.ref))
    except (Problem, OSError):
        return None  # unreadable now: the quick fingerprint still records what was seen


async def stamps(
    item: Item,
    seg_id: str | None,
    seg: SegmentationSet | None,
    resolver: PathResolver,
    actor: ActorKind,
) -> dict[str, Any]:
    """`mask_fp` and `bind` describe the decided set (`seg_id`), not the item's default mask.

    The image digest is taken only from the hash index (full image hashing is not on by
    default); the mask digest is computed when missing, masks being small.
    """
    mask = item.masks.get(seg_id) if seg_id else None
    out: dict[str, Any] = {
        "image_fp": item.image.fp if item.image else None,
        "mask_fp": mask.fp if mask else None,
        "phase": item.phase.canonical,
        "import_id": item.import_id,
        "actor": actor,
    }
    bind: dict[str, Any] = {"image_sha256": item.image.sha256 if item.image else None}
    if seg_id:
        bind["seg_artifact_id"] = revision(seg, item)
        bind["mask_sha256"] = await _mask_sha256(mask, resolver) if mask else None
    out["bind"] = bind
    return out


Binding = Literal["current", "earlier-content", "legacy-unverified"]


def classify(
    context: dict[str, Any], seg_key: str, item: Item | None, seg: SegmentationSet | None
) -> Binding:
    """A read rule, never a rewrite: whether a mask decision still refers to today's content.

    `legacy-unverified`: written before decisions were bound, so what was judged cannot be
    proven. `earlier-content`: the set was re-imported or re-run since, or its mask changed.
    """
    bind = context.get("bind")
    if not isinstance(bind, dict) or "seg_artifact_id" not in bind:
        return "legacy-unverified"
    mask = item.masks.get(seg_key) if item is not None else None
    if item is None or mask is None or bind["seg_artifact_id"] != revision(seg, item):
        return "earlier-content"
    return "current" if context.get("mask_fp") == mask.fp else "earlier-content"
