"""Patient folder names stay out of API responses; they live only in the stored records.

One route class for the routers that return source operations and task runs, so no single
route can forget the rule. Services keep the names: batches and resumes need them.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Coroutine
from typing import Any

from fastapi import Request, Response
from fastapi.routing import APIRoute


def _strip(value: Any, parent: str = "") -> tuple[Any, bool]:
    """Drops `settings.patient_folders` and an operation's `folders` list; a task manifest's
    settings schema, which only declares the field, is left alone."""
    if isinstance(value, list):
        pairs = [_strip(v, parent) for v in value]
        return [v for v, _ in pairs], any(c for _, c in pairs)
    if not isinstance(value, dict):
        return value, False
    out: dict[str, Any] = {}
    changed = False
    for key, item in value.items():
        if (key == "patient_folders" and parent == "settings") or (
            key == "folders" and "operation_id" in value
        ):
            changed = True
            continue
        out[key], child = _strip(item, key)
        changed = changed or child
    return out, changed


class FolderRedactingRoute(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def redacting(request: Request) -> Response:
            response = await handler(request)
            body = getattr(response, "body", None)  # a streaming response has none
            if response.media_type != "application/json" or not body:
                return response
            data, changed = _strip(json.loads(bytes(body)))
            if not changed:
                return response
            headers = {k: v for k, v in response.headers.items() if k.lower() != "content-length"}
            return Response(
                json.dumps(data, separators=(",", ":")).encode(),
                status_code=response.status_code,
                headers=headers,
                media_type=response.media_type,
                background=response.background,
            )

        return redacting
