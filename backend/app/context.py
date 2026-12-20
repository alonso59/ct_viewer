"""Service container built in the lifespan and exposed to routers via `api.v1.deps`."""

from __future__ import annotations

from dataclasses import dataclass, field

from app.config import Settings
from app.core.cache_budget import PROJECT_POOLS, CacheBudget, Pool, workspace_pools
from app.core.errors import Problem
from app.core.locks import FileLock, ProjectLocks
from app.core.paths import PathGuard
from app.ctflow.runs import ScriptRuns
from app.ctflow.service import Console
from app.ctflow.sessions import Sessions
from app.events.bus import EventBus
from app.ingest.service import IndexHook
from app.ingest.store import IndexStore
from app.jobs.manager import JobManager
from app.plugins.registry import PluginRegistry, build_plugins
from app.projects.backups import Backups
from app.projects.service import Workspace
from app.projects.storage import Storage
from app.sources.open import OpenSessions
from app.tasks.registry import Registry, build_registry
from app.tasks.service import TaskService
from app.tasks.source_batches import SourceBatches
from app.tasks.source_operations import SourceOperations
from app.tasks.workspace_runs import WorkspaceTasks


@dataclass
class AppContext:
    settings: Settings
    guard: PathGuard
    locks: ProjectLocks
    bus: EventBus
    jobs: JobManager
    workspace: Workspace
    index: IndexStore
    server_lock: FileLock
    storage: Storage
    backups: Backups
    registry: Registry
    plugins: PluginRegistry
    source_operations: SourceOperations
    source_batches: SourceBatches
    # CACHE_MAX_GB: one LRU budget over Open scratch and every project `cache/`
    cache_budget: CacheBudget
    ctflow_runs: ScriptRuns
    # script runs execute through it: building it wires `ctflow_runs.console`
    console: Console
    open_sessions: OpenSessions = field(default_factory=OpenSessions)
    ctflow_sessions: Sessions = field(default_factory=Sessions)
    # Called with project_id after a successful index rebuild (e.g. thumbnails).
    after_index: list[IndexHook] = field(default_factory=list)


def build_context(settings: Settings, *, inline_jobs: bool = False) -> AppContext:
    guard = PathGuard(settings.readable_roots)
    derived_guard = PathGuard(settings.derived_roots, name="ALLOWED_DERIVED_ROOTS", strict=True)
    locks = ProjectLocks()
    bus = EventBus()
    storage = Storage(settings.workspace_root, guard, derived_guard)
    plugins = build_plugins(settings.builtin_plugins_root)
    workspace = Workspace(settings, guard, locks, derived_guard, storage, packs=plugins.packs)
    jobs = JobManager(bus, settings.job_workers, inline=inline_jobs)
    index = IndexStore(
        workspace.project_dir,
        settings.project_cache_max,
        default_seg=lambda pid: workspace.get(pid).default_seg,
        phase_vocabulary=lambda pid: workspace.get(pid).phase_vocabulary,
    )
    registry = build_registry(
        settings.builtin_plugins_root, settings.plugins_root, plugins.task_owner()
    )
    tasks = TaskService(settings, registry, workspace, index, jobs, bus, locks)
    source_operations = SourceOperations(
        settings,
        guard,
        jobs,
        workspace,
        locks,
        tasks,
        WorkspaceTasks(
            settings, registry, guard, jobs, plugins.task_owner(), tasks.phase_runs, locks
        ),
    )
    source_batches = SourceBatches(settings, guard, jobs, locks, source_operations)
    ctflow_runs = ScriptRuns(settings, jobs, locks)
    return AppContext(
        settings=settings,
        guard=guard,
        locks=locks,
        bus=bus,
        jobs=jobs,
        workspace=workspace,
        index=index,
        server_lock=FileLock(settings.workspace_root / ".server.lock"),
        storage=storage,
        backups=Backups(settings.workspace_root, settings.backup_max_mb, settings.backup_total_mb),
        registry=registry,
        plugins=plugins,
        source_operations=source_operations,
        source_batches=source_batches,
        ctflow_runs=ctflow_runs,
        console=Console(source_operations, ctflow_runs, source_batches),
        cache_budget=CacheBudget(
            lambda: [
                *workspace_pools(settings.workspace_root, workspace.projects_dir),
                *_dataset_pools(workspace),
            ],
            settings.cache_max_gb,
        ),
    )


def _dataset_pools(workspace: Workspace) -> list[Pool]:
    """The cache pools of active dataset projects, whose folders live outside `projects/`."""
    pools: list[Pool] = []
    for e in workspace.entries():
        if e.archived or not e.dataset_root:
            continue
        try:
            folder = workspace.folder(e.project_id)
        except (Problem, OSError, ValueError):
            continue  # unreadable: left out, as in the project list
        pools += [Pool(folder / "cache" / name, "file") for name in PROJECT_POOLS]
    return pools
