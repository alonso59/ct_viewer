"""Tasks and task runs. `radiomics.pyradiomics` is served by the radiomics service behind the
same endpoints, its radiomics records attached as `radiomics`."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.v1.deps import Ctx, Reviewer, require_enabled
from app.api.v1.folder_redaction import FolderRedactingRoute
from app.context import AppContext
from app.tasks import dry_run
from app.tasks.dry_run import EstimateProgress
from app.tasks.models import (
    PreflightRequest,
    PreflightResult,
    RunAttemptControl,
    RunResume,
    TaskEstimate,
    TaskInfo,
    TaskItemError,
    TaskList,
    TaskRunDetail,
    TaskRunListItem,
    TaskRunOutput,
    TaskRunRequest,
    TaskRunStarted,
    TaskValidateRequest,
    TaskValidateResult,
)
from app.tasks.service import TaskService
from app.tasks.workspace_runs import (
    WorkspaceEstimateRequest,
    WorkspaceRun,
    WorkspaceRunRequest,
    WorkspaceTasks,
)

router = APIRouter(tags=["tasks"], route_class=FolderRedactingRoute)
# names a dry run so `GET /task-estimates/{id}` can report its progress while it runs
ProgressId = Annotated[str | None, Query(max_length=64)]


def svc(ctx: AppContext) -> TaskService:
    return TaskService(
        ctx.settings, ctx.registry, ctx.workspace, ctx.index, ctx.jobs, ctx.bus, ctx.locks
    )


@router.get("/tasks", response_model=TaskList)
def list_tasks(ctx: Ctx) -> TaskList:
    return svc(ctx).list_tasks()


@router.get("/tasks/{tid}", response_model=TaskInfo)
def get_task(ctx: Ctx, tid: str) -> TaskInfo:
    return svc(ctx).get(tid)


@router.post("/tasks/{tid}/validate", response_model=TaskValidateResult)
def validate_task(ctx: Ctx, tid: str, body: TaskValidateRequest) -> TaskValidateResult:
    return svc(ctx).validate(tid, body.settings, body.labels, body.n_items)


@router.post("/projects/{pid}/tasks/{tid}/preflight", response_model=PreflightResult)
async def preflight(ctx: Ctx, pid: str, tid: str, body: PreflightRequest) -> PreflightResult:
    return await svc(ctx).preflight(pid, tid, body)


@router.post("/projects/{pid}/tasks/{tid}/estimate", response_model=TaskEstimate)
async def estimate(
    ctx: Ctx, pid: str, tid: str, body: PreflightRequest, progress_id: ProgressId = None
) -> TaskEstimate:
    return await svc(ctx).estimate(pid, tid, body, progress_id)


@router.post("/projects/{pid}/task-runs", response_model=TaskRunStarted, status_code=202)
async def start_run(
    ctx: Ctx, pid: str, body: TaskRunRequest, x_reviewer: Reviewer = None
) -> TaskRunStarted:
    require_enabled(ctx, pid, body.task_id)
    return await svc(ctx).start(pid, body, x_reviewer)


@router.get("/projects/{pid}/task-runs", response_model=list[TaskRunListItem])
async def list_runs(
    ctx: Ctx, pid: str, task: str | None = None, archived: bool = False
) -> list[TaskRunListItem]:
    """`archived=true` lists the archived runs instead."""
    return await svc(ctx).list_runs(pid, task, archived=archived)


@router.get("/projects/{pid}/task-runs/{rid}", response_model=TaskRunDetail)
async def get_run(ctx: Ctx, pid: str, rid: str) -> TaskRunDetail:
    return await svc(ctx).get_run(pid, rid)


@router.post("/projects/{pid}/task-runs/{rid}/register-converted", response_model=TaskRunDetail)
async def register_converted(ctx: Ctx, pid: str, rid: str) -> TaskRunDetail:
    """A DICOM run that ended `completed_with_errors`: import its converted series (DCM-34)."""
    return await svc(ctx).register_converted(pid, rid)


@router.post("/projects/{pid}/task-runs/{rid}/cancel", response_model=TaskRunDetail)
async def cancel_run(
    ctx: Ctx, pid: str, rid: str, body: RunAttemptControl | None = None
) -> TaskRunDetail:
    return await svc(ctx).cancel(pid, rid, expected_attempt=body.expected_attempt if body else None)


@router.post("/projects/{pid}/task-runs/{rid}/pause", response_model=TaskRunDetail)
async def pause_run(ctx: Ctx, pid: str, rid: str) -> TaskRunDetail:
    """Supervised runs: idempotent; `pausing` until cleanup is verified."""
    return await svc(ctx).pause(pid, rid)


@router.post("/projects/{pid}/task-runs/{rid}/archive", response_model=TaskRunDetail)
async def archive_run(ctx: Ctx, pid: str, rid: str) -> TaskRunDetail:
    """Supervised runs: 409 while active or cleanup is pending."""
    return await svc(ctx).archive(pid, rid)


@router.post(
    "/projects/{pid}/task-runs/{rid}/resume", response_model=TaskRunStarted, status_code=202
)
async def resume_run(ctx: Ctx, pid: str, rid: str, body: RunResume | None = None) -> TaskRunStarted:
    """409 when the task code, manifest or app release changed since the last attempt, unless
    `accept_changes`."""
    body = body or RunResume()
    return await svc(ctx).resume(
        pid, rid, expected_attempt=body.expected_attempt, accept_changes=body.accept_changes
    )


@router.post(
    "/projects/{pid}/task-runs/{rid}/retry-failed", response_model=TaskRunStarted, status_code=202
)
async def retry_failed_run(ctx: Ctx, pid: str, rid: str, body: RunResume) -> TaskRunStarted:
    return await svc(ctx).resume(
        pid,
        rid,
        expected_attempt=body.expected_attempt,
        failed_only=True,
        accept_changes=body.accept_changes,
    )


@router.get("/projects/{pid}/task-runs/{rid}/errors", response_model=list[TaskItemError])
def run_errors(ctx: Ctx, pid: str, rid: str) -> list[TaskItemError]:
    return svc(ctx).errors(pid, rid)


@router.get("/projects/{pid}/task-runs/{rid}/outputs", response_model=list[TaskRunOutput])
def run_outputs(ctx: Ctx, pid: str, rid: str) -> list[TaskRunOutput]:
    return svc(ctx).outputs(pid, rid)


def wsvc(ctx: AppContext) -> WorkspaceTasks:
    return ctx.source_operations.workspace_tasks


@router.post("/tasks/{tid}/estimate", response_model=TaskEstimate)
async def workspace_estimate(
    ctx: Ctx, tid: str, body: WorkspaceEstimateRequest, progress_id: ProgressId = None
) -> TaskEstimate:
    """The converter's dry run without a project."""
    return await wsvc(ctx).estimate(tid, body, progress_id)


