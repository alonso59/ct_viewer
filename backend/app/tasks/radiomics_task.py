"""`radiomics.pyradiomics` behind the generic task endpoints.

The radiomics service stays the implementation; run records stay in `radiomics/runs/`.
This adapter maps task payloads to radiomics ones and back, and attaches the radiomics record
itself (`radiomics` field) so the UI reads the radiomics shapes through the task endpoints.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq
from pydantic import ValidationError

from app.core.errors import ValidationProblem
from app.core.fsio import (
    atomic_write_bytes,
    atomic_write_json,
    read_json,
    read_jsonl,
    write_jsonl_atomic,
)
from app.core.ids import new_ulid
from app.core.reviewer import Origin
from app.jobs.types import JobHandle, JobSpec
from app.radiomics import worker
from app.radiomics.models import (
    TERMINAL_RUN,
    EstimateRequest,
    RadiomicsSettings,
    RunDetail,
    RunRequest,
    RunSummary,
    Selection,
    SelectionFilter,
    ValidateRequest,
)
from app.radiomics.service import ERRORS, RadiomicsService
from app.tasks import protocol
from app.tasks.compute import require_cpu_profile
from app.tasks.models import (
    PreflightRequest,
    SettingsIssue,
    TaskEstimate,
    TaskItemError,
    TaskRef,
    TaskRunCounts,
    TaskRunDetail,
    TaskRunInput,
    TaskRunListItem,
    TaskRunOutput,
    TaskRunProgress,
    TaskRunRequest,
    TaskRunStarted,
    TaskSelection,
    TaskValidateResult,
)
from app.tasks.registry import RADIOMICS_TASK

VERSION = "1.0.0"  # app/radiomics/task.json
POLL_S = 0.5


def _settings(raw: dict[str, Any]) -> tuple[RadiomicsSettings | None, str | None]:
    """Task settings = RadiomicsSettings, or `{profile_hash}`."""
    phash = raw.get("profile_hash")
    body = {k: v for k, v in raw.items() if k not in ("profile_hash", "compute_profile")}
    try:
        settings = RadiomicsSettings.model_validate(body) if body or phash is None else None
    except ValidationError as exc:
        raise ValidationProblem(
            "Invalid radiomics settings",
            errors=[
                {"loc": ["body", "settings", *e["loc"]], "msg": e["msg"]} for e in exc.errors()
            ],
        ) from None
    return settings, phash if isinstance(phash, str) else None


def _selection(sel: TaskSelection) -> Selection:
    f = sel.filter
    return Selection(
        item_ids=sel.item_ids,
        filter=SelectionFilter(phase=f.phase, side=f.side, var=f.var) if f else None,
        scope=sel.scope,
        labels=sel.labels,
        seg_id=sel.seg_id,
    )


def _ref() -> TaskRef:
    return TaskRef(id=RADIOMICS_TASK, version=VERSION, manifest_hash="")


def _summary(r: RunSummary | RunDetail) -> TaskRunListItem:
    return TaskRunListItem(
        run_id=r.run_id,
        task=_ref(),
        name=r.name,
        status=r.status,
        created_at=r.created_at,
        started_at=r.started_at,
        finished_at=r.finished_at,
        reviewer=r.reviewer,
        origin=r.origin,
        job_id=r.job_id,
        execution=r.execution,
        counts=TaskRunCounts(
            items=r.counts.items, ok=r.counts.ok, failed=r.counts.failed, skipped=r.counts.skipped
        ),
    )


class RadiomicsTask(RadiomicsService):
    queue_dir: Path  # set by the task service: where the host runner finds scheduler jobs

    async def resume(self, pid: str, rid: str, *, accept_changes: bool = False) -> RunDetail:
        rec = self.runs.read(self.runs.run_dir(pid, rid))
        if rec.compute_profile:
            require_cpu_profile(self.workspace.root, self.queue_dir, rec.compute_profile)
        return await super().resume(pid, rid, accept_changes=accept_changes)

    async def _submit(
        self,
        pid: str,
        run_dir: Path,
        tasks: list[dict[str, Any]],
        accepted: list[str] | None = None,
    ) -> None:
        """A run with a compute profile is one scheduler job, published to the runner's queue."""
        rec = self.runs.read(run_dir)
        if not rec.compute_profile:
            await super()._submit(pid, run_dir, tasks, accepted)
            return
        require_cpu_profile(self.workspace.root, self.queue_dir, rec.compute_profile)
        job_id = new_ulid()
        job_dir = self.queue_dir / job_id
        job_dir.mkdir(parents=True)
        staged = [{**task, "run_dir": str(job_dir / "radiomics")} for task in tasks]
        write_jsonl_atomic(job_dir / worker.JOB_UNITS, staged)
        spec = {
            "job_id": job_id,
            "run_id": run_dir.name,
            "mode": "run",
            "task": {"id": RADIOMICS_TASK, "version": VERSION},
            "settings": {"compute_profile": rec.compute_profile},
            "project_id": pid,
            "output_dir": str(job_dir),
            "storage_paths": [str(run_dir)],
            "items": [
                {
                    "item_id": task["item"]["item_id"],
                    "image": {"path": str(task["image_path"])},
                    "masks": {"selected": {"path": str(task["mask_path"])}},
                }
                for task in staged
            ],
        }
        atomic_write_json(job_dir / "pending-job.json", spec)
        await self.runs.submit(pid, run_dir, self._follower(pid, run_dir, job_id, spec))
        await self._record_attempt(pid, run_dir, job_id, accepted)

    @staticmethod
    def _collect_parts(run_dir: Path, job_dir: Path) -> None:
        if not (job_dir / "radiomics").resolve().is_relative_to(job_dir.resolve()):
            raise ValueError("Invalid radiomics staging folder")
        for unit in read_jsonl(job_dir / worker.JOB_UNITS):
            key = str(unit["key"])
            if Path(key).name != key or key != worker.unit_key(
                unit["item"]["item_id"], unit["label"]
            ):
                raise ValueError("Invalid radiomics unit identity")
            part = worker.part_path(job_dir / "radiomics", key)
            if not part.exists():
                continue
            if (
                part.is_symlink()
                or not part.resolve().is_relative_to(job_dir.resolve())
                or part.resolve().parent != (job_dir / "radiomics" / worker.PARTS).resolve()
            ):
                raise ValueError("Invalid radiomics part path")
            table = pq.read_table(part)
            if not table.num_rows:
                raise ValueError("Radiomics part is empty")
            if not table.schema.equals(worker.FEATURE_SCHEMA, check_metadata=False):
                raise ValueError("Invalid radiomics part schema")
            identity = {
                "run_id": run_dir.name,
                "item_id": unit["item"]["item_id"],
                "label": unit["label"],
            }
            if any(row != identity for row in table.select(list(identity)).to_pylist()):
                raise ValueError("Radiomics part belongs to another unit")
            worker.read_diagnostics(part)
            target = worker.part_path(run_dir, key)
            data = part.read_bytes()
            if target.exists():
                if target.read_bytes() != data:
                    raise ValueError("A committed radiomics part changed")
            else:
                atomic_write_bytes(target, data)

    def _follower(
        self, pid: str, run_dir: Path, job_id: str, spec: dict[str, Any] | None
    ) -> JobSpec:
        """Follow the scheduler job of a run; `spec` is published first, None when it already is."""
        job_dir = self.queue_dir / job_id

        async def driver(h: JobHandle) -> None:
            if spec is not None:
                async with self.locks(pid):
                    if h.stopped or self.runs.read(run_dir).job_id != job_id:
                        return
                    protocol.write_job(job_dir, spec)
            h.set_total(len(read_jsonl(job_dir / worker.JOB_UNITS)))
            tail = protocol.Tail(job_dir / protocol.PROGRESS)
            lines: list[dict[str, Any]] = []
            cancel_sent = False
            while True:
                lines += tail.read()
                h.set_done(len(lines))
                if protocol.read_exit(job_dir) is not None and protocol.external_finished(job_dir):
                    break
                if self.runs.read(run_dir).job_id != job_id:
                    raise RuntimeError("Radiomics attempt was superseded")
                try:
                    status = read_json(job_dir / "scheduler.json")
                except (OSError, ValueError):
                    status = None
                if isinstance(status, dict):
                    async with self.locks(pid):
                        rec = self.runs.read(run_dir)
                        if rec.job_id == job_id and rec.execution != {"scheduler": status}:
                            rec.execution = {"scheduler": status}
                            self.runs.write(run_dir, rec)
                claimed = protocol.read_claim(job_dir) is not None
                if claimed and isinstance(status, dict) and status.get("state") == "RUNNING":
                    await self.runs.set_status(pid, run_dir, "running")
                if h.stopped:
                    if not cancel_sent:
                        protocol.request_cancel(job_dir)
                        cancel_sent = True
                    if not claimed:
                        break  # never claimed: the runner skips cancelled jobs
                await asyncio.sleep(POLL_S)
            lines += tail.read()
            h.set_done(len(lines))
            async with self.locks(pid):
                if self.runs.read(run_dir).job_id != job_id:
                    raise RuntimeError("Radiomics attempt was superseded")
                await asyncio.to_thread(self._collect_parts, run_dir, job_dir)
            known = {
                (row["item_id"], row["label"])
                for row in read_jsonl(run_dir / ERRORS)
                if row.get("kind") in ("failed", "skipped")
            }
            failed = [
                {**line, "error": line.get("message")}
                for line in lines
                if line.get("status") == "failed"
                and (line.get("item_id"), line.get("label")) not in known
            ]
            if failed:
                await self._record_failures(pid, run_dir, failed)
            try:
                final_status = read_json(job_dir / "scheduler.json")
            except (OSError, ValueError):
                final_status = None
            if isinstance(final_status, dict):
                async with self.locks(pid):
                    rec = self.runs.read(run_dir)
                    if rec.job_id == job_id:
                        rec.execution = {"scheduler": final_status}
                        self.runs.write(run_dir, rec)
            outcome = protocol.read_exit(job_dir) or {}
            if not h.stopped and (outcome.get("code") or protocol.read_result(job_dir) is None):
                detail = protocol.log_tail(job_dir)[-500:].strip()
                raise RuntimeError(
                    detail
                    or "The scheduler job ended without a result: "
                    + str(outcome.get("scheduler_state", "unknown"))
                )

        return JobSpec(
            project_id=pid,
            kind="radiomics",
            units=[],
            driver=driver,
            on_finish=self._on_finish(pid, run_dir),
            ref=run_dir.name,
            job_id=job_id,
            detach_on_shutdown=True,
        )

    async def recover(self, pid: str) -> None:
        """After a restart: follow again the scheduler jobs of runs that were still going."""
        for run_dir in self.runs.run_dirs(pid):
            rec = self.runs.read(run_dir)
            if (
                rec.compute_profile
                and rec.job_id
                and rec.status not in TERMINAL_RUN
                and self.runs.job(rec.job_id) is None
            ):
                job = self.queue_dir / rec.job_id
                if (job / protocol.JOB).is_file():
                    self.jobs.submit(self._follower(pid, run_dir, rec.job_id, None))
                elif (job / "pending-job.json").is_file():
                    spec = read_json(job / "pending-job.json")
                    if spec.get("run_id") != run_dir.name or spec.get("job_id") != rec.job_id:
                        raise ValueError("Invalid pending radiomics job identity")
                    self.jobs.submit(self._follower(pid, run_dir, rec.job_id, spec))

    def validate_task(
        self, raw: dict[str, Any], labels: list[int] | None = None, n_items: int | None = None
    ) -> TaskValidateResult:
        settings, _ = _settings(raw)
        req = ValidateRequest(
            settings=settings or RadiomicsSettings(), labels=labels, n_items=n_items
        )
        res = self.validate(req)
        return TaskValidateResult(
            ok=res.ok,
            issues=[
                SettingsIssue(loc=i.loc, msg=i.msg, rule=i.rule, severity=i.severity)
                for i in res.issues
            ],
            settings=res.settings.model_dump(mode="json") if res.settings else None,
            settings_hash=res.profile_hash,
            radiomics=res,
        )

    async def estimate_task(self, pid: str, req: PreflightRequest) -> TaskEstimate:
        settings, phash = _settings(req.settings)
        res = await self.estimate(
            pid,
            EstimateRequest(
                settings=settings, profile_hash=phash, selection=_selection(req.selection)
            ),
        )
        return TaskEstimate(
            n_units=res.n_units,
            n_skipped=res.n_skipped,
            seconds_per_item=res.time_per_item_s,
            estimated_total_s=res.estimated_total_s,
            basis="sample" if res.time_per_item_s is not None else "unknown",
            sample_item_ids=res.sample_item_ids,
            sample_errors=res.sample_errors,
            detail={"skipped_by": res.skipped_by} if res.skipped_by else {},
            radiomics=res,
        )

    async def start_task(
        self, pid: str, req: TaskRunRequest, reviewer: str | None, origin: Origin | None = None
    ) -> TaskRunStarted:
        settings, phash = _settings(req.settings)
        body = RunRequest(
            name=req.name,
            settings=settings,
            profile_hash=phash,
            selection=_selection(req.selection),
        )
        profile = req.settings.get("compute_profile")
        if profile:
            if not isinstance(profile, str):
                raise ValidationProblem("Invalid CPU compute profile")
            require_cpu_profile(self.workspace.root, self.queue_dir, profile)
        d = await self.start(pid, body, reviewer, origin, profile if profile else None)
        return TaskRunStarted(run_id=d.run_id, job_id=d.job_id, status=d.status)

    def has_run(self, pid: str, rid: str) -> bool:
        return self.runs.has(pid, rid)

    async def task_summaries(self, pid: str) -> list[TaskRunListItem]:
        return [_summary(r).model_copy(update={"radiomics": r}) for r in await self.list_runs(pid)]

    async def task_detail(self, pid: str, rid: str) -> TaskRunDetail:
        d = await self.get(pid, rid)
        return TaskRunDetail(
            **_summary(d).model_dump(exclude={"radiomics"}),
            runtime="builtin",
            settings=d.settings.model_dump(mode="json"),
            settings_hash=d.profile_hash,
            selection=TaskSelection(
                item_ids=d.selection.item_ids,
                scope=d.selection.scope,
                labels=d.selection.labels,
                seg_id=d.selection.seg_id,
            ),
            item_ids=d.selection.item_ids,
            inputs=[
                TaskRunInput(
                    item_id=i.item_id, image_fp=i.image_fp, seg_id=i.seg_id, mask_fp=i.mask_fp
                )
                for i in d.inputs
            ],
            versions={"engine": f"{d.engine.name} {d.engine.version}", **d.engine.deps},
            outputs=self.task_outputs(pid, rid),
            progress=(
                TaskRunProgress(
                    done=d.progress.done, total=d.progress.total, eta_s=d.progress.eta_s
                )
                if d.progress
                else None
            ),
            radiomics=d,
        )

    def task_errors(self, pid: str, rid: str) -> list[TaskItemError]:
        return [
            TaskItemError(
                item_id=e.item_id,
                status="skipped" if e.kind == "skipped" else "failed",
                message=f"label {e.label}: {e.error}" + (f" ({e.code})" if e.code else ""),
                radiomics=e,
            )
            for e in self.errors(pid, rid)
        ]

    def task_outputs(self, pid: str, rid: str) -> list[TaskRunOutput]:
        return [
            TaskRunOutput(
                kind="features",
                ref=f"radiomics/runs/{rid}/features.parquet",
                detail=f"/api/v1/projects/{pid}/radiomics/runs/{rid}/features",
            )
        ]
