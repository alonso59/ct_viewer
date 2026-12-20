# Tasks & plugins

Scope: task manifest, selection and preflight, run protocol, builtin and external runtimes, output registration.
Read when: adding or running any task (converter, analyzers, radiomics, segmentation), or touching the runner.
Depends: ADR-0014, ADR-0015, ADR-0016, ADR-0017, RADIOMICS.md, SOURCES.md.

A **task** takes a selection plus settings, runs as a job, and produces typed outputs. Radiomics, the DICOM converter, the metadata analyzers and nnU-Net are all tasks.

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| TSK-01 | Every task has a manifest (§Manifest) and belongs to a first-party plugin (PLG-01); there are no third-party tasks in v3. Builtin tasks run in the image; first-party tasks with an `external` runtime are run by the host runner from `PLUGINS_ROOT` (a host copy of `plugins/`). Invalid manifests are listed with their error, not loaded. | M |
| TSK-02 | Settings come from the manifest's JSON Schema, rendered by the generic schema form. Validation runs in the UI (an error shows once the field is left, linked to it with `aria-describedby` / `aria-invalid`) and authoritatively on the server. Fields in `required` are marked; help and the default show as text under the field; a field without `title` reads as its property name in words, and a unit suffix (`_s`, `_mm`, `_mb`, `_hu`, `_pct`) shows as its unit. Radiomics keeps its richer schema (RAD-01) behind the same endpoints. | M |
| TSK-03 | Selection is shared by every item task: all active / current Explorer filter / explicit item list; scope; `seg_id` + labels when the task reads masks (RAD-05 generalized). The explicit list offers a file table (API-68), search and scope/phase/modality/mask-presence filters, optional grouping by indexed `case_id` and manual IDs. Page size is 50 (default), 100, 200 or 500, inside a fixed-height scrolling table. Selection persists across filters/pages; group/header toggles affect this page, while Select all matching files toggles every page of the current filter and preserves unrelated selections. Resolving that list is atomic in the UI and blocks Run/Estimate until complete. Grouping never infers or changes identity from file names. | M |
| TSK-04 | Preflight checks `requires` against the selection → `{n_ready, missing: {reason: count}, suggestions: [{task_id, reason}]}`. Example: 12 items without a `kidney` mask → suggest `segment.nnunet`. Items that aren't ready are skipped, never failed. Reasons (shared with RAD-07 skips, `app/selection/readiness.py`): no image, modality not in `requires.modality`, scope other than `requires.scope`, a scan that already has VOI items when `requires.without_vois` is set (unless `skip_existing` is false), no mask in the set, a required label missing (`imported` only), a blocking IMP-08 code on the `imported` set. A task that reads masks itself is never suggested for a missing mask. | M |
| TSK-05 | Estimate before a run: units, skipped, time (builtin: measured on a 3-item sample; external: the manifest's `seconds_per_item`, else unknown), output size when known. | S |
| TSK-06 | A run is a job (BE-06) with statuses `queued`, `waiting_for_runner`, `running`, `completed`, `completed_with_errors`, `failed`, `cancelled`, `interrupted`. Per-item progress and ETA arrive over SSE. The UI never blocks. | M |
| TSK-07 | Protocol (§Protocol) is identical for builtin and external runtimes. Per-item failures don't stop a run (as RAD-07). Resume skips items already `ok` (as RAD-08). | M |
| TSK-08 | Tasks that need tool-specific names or layouts (nnU-Net `{case}_0000.nii.gz`) stage symlinks in the job's scratch dir. Source and derived files are never renamed. | M |
| TSK-09 | Outputs are registered by type (§Outputs). Volumes go only into the project's `derived` root (ADR-0014); tabular outputs go into the project folder. | M |
| TSK-10 | Run record `tasks/runs/{run_id}/run.json`: task id + version, manifest hash, settings + hash, selection, inputs with fingerprints and the set label exclusions (SRC-20; changing them refuses resume), dependency versions, counts, outputs (NFR-15), the reviewer and the origin (CTF-15; a script run's child also names the run and its journaled call). Workspace runs, source operations and batch plans carry the same two; a conversion run takes the reviewer of whoever asked for the conversion (else the operation's) and the operation's origin; a phase run takes its conversion's. A dataset imported into a project becomes a completed run that keeps its conversion's settings hash and `provenance.conversion_run_id`; the converter records no manifest hash, so that stays empty. Radiomics keeps `radiomics/runs/{run_id}/` (RAD-09). | M |
| TSK-11 | External runtime through the file queue (§External runtime); the backend never starts containers or host processes. | M |
| TSK-12 | One run per `(project, task)` at a time; the runner caps concurrency (default 1 per GPU). | S |
| TSK-14 | Supervised external completion requires a matching attempt generation and verified cleanup acknowledgement. Missing runner heartbeat alone never permits a replacement GPU attempt; recover the durable backend ownership before retry/release (ADR-0034). | M |
| TSK-15 | Supervised GPU jobs persist versioned attempt/control records and acknowledge pause/cancel only after TSK-14 cleanup. Queued pause prevents launch; running pause stops dispatch and allows at most 10 seconds for in-flight work before bounded interruption. Resume/retry uses the same logical run and output set with a fresh fenced attempt; partially successful runs may retry failed items. Archive hides an inactive, cleanup-verified run while retaining its audit and outputs. Active or uncertain runs cannot be archived. Controls are idempotent; incompatible transitions return 409. | M |
| TSK-13 | `scope: workspace` tasks (e.g. `dicom.convert`) run without a project (API-62): inputs come from a source path, outputs go to a new write-once folder `{destination}/{name}/` in a destination the user chose (ADR-0044; without one, `{derived root}/_datasets/{name}/`), run records to `WORKSPACE_ROOT/plugins/{plugin}/runs/`. Project-bound tasks keep `scope: project`. | M |
| TSK-16 | Durable source operations (ADR-0035) own discovery/estimate state and link existing project/workspace conversion runs without duplicating their authority. Persist controls/idempotency and fenced attempts before acknowledgment, recover after browser/backend interruption, and retain active/recoverable inventory. API-69 adds asynchronous controls while legacy synchronous APIs remain compatible. | M |
| TSK-17 | A task may output analysis tables (ADR-0060): a job-folder Parquet with the canonical columns, declared with its spec in `result.outputs_manifest`; registration checks name, hash, columns and roles, and stores it with its manifest in `tasks/runs/{rid}/tables/{name}/` (§Outputs). | M |
| TSK-18 | Provenance sidecar `tasks/runs/{run_id}/provenance.json` (format `rw-provenance/1`, ADR-0068 §6), amend-only: each attempt appends `{attempt, job_id, at, task, manifest_hash, code_sha256, environment, settings_hash, inputs: {seg_id, n, sha256}, host}`. `code_sha256` digests every file of the task's plugin folder (relative path and bytes; caches and hidden entries skipped); `manifest_hash` still covers `task.json` only. `environment` is the app version plus the native release's tag, commit and lock digest from `release.json`, or, in a development tree, the lock file's digest with null release and commit. Resume (API-46) is refused (409) when the manifest hash, code digest or environment differs from the last recorded attempt; `{accept_changes: true}` resumes anyway and records `exception.accepted_changes` in the new entry. Runs from before the sidecar compare only the manifest hash in `run.json`, and their first new entry says `baseline: none`. Nothing is back-filled. The refusal carries the next step `accept_changes`, which the run lists and the radiomics view offer as a button. Radiomics runs (RAD-17) refuse the same way; workspace-scope runs record every attempt and their resume records a change instead of refusing it, because the DICOM converter verifies every committed unit again on resume. | M |
| TSK-19 | Task settings validation (the manifest's schema subset) and the settings hash are core code (`app/tasks/schema.py`); the standalone converter keeps an equal copy, pinned by `test_task_settings_parity.py`. A builtin task is listed unavailable, with the reason, when its entry module or a package that module imports at module level is not installed. Without the DICOM converter library the app imports and runs; `dicom.convert` and the analyzers built on it are unavailable, and DICOM detection and conversion requests answer with that reason. | M |
| TSK-20 | The analyzer tasks (`analyzer.phase`, `analyzer.target`, `analyzer.readiness`) honour cancel before their analysis and before writing; a cancelled run ends `cancelled` with no annotations. | M |
| TSK-21 | A cancel request answers at once: a builtin, external or radiomics run is `cancelling` until its worker returns, then `cancelled`; the run stays exclusive meanwhile and the request never waits for the worker | M |
| TSK-22 | A read-only verifier checks one run (`PYTHONPATH=.. python -m tools.verify_run PID RID [--recompute N] [--tolerance T]`, from `backend/`): the amendments journal's hash chain (CUR-21), whether the installed code, manifest and release equal the last recorded attempt (`repeat`) or not (`replication`, with the differences; `unknown` without a record, TSK-18), and for a radiomics run a seeded sample of N units extracted again in memory and compared per feature within a relative tolerance (default 1e-9). It writes nothing; exit code 1 when a check fails | S |

Implementation (TSK-13): the manifest key `scope` (`project` default, `workspace` = may also run without a project; only builtin `input: source` tasks, today `dicom.convert`). API-62: `POST /tasks/{tid}/estimate` (dry run), `POST /task-runs` `{task_id, settings, selection: {source}, name?}` → `202`, `GET /task-runs[/{rid}]`, `POST /task-runs/{rid}/cancel`. The dataset folder name is a slug of `name` (default: `dataset-{date}`, never the source folder name, which is often a patient name; NFR-17), with `-1`, `-2` … when taken; the job runs under the JobManager key `_workspace`, one per task at a time. Importing a dataset into a project (API-12) first records its `annotations.jsonl` as a completed run of the project and activates each field that has no active run (ANZ-04), so the index is built with the phase layer.

TSK-03 picker: selection controls wait for the current search/page results, including search debounce.
Select-all shows the pending checkbox intent while resolving IDs; failure restores the committed selection.

A plugin may extend its task's tab without leaving it (`registry.taskExtension`, UI-20): its own **settings** form in place of the schema form, a **review** step under the preflight whose decisions go into the settings, and a finished run's **results**, which the task's run rows (tab and Tasks view) open as **Show results** in the same tab (`?run=`). The VOI extractor uses all three (VOI-01, VOI-07, VOI-10).

For nnU-Net, preserve the native failure detail in per-item errors, the run and the job status.
CUDA failures stop later batches; CUDA out of memory suggests choosing GPUs with more free memory or waiting for other GPU work before resuming.
The frontend notifies on a failed or partially failed run transition, links to the task and keeps the error visible in its row.
Already completed failures do not generate notifications when opening a project.

## Manifest (`task.json`)

```jsonc
{ "manifest": 1,
  "id": "segment.nnunet", "version": "0.1.0", "title": "nnU-Net segmentation", "description": "…",
  "kind": "segmentation",                // conversion | extraction | analyzer | features | segmentation
  "input": "items",                      // items (indexed volumes) | rows (metadata only) | source (a source root)
  "outputs": ["masks"],                  // ⊂ images, masks, features, metadata, annotations, tables
  "requires": { "modality": ["CT"], "channels": 1, "seg": null },   // seg: {labels:[names]} when masks are read; optional scope (complete | voi) and without_vois (skip scans that already have VOI items, unless the task's `skip_existing` setting is off)
  "settings_schema": { /* JSON Schema subset: object, boolean, integer, number, string(enum), array; x-group, x-help, x-advanced */ },
  "defaults": { },
  "runtime": { "type": "external", "command": ["python", "-m", "rw_nnunet", "{job_dir}"], "env_hint": "conda env rw-nnunet",
               "admission": "verify.py",                  // supervised: plugin script that must accept the job before a GPU is reserved
               "native_commands": ["nnUNetv2_predict"],   // supervised: executables the attempt may launch through the broker
               "environment": { "nnUNet_results": "{model_root}" } },   // supervised: extra environment; {model_root} = the deployment's first model root
                                         // builtin: { "type": "builtin", "entry": "plugins.analyzers.phase:run" }
  "resources": { "gpu": "required", "max_batch": 20, "seconds_per_item": 40,
                 "model_catalog": true },                 // runs on a model profile validated by the runner: catalog, frozen identity, a failed result fails the run
  "labels": { "from": "dataset.json" },  // segmentation tasks: label names ({"names": {"1": "kidney"}} inline)
  "test_only": false,                    // CI plugins: hidden from the Tasks view and from suggestions
  "command": { "name": "dicom2nii", "options": {} } }   // CTFlow name and option spellings (CTF-03); default: the task id
```

Loading (TSK-01): builtin manifests are `app/radiomics/task.json` and `{BUILTIN_PLUGINS_ROOT}/*/task*.json` with `runtime.type = builtin` (external manifests shipped there, e.g. `plugins/threshold/`, are for `PLUGINS_ROOT` only); external ones are `PLUGINS_ROOT/*/task.json`, must use the external runtime and must be contributed by a first-party `plugin.json` (PLUGINS.md §Manifest). Unknown keys, a duplicate id or a schema outside the subset make a manifest invalid. Builtin entries are `run(job_dir) -> int` and follow the protocol below; plugins never import `app` (shared helper: `plugins/protocol.py`, stdlib only).

## Protocol

Job dir: builtin = `WORKSPACE_ROOT/.scratch/jobs/{job_id}/`; external = `WORKSPACE_ROOT/queue/{job_id}/`.

| File | Writer | Content |
|---|---|---|
| `job.json` | backend | `{protocol: 1, job_id, run_id, mode: run\|estimate, task: {id, version}, settings, items[] \| rows[], output_dir, identity?, resume: {skip[]}, batch: {size}}`. Each item has `item_id`, `case_id`, `image {path, format}`, `masks {seg_id: {path, format}}` (only the selected set when the task reads masks; a mask set is `{path: folder, format: "nifti_dir", labels: {name: value}}`, ADR-0036), `geometry`, `meta` (scan_idx, scope, side, modality, phase, phase_raw, patient_id, labels_present, extra). `mode: estimate` = the TSK-05 sample run into a disposable `output_dir` |
| `claim` | runner | Created with `O_EXCL`; `{runner_id, pid, at}` (external only) |
| `progress.jsonl` | task | `{t: "item", item_id, status: ok\|failed\|skipped, outputs: [{kind, path, seg_id?, labels?, sha256?}], message}` · `{t: "total", n}` (a source task's unit count once known) · `{t: "log", level, message}` · `{t: "heartbeat"}` |
| `result.json` | task | `{status, counts, outputs_manifest[], versions, started_at, finished_at, error?}`; written last, atomically |
| `cancel` | backend | Presence = cancel. Builtin: checked between items. External: the runner sends SIGTERM to the task's process group, then SIGKILL after 30 s; what is left of the group when the task exits is killed |
| `pause` · `control.json` | backend | Supervised runs only (TSK-15). `control.json` = the latest request `{id, action: pause\|cancel, attempt, deadline_mono, deadline_at}`; the task compares `deadline_at` (wall-clock epoch seconds, valid across hosts with synchronized clocks) and falls back to `deadline_mono` (the API host's monotonic clock) when it is absent; `pause` stops dispatch between batches (in-flight work until the deadline). A job with `pause` or `cancel` is never claimed |
| `attempt.json` · `exit.json` · `control-ack.json` | supervisor | Attempt generation; `exit.json {attempt, code, cleanup_verified}` after the owned boundary is empty and GPUs are released (TSK-14); `control-ack.json {id, attempt}` answers the `control.json` request it saw |

- Paths: data and derived roots are absolute and mirror-mounted (OPS-05), so they are the same inside the container and on the host. Workspace files are referenced **relative to the job dir**, because the workspace path differs across the container boundary.
- Exit code 0 = see `result.json`; non-zero or no `result.json` = `failed`, with the tail of the log kept.
- The current attempt's `progress.jsonl` and `task.log` of a source operation or workspace run are readable incrementally through API-71, always redacted (NFR-17).
- `job.json` also carries `context` (phase vocabulary, preset, preset target profile, `labels` = project label names → values; a mask entry adds `label_mapping`, file value → project value, when its set has one), `project_id`, and for tasks with volume outputs `dataset_dir` + `dataset_ref` (the append-only `dataset/`); `input: source` tasks get `source {path}`; tasks with `metadata` outputs get `identity` and `previous_metadata`. `result.json` may add `identity` (merged into `sources/identity.json`, append-only) and `estimate`.
- Output kinds in item lines: `mask`, `image`, `sidecar` (files inside `output_dir` or `dataset/`, recorded with sha256 in the ledger); `result.outputs_manifest`: `annotations` (a job-dir file, copied to the run), `metadata` (a file in `output_dir`, imported as the source `task:{task_id}`) and `table` (`{name, path, sha256, spec}`, a job-dir Parquet; TSK-17, `Job.table` in `plugins/protocol.py`).
- The API process tails `progress.jsonl` (every 0.2 s) and keeps, in `tasks/runs/{run_id}/`: `run.json` (TSK-10), `items.jsonl` (one outcome line per item and attempt; the last one wins; resume skips `ok` items), `log.jsonl`, and `masks.jsonl` for mask outputs. A mask output must be a file inside `output_dir`, else the item becomes `failed`. Builtin job dirs are deleted when the run ends.

## External runtime

P7g admission follows OPS-16..20 and ADR-0034. GPU tasks require an operator-configured, verified local/server backend; unconfigured execution remains unavailable. CPU-only test tasks keep their existing path. Configuration and backend boundaries: SEGMENTATION_RUNTIMES.md.

- `scripts/rw-runner.py` (stdlib only) runs on the host inside the plugin's environment (e.g. an activated conda env; R4):
  `python scripts/rw-runner.py --workspace <WORKSPACE_HOST> --plugins <PLUGINS_ROOT> [--tasks segment.nnunet] [--concurrency 1]`.
- Heartbeat: `queue/runners/{runner_id}.json` `{tasks[], gpu, pid, at}` every 10 s. With no fresh heartbeat for the task, a job shows `waiting_for_runner` (not an error) and the UI shows how to start the runner.
- Writers: the backend writes only `job.json`, `cancel`, `pause` and `control.json`, and the runner/supervisor/task writes the rest.
- Publish an external `job.json` only after the durable run owns that job ID. Competing resumes cannot replace an active attempt; status, progress and completion callbacks from older job IDs cannot modify the current record or outputs.
- Supervised run states (TSK-15): a request moves the run to `pausing`/`cancelling`; it becomes `paused`/`cancelled` only once the same attempt's verified cleanup is seen. A stop without verified cleanup (lost runner) is `cleanup_pending`: archive, resume and new runs of the task return 409 until the supervisor confirms it. Cancel supersedes a pending pause; a pause after a pending cancel is 409. `queue/` is the only workspace directory with a second writer; project files keep the single writer (BE-05).
- Discovery: the runner advertises a `task.json` only when its folder's `plugin.json` lists the task id under `contributes.tasks` (PLG-01); any other folder is ignored with a warning.
- Implementation: the runner substitutes `{python}` (its own interpreter) and `{job_dir}` in `runtime.command`, runs it in the plugin folder with output to `task.log`, and writes `exit.json {code, at, runner_id}` when the process ends (a crash without `result.json` becomes `failed` with the code and the log tail). A job cancelled before its claim is never claimed. A claimed job whose runner sends no heartbeat for 60 s fails ("runner stopped sending heartbeats"). Queue folders are kept after the run for audit. Options: `--tasks`, `--concurrency`, `--poll`, `--once` (tests); SIGTERM stops it cleanly (children terminated, heartbeat removed).

## Outputs

| Type | Registered as |
|---|---|
| `masks` | A segmentation set (ADR-0015): `seg_id` = settings `seg_id` (must be new) or `{task-short}-{run_id[:8]}` lower-cased, `label_mapping` from the values the run wrote (the first `ok` item's output `labels`, `{value: name}` or a value list), else from the manifest's names, matched by name (unmatched values get new `label_*` entries in the label map, appended under the project lock with a palette colour not already in use, and are listed in `unmatched`; AUD-A5-12), `producer` = this run. It is created at the first `ok` item; at the end the index re-joins every task set from its `masks.jsonl` (the index stays derived, PRJ-10). Every volume output is recorded with its sha256 in `derived/runs.jsonl` |
| `images` + `metadata` | A new import through `metadata-v1` with alias `DERIVED` (IMP-06); the converter writes the full current `metadata.jsonl` per run (DCM-07) |
| `features` | The radiomics run's Parquet (RAD-10); only `radiomics.pyradiomics` outputs it |
| `tables` | Analysis tables (TSK-17, ADR-0060): `tasks/runs/{run_id}/tables/{name}/table.parquet` + `table.json` (manifest: kind, title, grain, columns, roles, counts), table id `{run_id}-{name}`; the dashboard and analyses read them like radiomics runs |
| `annotations` | `tasks/runs/{run_id}/annotations.jsonl`, active per field through `project.json.annotation_sources` (ANZ-04) |

DICOM registration (DCM-18): a durable `registration.json` fences finalization to its stopped attempt and result digest.
Before publishing an import, the API verifies image/sidecar hashes plus fsynced metadata/annotation manifest digests.
`sources/generated/{run_id}.json` pins one import identity and snapshot digest per logical conversion; restart recovery reuses that snapshot and repairs a missing/interrupted index submission.
Repeated reconciliation replaces the corresponding output reference rather than adding another import or annotation entry; ordinary manual imports keep their existing behavior.
Recovery errors stay visible on the run and preserve incompatible snapshots/outputs.
Full native/API crash barriers, torn-journal repair and registration/index progress controls remain gates in DICOM_JOB_TEST_PLAN.md.

## Builtin tasks

| ID | Input | Outputs | Owner |
|---|---|---|---|
| `radiomics.pyradiomics` | items | features | RADIOMICS.md |
| `dicom.convert` | source | images, metadata | DICOM_CONVERTER.md |
| `analyzer.phase`, `analyzer.target`, `analyzer.readiness` | rows | annotations | ANALYZERS.md |
| `voi.extract` | items | images (image crops; mask crops as sidecars) | VOI.md |
| `regions.derive` | items | masks (tumor core, rim, peritumoral band) | RADIOMICS.md (RAD-15) |
| `segment.threshold` (test only, CI; runs under both runtimes, TST-14) | items | masks | TESTING.md |

On a scheduler deployment, a valid CPU profile can opt radiomics and DICOM source jobs into one scheduler allocation; the default remains in-app execution. The existing analyzer and `voi.extract` scheduler jobs also remain available. These runs use `settings.compute_profile`; lifecycle and output ownership are described in SEGMENTATION_RUNTIMES.md §SLURM backend.

External: `segment.nnunet` in `plugins/nnunet/`. The manifest above is its generic task shape; model profiles, official nnU-Net stages and multi-GPU partitioning are owned by SEG-*.

An external plugin may provide `check.py`; the host runner executes it with its own Python once at startup. A nonzero result keeps that task out of the runner heartbeat, so the Library reports that no usable runner is available. The nnU-Net check validates the static profile, every model hash, the official CLI entry points and the operator-approved GPU pool before advertising `segment.nnunet`.
