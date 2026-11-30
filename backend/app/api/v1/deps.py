from __future__ import annotations

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Header, Request

from app.context import AppContext
from app.core.errors import NotFound


def get_ctx(request: Request) -> AppContext:
    ctx: AppContext = request.app.state.ctx
    return ctx


Ctx = Annotated[AppContext, Depends(get_ctx)]
Reviewer = Annotated[str | None, Header(alias="X-Reviewer")]


def plugin_owned(plugin_id: str) -> Callable[[Request], None]:
    """Router dependency: every route of an extension's router answers 404 while its plugin is
    not loaded, so its URLs stay stable and never fail with a server error."""

    def require(request: Request) -> None:
        if plugin_id not in get_ctx(request).plugins.plugins:
            raise NotFound(f"Plugin {plugin_id!r} is not installed on this server")

    return require
