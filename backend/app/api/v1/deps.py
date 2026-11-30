from __future__ import annotations

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Header, Request

from app.context import AppContext
from app.core.errors import NotFound, PluginDisabled, ValidationProblem
from app.projects.models import ProjectPatch


def get_ctx(request: Request) -> AppContext:
    ctx: AppContext = request.app.state.ctx
    return ctx


Ctx = Annotated[AppContext, Depends(get_ctx)]
Reviewer = Annotated[str | None, Header(alias="X-Reviewer")]


def plugin_owned(plugin_id: str) -> Callable[[Request], None]:
    """Router dependency: every route of an extension's router answers 404 while its plugin is
    not loaded, so its URLs stay stable and never fail with a server error."""

    def require(request: Request) -> None:
        ctx = get_ctx(request)
        if plugin_id not in ctx.plugins.plugins:
            raise NotFound(f"Plugin {plugin_id!r} is not installed on this server")
        pid = request.path_params.get("pid")
        if pid and plugin_id in ctx.workspace.get(pid).disabled_plugins:
            raise NotFound(f"Plugin {plugin_id!r} is switched off in this project")

    return require


# Extensions whose routers belong to them (the core gates them per plugin)
EXTENSION_ROUTERS = frozenset({"radiomics", "dashboard", "voi"})


def switchable(ctx: AppContext) -> set[str]:
    """Plugins a project may switch off: the extensions (tasks or own routes), never the core
    review plugins or a study pack."""
    loaded = ctx.plugins.plugins.values()
    return {m.id for m in loaded if m.contributes.tasks or m.id in EXTENSION_ROUTERS}


def check_plugin_patch(ctx: AppContext, patch: ProjectPatch) -> None:
    """Settings fit each plugin's schema; only extensions are switched off."""
    errors: list[dict[str, object]] = []
    for plugin_id, values in (patch.plugin_settings or {}).items():
        m = ctx.plugins.plugins.get(plugin_id)
        conf = m.contributes.configuration if m else None
        problems = conf.check(values) if conf else [f"{plugin_id!r} has no settings"]
        errors += [{"loc": ["body", "plugin_settings", plugin_id], "msg": msg} for msg in problems]
    allowed = switchable(ctx)
    for plugin_id in patch.disabled_plugins or []:
        if plugin_id not in allowed:
            msg = f"{plugin_id!r} cannot be switched off"
            errors.append({"loc": ["body", "disabled_plugins"], "msg": msg})
    if errors:
        raise ValidationProblem("Invalid plugin settings", errors=errors)


def require_enabled(ctx: AppContext, pid: str, task_id: str) -> None:
    """A task of a plugin switched off in this project is refused."""
    owner = ctx.plugins.task_owner().get(task_id)
    if owner and owner in ctx.workspace.get(pid).disabled_plugins:
        raise PluginDisabled(
            f"{owner!r} is switched off in this project; switch it on in its details",
            actions=["plugin_details:" + owner],
        )