@router.get("/task-estimates/{eid}", response_model=EstimateProgress)
def estimate_progress(ctx: Ctx, eid: str) -> EstimateProgress:
    """Where a dry run started with `progress_id=eid` is; 404 once it has returned."""
    return dry_run.progress(ctx.settings.workspace_root, eid)


@router.post("/task-estimates/{eid}/cancel", status_code=204)
def cancel_estimate(ctx: Ctx, eid: str) -> None:
    dry_run.cancel(ctx.settings.workspace_root, eid)


@router.post("/task-runs", response_model=TaskRunStarted, status_code=202)
async def start_workspace_run(
    ctx: Ctx, body: WorkspaceRunRequest, x_reviewer: Reviewer = None
) -> TaskRunStarted:
    return await wsvc(ctx).start(body, reviewer=x_reviewer)


@router.get("/task-runs", response_model=list[WorkspaceRun])
async def list_workspace_runs(ctx: Ctx) -> list[WorkspaceRun]:
    return wsvc(ctx).list()


@router.get("/task-runs/{rid}", response_model=WorkspaceRun)
async def get_workspace_run(ctx: Ctx, rid: str) -> WorkspaceRun:
    return wsvc(ctx).get(rid)


@router.post("/task-runs/{rid}/cancel", response_model=WorkspaceRun)
async def cancel_workspace_run(
    ctx: Ctx, rid: str, body: RunAttemptControl | None = None
) -> WorkspaceRun:
    return await wsvc(ctx).cancel(rid, expected_attempt=body.expected_attempt if body else None)


@router.post("/task-runs/{rid}/resume", response_model=TaskRunStarted, status_code=202)
async def resume_workspace_run(
    ctx: Ctx, rid: str, body: RunAttemptControl | None = None
) -> TaskRunStarted:
    return await wsvc(ctx).resume(rid, expected_attempt=body.expected_attempt if body else None)


@router.post("/task-runs/{rid}/retry-failed", response_model=TaskRunStarted, status_code=202)
async def retry_failed_workspace_run(ctx: Ctx, rid: str, body: RunAttemptControl) -> TaskRunStarted:
    return await wsvc(ctx).resume(rid, expected_attempt=body.expected_attempt, failed_only=True)
