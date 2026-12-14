from fastapi import APIRouter, Depends

from app.api.v1 import (
    annotations,
    cases,
    cohort,
    compute,
    ctflow,
    curation,
    dashboard,
    events,
    exports,
    fs,
    health,
    imports,
    items,
    jobs,
    labeling,
    logs,
    mesh,
    phase,
    plugins,
    projects,
    radiomics,
    recycle_bin,
    segmentations,
    source_batches,
    source_operations,
    sources,
    storage,
    tables,
    tasks,
    variables,
    view,
    voi,
    volumes,
)
from app.api.v1.deps import EXTENSION_ROUTERS, plugin_owned

# Routers owned by an extension plugin; every other router is core.
OWNERS = {radiomics: "radiomics", dashboard: "dashboard", voi: "voi"}
assert set(OWNERS.values()) == EXTENSION_ROUTERS

router = APIRouter()
for _module in (
    health, projects, fs, sources, source_operations, source_batches, imports, variables, cases,
    cohort, items, recycle_bin, volumes, segmentations, curation, phase, annotations, exports,
    radiomics, tasks, plugins, labeling, dashboard, tables, jobs, logs, ctflow, events, view, mesh,
    voi, compute, storage,
):  # fmt: skip
    owner = OWNERS.get(_module)
    guard = [Depends(plugin_owned(owner))] if owner else []
    router.include_router(_module.router, dependencies=guard)
