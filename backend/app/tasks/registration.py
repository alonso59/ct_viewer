"""Task outputs and their registration: masks → a segmentation set, volumes → the
derived ledger, identity / annotations / metadata → an import.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import time
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from app.core.errors import JobConflict
from app.core.fsio import append_jsonl, atomic_write_json, iter_jsonl, read_json, write_jsonl_atomic
from app.core.ids import utc_now
from app.core.paths import is_within, realpath
from app.imaging.fingerprint import quick_fingerprint
from app.jobs.types import JobInfo
from app.projects.labels import match_labels
from app.projects.models import LabelEntry, SegmentationSet, SegProducer
from app.sources import identity as identity_store
from app.tables.service import store_task_table
from app.tasks.dicom_execution import attempt_cleaned
from app.tasks.dicom_timings import record_stage
from app.tasks.dry_run import DICOM_CONVERT
from app.tasks.estimate import EstimateBase
from app.tasks.models import TaskRunOutput, TaskRunRecord
from app.tasks.records import ANNOTATIONS, LEDGER, Live, default_seg_id, sha256_file
from app.variables.service import VariableService


class _RegistrationCancelled(Exception):
    """A durable cancellation fences subsequent metadata dispatch."""


class RegistrationBase(EstimateBase):
    """Validates and registers what a run wrote."""

    async def _finalize_dicom(self, live: Live, result: dict[str, Any]) -> None:
        """Replay metadata finalization only after proof that the native writer stopped."""
        async with self.locks(f"_dicom_registration:{live.pid}:{live.rid}"):
            record = self.runs.read(live.run_dir)
            path = live.run_dir / "registration.json"
            identity = {
                "version": 1,
                "job_id": record.job_id,
                "attempt": record.attempts,
                "result_sha256": hashlib.sha256(
                    json.dumps(result, sort_keys=True).encode()
                ).hexdigest(),
            }
            previous = read_json(path) if path.exists() else None
            if previous is not None:
                if not isinstance(previous, dict) or previous.get("status") not in {
                    "pending",
                    "completed",
                    "failed",
                    "cancelled",
                }:
                    raise JobConflict("Conversion registration checkpoint is corrupt")
                # a partial registration (converted series only) yields to a later attempt
                superseded = bool(previous.get("partial")) and (
                    previous.get("attempt", 0) < record.attempts
                )
                changed = any(previous.get(key) != value for key, value in identity.items())
                if not superseded and changed:
                    raise JobConflict(
                        "Conversion registration attempt/result changed; review before recovery"
                    )
                if (
                    not superseded
                    and previous.get("status") == "completed"
                    and previous.get("index_verified") is True
                ):
                    await self._clear_registration_error(live)
                    return
            partial = record.status == "completed_with_errors" and (record.execution or {}).get(
                "register_converted"
            )
            if (record.status != "completed" and not partial) or not attempt_cleaned(
                live.job_dir, record.attempts
            ):
                raise JobConflict(
                    "Conversion registration requires completed work and verified cleanup"
                )
            atomic_write_json(path, {**identity, "status": "pending", "partial": bool(partial)})
            started = time.monotonic()
            try:
                async with self.locks(live.pid):
                    record = self.runs.read(live.run_dir)
                    self._check_registration_active(live)
                    record.execution = {**(record.execution or {}), "registration_pending": True}
                    if record.error and record.error.startswith("output registration:"):
                        record.error = None
                    self.runs.write(live.run_dir, record)
                    self.phase_runs.finish(live.pid, record, live.job_dir, result)
                await self._verify_committed_artifacts(live, record)
                await self._register_tabular(live, result)
                await self._await_index_receipt(live)
                atomic_write_json(
                    path,
                    {
                        **identity,
                        "status": "completed",
                        "index_verified": True,
                        "partial": bool(partial),
                    },
                )
                await self._clear_registration_error(live)
                await asyncio.to_thread(
                    record_stage,
                    live.job_dir,
                    "registration",
                    time.monotonic() - started,
                    int(result.get("estimate", {}).get("series", record.counts.items)),
                )
            except _RegistrationCancelled:
                cancelled_index = self._registration_index(live.pid, live.rid)
                if cancelled_index is not None:
                    self.jobs.cancel(cancelled_index.job_id, drain=True)
                    await self.jobs.wait(cancelled_index.job_id)
                atomic_write_json(path, {**identity, "status": "cancelled"})
                async with self.locks(live.pid):
                    current = self.runs.read(live.run_dir)
                    current.execution = {
                        **(current.execution or {}),
                        "registration_cancelled": True,
                    }
                    current.execution.pop("registration_pending", None)
                    current.error = None
                    self.runs.write(live.run_dir, current)
            except Exception as exc:
                atomic_write_json(
                    path, {**identity, "status": "failed", "error": type(exc).__name__}
                )
                await self._record_registration_error(live.pid, live.run_dir, exc)
                raise

    async def _verify_committed_artifacts(self, live: Live, record: TaskRunRecord) -> None:
        resolver = self.workspace.resolver(live.pid)
        for output in record.outputs:
            if output.kind in {"image", "sidecar"} and output.ref and output.sha256:
                digest = await asyncio.to_thread(sha256_file, resolver.resolve(output.ref))
                if digest != output.sha256:
                    raise JobConflict("A committed conversion artifact changed before registration")

    async def _await_index_receipt(self, live: Live) -> None:
        imports = [o for o in self.runs.read(live.run_dir).outputs if o.kind == "import"]
        if len(imports) != 1 or not imports[0].detail:
            raise JobConflict("Conversion registration has no unique index receipt")
        index = self.jobs.get(imports[0].detail)
        if index.kind != "index" or index.project_id != live.pid:
            raise JobConflict("Conversion index receipt belongs to another operation")
        index = await self.jobs.wait(index.job_id)
        self._check_registration_active(live)
        if index.status != "succeeded":
            raise JobConflict("Conversion index did not finish; retry output registration")

    async def _record_registration_error(self, pid: str, run_dir: Path, exc: Exception) -> None:
        async with self.locks(pid):
            rec = self.runs.read(run_dir)
            rec.error = f"output registration: {type(exc).__name__}: {exc}"
            self.runs.write(run_dir, rec)

    def _check_registration_active(self, live: Live) -> None:
        if (self.runs.read(live.run_dir).execution or {}).get("registration_cancel_requested"):
            raise _RegistrationCancelled()

    def _registration_index(self, pid: str, rid: str) -> JobInfo | None:
        status = self.store.status(pid)
        if status.import_id != rid or not status.job_id:
            return None
        job = self.runs.job(status.job_id)
        if job is not None and (job.kind != "index" or job.project_id != pid):
            raise JobConflict("Conversion index receipt belongs to another operation")
        return job

    async def _cancel_registration(self, pid: str, rid: str, run_dir: Path) -> None:
        # The same gate encloses generated-import dispatch; acknowledgement cannot overtake it.
        async with self.locks(f"_generated_import:{pid}"):
            async with self.locks(pid):
                current = self.runs.read(run_dir)
                if (current.execution or {}).get("registration_cancelled"):
                    return
                path = run_dir / "registration.json"
                completed = read_json(path) if path.exists() else None
                if (
                    isinstance(completed, dict)
                    and completed.get("status") == "completed"
                    and completed.get("index_verified") is True
                ):
                    return
                current.execution = {
                    **(current.execution or {}),
                    "registration_cancel_requested": True,
                    "registration_pending": True,
                }
                current.error = None
                self.runs.write(run_dir, current)
            index = self._registration_index(pid, rid)
            if index is not None:
                self.jobs.cancel(index.job_id, drain=True)

    async def _clear_registration_error(self, live: Live) -> None:
        async with self.locks(live.pid):
            current = self.runs.read(live.run_dir)
            changed = False
            if current.execution and "registration_pending" in current.execution:
                del current.execution["registration_pending"]
                changed = True
            if current.error and current.error.startswith("output registration:"):
                current.error = None
                changed = True
            if changed:
                self.runs.write(live.run_dir, current)

    def _record_gpu_ledger(self, live: Live) -> None:
        """Caller holds the project lock; replay appends only previously unrecorded outputs."""
        path = self.workspace.project_dir(live.pid) / LEDGER
        seen = {
            (entry["run_id"], output.get("ref"), output.get("sha256"))
            for entry in iter_jsonl(path)
            for output in entry.get("outputs", [])
        }
        outputs = [o for o in live.outputs if (live.rid, o.ref, o.sha256) not in seen]
        if outputs:
            rec = self.runs.read(live.run_dir)
            append_jsonl(
                path,
                [
                    {
                        "run_id": live.rid,
                        "task_id": rec.task.id,
                        "version": rec.task.version,
                        "settings_hash": rec.settings_hash,
                        "at": utc_now(),
                        "outputs": [{"ref": o.ref, "sha256": o.sha256} for o in outputs],
                    }
                ],
            )

    async def _item_outputs(
        self, live: Live, item_id: str, outputs: Sequence[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        """Validate volume outputs (inside `output_dir`) → `masks.jsonl` rows."""
        rows: list[dict[str, Any]] = []
        for o in outputs:
            kind = o.get("kind")
            if kind in ("image", "sidecar"):
                await self._volume_output(live, item_id, str(kind), o)
                continue
            if kind != "mask":
                continue
            if "masks" not in live.manifest.outputs:
                raise ValueError("task declared no mask outputs")
            rec = self.runs.read(live.run_dir)
            if rec.output_dir is None:
                raise ValueError("run has no output_dir")
            path = realpath(Path(str(o.get("path", ""))))
            out_dir = realpath(Path(rec.output_dir))
            if not is_within(path, out_dir) or not path.is_file():
                raise ValueError("mask is not a file inside the run's output_dir")
            root = self.workspace.derived_root(live.pid)
            rel = path.relative_to(realpath(Path(root.path))).as_posix()
            fp = await asyncio.to_thread(quick_fingerprint, path)
            ref = f"{root.alias}:{rel}"
            sha = await asyncio.to_thread(sha256_file, path)
            if any(
                output.ref == ref and output.sha256 != sha
                for output in rec.outputs
                if output.kind == "mask"
            ):
                raise ValueError("committed mask content changed")
            rows.append(
                {
                    "item_id": item_id,
                    "ref": ref,
                    "format": "nifti",
                    "fp": fp,
                    "labels": o.get("labels"),
                }
            )
            live.outputs.append(
                TaskRunOutput(
                    kind="mask",
                    item_id=item_id,
                    ref=ref,
                    seg_id=self._target_seg(live),
                    sha256=str(sha),
                )
            )
        return rows

    async def _volume_output(self, live: Live, item_id: str, kind: str, o: dict[str, Any]) -> None:
        """A converted volume or sidecar: inside `output_dir` or `dataset/` → the ledger."""
        if "images" not in live.manifest.outputs:
            raise ValueError("task declared no image outputs")
        path = realpath(Path(str(o.get("path", ""))))
        roots = [
            realpath(Path(p))
            for p in (self.runs.read(live.run_dir).output_dir, live.dataset_dir)
            if p
        ]
        if not path.is_file() or not any(is_within(path, r) for r in roots):
            raise ValueError(f"{kind} is not a file inside the run's output_dir or dataset/")
        root = self.workspace.derived_root(live.pid)
        ref = f"{root.alias}:{path.relative_to(realpath(Path(root.path))).as_posix()}"
        sha = o.get("sha256") or await asyncio.to_thread(sha256_file, path)
        live.outputs.append(TaskRunOutput(kind=kind, item_id=item_id, ref=ref, sha256=str(sha)))

    def _target_seg(self, live: Live) -> str:
        s = self.runs.read(live.run_dir).settings.get("seg_id")
        return s if isinstance(s, str) and s else default_seg_id(live.manifest.id, live.rid)

    async def _register_set(self, live: Live, masks: Sequence[dict[str, Any]]) -> None:
        """The segmentation set is created at the first `ok` item.

        Label values come from what the run wrote (`progress.jsonl` output `labels`), else
        from the manifest's names; new labels are appended to the label map
        under the project lock, so a concurrent Labels edit is not lost.
        """
        m = live.manifest
        rec = self.runs.read(live.run_dir)
        names = _written_labels(masks)
        if not names and m.labels and isinstance(m.labels.get("names"), dict):
            names = {str(k): str(v) for k, v in m.labels["names"].items()}
        mapping: dict[str, int] = {}
        unmatched: list[int] = []

        def edit(label_map: list[LabelEntry]) -> list[LabelEntry]:
            nonlocal mapping, unmatched
            mapping, unmatched, new_labels = match_labels(names, label_map)
            return [*label_map, *new_labels]

        await self.workspace.edit_label_map(live.pid, edit)
        seg = SegmentationSet(
            seg_id=self._target_seg(live),
            name=rec.name,
            kind="task",
            producer=SegProducer(
                task_id=m.id, version=m.version, run_id=live.rid, settings_hash=rec.settings_hash
            ),
            label_mapping=mapping,
            unmatched=unmatched,
            created_at=utc_now(),
        )
        await self.workspace.put_segmentation(live.pid, seg)
        live.registered = True
        self.bus.publish(live.pid, "project.updated", {"fields": ["segmentations"]})

    async def _register_tabular(self, live: Live, result: dict[str, Any]) -> None:
        """Identity, analysis tables, annotations, images + metadata → an import."""
        from app.ingest.service import IngestService

        pid, rid, m = live.pid, live.rid, live.manifest
        pdir = self.workspace.project_dir(pid)
        ingest = IngestService(
            self.workspace,
            self.store,
            self.jobs,
            self.bus,
            self.locks,
            variables=VariableService(self.workspace, self.store, self.locks, self.bus),
        )
        if isinstance(result.get("identity"), dict):
            returned = identity_store.IdentityRegistry.model_validate(result["identity"])
            async with self.locks(pid):
                merged = identity_store.load(pdir / "sources").merge(returned)
                identity_store.save(pdir / "sources", merged)
        manifest = [o for o in result.get("outputs_manifest") or [] if isinstance(o, dict)]
        new_outputs: list[TaskRunOutput] = []
        activated = False
        for o in manifest:
            if o.get("kind") == "table" and "tables" in m.outputs:
                status = str(result.get("status") or "")
                table = await asyncio.to_thread(
                    store_task_table, live.run_dir, m.id, status, o, live.job_dir
                )
                ref = f"tasks/runs/{rid}/tables/{o['name']}"
                new_outputs.append(
                    TaskRunOutput(
                        kind="table", ref=ref, sha256=o.get("sha256"), detail=table.table_id
                    )
                )
                continue
            if o.get("kind") == "annotations" and "annotations" in m.outputs:
                src = (live.job_dir / str(o.get("path", ""))).resolve()
                if not src.is_file() or not src.is_relative_to(live.job_dir.resolve()):
                    continue
                if m.id == DICOM_CONVERT and (
                    not o.get("sha256") or await asyncio.to_thread(sha256_file, src) != o["sha256"]
                ):
                    raise JobConflict("Committed converter annotations changed before registration")
                rows = [r for r in iter_jsonl(src) if r.get("item_id") and r.get("field")]
                conversion = self.runs.read(live.run_dir)
                if m.id == DICOM_CONVERT and conversion.phase_run_id:
                    phase_run = self.runs.read(self.runs.run_dir(pid, conversion.phase_run_id))
                    if phase_run.status == "completed" and not self.workspace.get(
                        pid
                    ).annotation_sources.get("phase"):
                        await self.workspace.set_annotation_source(
                            pid, "phase", phase_run.run_id, only_if_unset=True
                        )
                        activated = True
                    rows = [r for r in rows if r["field"] != "phase"]
                async with self.locks(pid):
                    write_jsonl_atomic(live.run_dir / ANNOTATIONS, rows)
                fields = sorted({str(r["field"]) for r in rows})
                cfg = self.workspace.get(pid)
                for f in fields:  # a new run is active only where none is
                    if not cfg.annotation_sources.get(f):
                        await self.workspace.set_annotation_source(pid, f, rid, only_if_unset=True)
                        activated = True
                new_outputs.append(
                    TaskRunOutput(
                        kind="annotations",
                        ref=f"tasks/runs/{rid}/{ANNOTATIONS}",
                        detail=",".join(fields),
                    )
                )
        imported = False
        try:
            for o in manifest:
                if o.get("kind") != "metadata" or "metadata" not in m.outputs:
                    continue
                path = realpath(Path(str(o.get("path", ""))))
                out_dir = self.runs.read(live.run_dir).output_dir
                if out_dir is None or not is_within(path, realpath(Path(out_dir))):
                    raise ValueError("metadata.jsonl must be inside the run's output_dir")
                root = self.workspace.derived_root(pid)
                data = await asyncio.to_thread(path.read_bytes)
                if m.id == DICOM_CONVERT and (
                    not o.get("sha256") or hashlib.sha256(data).hexdigest() != o["sha256"]
                ):
                    raise JobConflict("Committed converter metadata changed before registration")
                commit = await ingest.import_generated(
                    pid,
                    data,
                    root=root.path,
                    alias=root.alias,
                    source_key=f"task:{m.id}",
                    run_id=rid if m.id == DICOM_CONVERT else None,
                    check_active=(
                        (lambda: self._check_registration_active(live))
                        if m.id == DICOM_CONVERT
                        else None
                    ),
                )
                imported = True
                new_outputs.append(
                    TaskRunOutput(kind="import", ref=commit.import_id, detail=commit.job_id)
                )
        finally:
            if new_outputs:
                async with self.locks(pid):
                    rec = self.runs.read(live.run_dir)
                    for output in new_outputs:
                        rec.outputs = [
                            o for o in rec.outputs if (o.kind, o.ref) != (output.kind, output.ref)
                        ]
                        rec.outputs.append(output)
                    self.runs.write(live.run_dir, rec)
        if activated and not imported:
            await ingest.reindex(pid)
        if activated:
            self.bus.publish(pid, "project.updated", {"fields": ["annotation_sources"]})

    async def _reindex_masks(self, pid: str) -> None:
        from app.ingest.service import IngestService

        ingest = IngestService(
            self.workspace,
            self.store,
            self.jobs,
            self.bus,
            self.locks,
            variables=VariableService(self.workspace, self.store, self.locks, self.bus),
        )
        await ingest.reapply_segmentations(pid)


def _written_labels(masks: Sequence[dict[str, Any]]) -> dict[str, str]:
    """Mask values → names from the outputs' `labels` (a `{value: name}` map or a value list)."""
    out: dict[str, str] = {}
    for row in masks:
        labels = row.get("labels")
        if isinstance(labels, dict):
            out.update({str(k): str(v) for k, v in labels.items() if str(k).isdigit()})
        elif isinstance(labels, list):
            out.update({str(v): "" for v in labels if isinstance(v, int) and v > 0})
    return {k: v for k, v in out.items() if k != "0"}
