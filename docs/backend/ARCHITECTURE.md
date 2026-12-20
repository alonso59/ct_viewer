# Backend Architecture

Scope: stack, module layout, layering rules, concurrency, jobs, streaming.
Read when: changing module layout, layering, jobs, concurrency or streaming (start backend tasks at `backend/AGENTS.md`).
Depends: domain/*.md, API.md, ADR-0002, ADR-0003, ADR-0006, ADR-0014, ADR-0016, ADR-0018, ADR-0022.

## Stack

| Concern | Choice |
|---|---|
| Runtime | Python 3.12, FastAPI, Uvicorn (**1 worker**), Pydantic v2, pydantic-settings |
| Imaging | nibabel (headers, npy→NIfTI), numpy, scikit-image (marching cubes); pydicom + SimpleITK for DICOM (DCM-*) |
| Radiomics | PyRadiomics + SimpleITK + PyWavelets behind an adapter (ADR-0006) |
| Tabular / analytics | pyarrow (Parquet), DuckDB (dashboard queries), scikit-learn (PCA), SciPy (tests, FDR; ANA-*) |
| Realtime | Server-Sent Events (sse-starlette) |
| IDs | ULID (`python-ulid`) |
| Tests | pytest, httpx, hypothesis (parsers) |

## Module layout

```text
backend/app/
├── main.py          # app factory, router mount, SPA static serving, lifespan (locks, job manager, cache budget)
├── context.py       # service container built in the lifespan (routers get it via api/v1/deps)
├── config.py        # env settings (OPS-03)
├── session.py       # sign-in gate, on only with SESSION_CREDENTIAL_FILE (ADR-0063, ADR-0065)
├── api/v1/          # thin routers only, one per service area: validation + call service + map errors; paging helper (limits); view (API-60)
├── core/            # errors (problem+json, settings issues → errors), ids, fsio (atomic json, jsonl append), paths (alias + guards), locks, logs, redact (paths → alias refs, NFR-17), cache_budget (CACHE_MAX_GB LRU), reviewer (the `X-Reviewer` stamp rule)
├── projects/        # workspace.json + project.json service, migrations (PRJ-11), bundles (PRJ-08/09), shared case and item counting
├── ingest/          # parsers (metadata.jsonl, phase.json, voi_catalog), normalizer, indexer, validator, manual segmentation imports/manifests (SRC-20), sidecars (IMP-15), full-hash job (IMP-09), read-time phase join (phase_state), root relink check
├── sources/         # adapters (metadata-v1, nifti-files), detect, identity registry, DICOM series probe and Open-mode staging (dicom_stage), Open-mode sessions + service (open_service.py: open, attach, save; SRC-*)
├── layers/          # metadata layers joined onto the rows; dataset table (API-59, ADR-0020)
├── tasks/           # manifest registry, run protocol, builtin runtime, external queue, output registration (TSK-*); the service is split records → selection → jobspec → estimate → registration → driver → service
├── ctflow/          # CTFlow console (CTF-*): the script language (lang), sessions, durable script runs with their journal (runs), the script library and shipped examples (library, scripts/), command catalog from task manifests, evaluation through the task services; targets live in tasks/targets.py
├── plugins/         # plugin.json loader, task ownership, Library status (PLG-*, API-49)
├── eventstore/      # namespaced append-only log `events/{ns}.jsonl`, reviewer/session stamps, `{ns}.appended` SSE, LWW state (ADR-0022)
├── review/          # review records the core reads: curation event models, reducer and derived state; label table models and readers
├── curation/        # Curation & QC service on the event store: append, binding, queue, exports (CUR-*)
├── labeling/        # Labeling table service on the event store: schemas, cells, layers (LBL-*)
├── voi/             # VOI candidates and axial previews over plugins/voi/engine.py, cached (VOI-*)
├── phase/           # native phase selection: events, exports (PHS-*, ADR-0026); the read-time join is in ingest/
├── imaging/         # header reader, fingerprint, npy→nii, mesh builder (route: api/v1/mesh.py, API-25), thumbnails, file streaming
├── selection/       # shared item selection + readiness codes for tasks and radiomics (TSK-03/04, RAD-05)
├── radiomics/       # engine protocol, pyradiomics adapter, schema builder, ibsi_map.json; runs as builtin task (RAD-13)
├── variables/       # profiling, type inference, catalog overrides, derived + external variables (VAR-*)
├── analytics/       # DuckDB queries for dashboard views (DB-*) + guided statistics and recommendations (ANA-*)
├── tables/          # analysis tables read in place: radiomics runs and task tables
├── cohort/          # cohort read service: case → scan rows, column summaries, balance (COH-*)
├── jobs/            # job manager, process pool, progress relay; runs (the shared run lifecycle: `run.json` I/O, status, reconcile, cancel, resume guard, submit) for task and radiomics runs
└── events/          # in-process pub/sub → SSE fan-out
```

Outside `backend/`: first-party plugins and the host runner, mapped in `plugins/AGENTS.md`.

**Layering:** `api → services (projects|sources|ingest|layers|variables|imaging|eventstore|review|curation|labeling|phase|selection|tasks|ctflow|plugins|radiomics|analytics|tables|cohort) → core`. Builtin plugins are called only through `tasks/`, except `voi/`, which imports `plugins.voi.engine` and runs it in job workers. `tests/test_layering.py` checks that no service imports `api` or the service container (`context`), and that the package import graph has no cycle except `ingest ↔ sources` (reading a source needs the index models, indexing needs the adapters). Services that need a higher service receive it from the caller: the index import gets the variable catalog (`ingest.service.Variables`), Open mode gets the DICOM converter.

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| BE-01 | Run as a single Uvicorn process (`--workers 1`). CPU-heavy work runs in job worker processes (BE-06). Exceptions run in API-process threads (`asyncio.to_thread`): the analytics views over DuckDB (ADR-0009), variable profiling, bundle zips and the dataset-table export; the analytics stay in threads after the 3,000-case measurement (owner, 2026-11-11). | M |
| BE-02 | Every path access goes through `core.paths.resolve(ref)`, which enforces alias root containment and `ALLOWED_DATA_ROOTS` and rejects symlink escapes. | M |
| BE-03 | Files under `source` roots are only ever opened `rb`. A test fails if any module opens a resolved `source` path for writing. Writes to a `derived` root happen only in task code, inside the run's `output_dir` or the task's `dataset/` (ADR-0014). | M |
| BE-04 | Volumes are streamed as the original file bytes (`FileResponse`, HTTP Range, `ETag` = quick fingerprint). The server does not decode volumes for viewing, except npy→NIfTI (IMP-10) and composed/filtered segmentation caches (SRC-04/20). | M |
| BE-05 | Writes: one `asyncio.Lock` per project serializes appends and atomic writes. On startup, take an exclusive `fcntl` lock on `WORKSPACE_ROOT/.server.lock`; refuse to start if it is held. | M |
| BE-06 | Job manager: `ProcessPoolExecutor(JOB_WORKERS)`, with job types `index`, `hash`, `thumbnail`, `radiomics`, `mesh`, `task` (builtin tasks, TSK-07), `open-convert` (SRC-09), `script` (a CTFlow script run's driver, CTF-10). Progress is relayed to the event bus, and state is persisted (index status, `run.json`; task and radiomics runs share one run lifecycle, `jobs/runs.py`, AUD-A6-06). On restart, running jobs become `interrupted`. A `task` job has a *driver* coroutine instead of units: it owns progress and status (`waiting_for_runner` ↔ `running`, event `job.status`) and one job per `(project, task_id)` is active (TSK-12). | M |
| BE-07 | Per-project in-memory caches (index, curation state, label map) are loaded on first access and invalidated on write. An LRU keeps the indexes of at most `PROJECT_CACHE_MAX` projects; the small `project.json` settings stay cached for every registered project. | M |
| BE-08 | Errors are RFC 9457 `application/problem+json`, with stable `type` slugs (API.md §Errors). | M |
| BE-09 | Structured JSON logs to stdout; level from `LOG_LEVEL`; never log absolute patient paths at `info`. | S |
| BE-10 | OpenAPI is the contract; the frontend generates TS types from it (FE-03). CI fails on an unreviewed contract diff. | M |
| BE-11 | No outbound network calls; dependencies must not phone home. | M |
| BE-12 | The API process never holds full volumes in memory; mesh, radiomics and npy conversion run in workers. | S |
| BE-13 | Graceful shutdown: stop accepting jobs, mark running jobs `interrupted`, flush logs. | S |
| BE-14 | External tasks: the API process writes `queue/{job_id}/job.json` and `cancel`, tails `progress.jsonl` and relays it as job events; it never starts external processes (TSK-11). A job with no fresh runner heartbeat is `waiting_for_runner`. | M |
| BE-15 | Startup refuses overlapping `ALLOWED_DATA_ROOTS` / `ALLOWED_DERIVED_ROOTS` (`roots-overlap`, OPS-12). | M |
| BE-16 | DICOM source work runs in bounded owned processes inside the app's environment, supervised by the existing job driver (ADR-0035 exception to BE-06 shared-pool execution). Cleanup evidence fences resume/replacement. DICOM runs on its own CPU/thread/memory budget and does not wait for the host allocation pool (ADR-0047); missing memory configuration blocks pixel conversion actionably. It never kills shared-pool or unrelated work. | M |

## Concurrency model

```text
browser A ─┐                       ┌─ worker 1 (radiomics item k)
browser B ─┼─ HTTP/SSE ─ API proc ─┼─ worker 2 (mesh)
browser C ─┘   (single writer)     └─ …  → writes only inside runs/{run_id}/ or cache/
```

- Multi-user safety comes from the single-writer API process, not from file locking between processes.
- Index jobs retain their exclusivity until stopped worker calls return. Cancellation/failure
  stops new unit dispatch and discards late results without terminating the shared pool.
  A shutdown timeout cannot announce an unfinished drain as a finished job.
- Builtin task runs (except DICOM conversion) keep the same exclusivity: a cancelled run shows
  `cancelling` until its entry returns, then `cancelled`; the entry is never abandoned in its slot.
- A worker that dies (an OOM kill) breaks the whole process pool; the manager starts a new pool,
  so only the jobs with units in flight on the broken pool fail.
- Terminal job history retains public metadata; completed units and execution callbacks are released
  after finalization and worker drain, without changing the caller's reusable job specification.
- The project index cache retains validated QC rows as compressed snapshots. Queries decode only
  the requested page when unfiltered; cached generations remain independent of later index writes.
- NFS/GPFS caveat: `fcntl` may be unreliable. Put `WORKSPACE_ROOT` on local disk when possible (OPS-06).

## Mesh generation

A worker job runs marching cubes on `(mask_fp, label, smooth)`; the result is cached at `cache/meshes/{mask_fp}_{label}_{smooth}.mz3`.
The format is gzip MZ3 (VIEWER §Decisions).
