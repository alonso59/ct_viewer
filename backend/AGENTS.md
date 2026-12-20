# backend/ map

Python 3.12 · FastAPI · Pydantic v2. Package `app/`, dev tools `tools/`, tests `tests/`.

**Owns** (per-package detail: `docs/backend/ARCHITECTURE.md` §Module layout)
- `api/v1/`: thin routers (validate → call service → map errors).
- `core/`: every path resolution and file write (`paths`, `fsio`), problem+json errors, locks, redaction of host paths.
- Data in: `projects`, `sources` (adapters, Open mode), `ingest` (imports, indexing, manual segmentation manifests; SRC-20), `layers`.
- Review state: `eventstore` → `review` (records the core reads) → `curation`, `labeling`, `phase` (services).
- Compute: `tasks` (with `plugins` loader, `selection` and the `scheduled_dicom.py` scheduler adapter), `jobs`, `radiomics`, `imaging`, `voi` (VOI candidates, previews and sampling profiles over `plugins/voi/`), `events` (SSE), `ctflow` (the command console and durable script runs).
- Analysis: `variables`, `analytics`, `cohort` (read-only cohort rows and summaries), `tables` (analysis tables read in place).
- `tools/`: OpenAPI snapshot, mock recorder, fixture generator, acceptance and environment checks, the read-only run verifier (`verify_run`, TSK-22).

**Entry points:** `app/main.py` (factory, lifespan), `app/context.py` (service container), `app/config.py` (env settings, OPS-03), `app/session.py` (sign-in gate, on only with `SESSION_CREDENTIAL_FILE`).

**Boundaries**
- `api → services → core`; services never import `api` or `context`, and packages form no import cycle except `ingest ↔ sources` (`tests/test_layering.py`). Plugins are reached only through their manifests (`tasks/` runs task entries; `voi/` loads the VOI engine and profile from the `voi.extract` entry's package); the core libraries `rw_dicom` (`plugins/dicom/src`, an editable install), `plugins.protocol` and `plugins.runner` are imported directly: `app/tasks/protocol.py` takes the shared run-protocol names from `plugins.protocol` at import, so every launcher puts the repo root on `PYTHONPATH` (image, `rw-native.py`, Makefile, e2e servers); other `plugins.*` imports stay lazy (PLG-11, `tests/test_plugin_boundary.py`).
- Paths only via `core.paths`, writes via `core.fsio`; `source` files opened `rb` only (BE-02/03, R1).
- Heavy work (radiomics, meshes, thumbnails, npy conversion) runs in job workers, never in the API process (BE-12). No outbound network (BE-11).

**Tests:** `tests/test_<area>*.py`, parallel-safe (TESTING.md §Rules); `host_tests/` are opt-in host effects (`make test-host`). Gate selection: skill `rw-verify`.
`tests/dicom_browser_server.py` starts the private real API for native DICOM browser recovery tests.
`tests/test_task_attempt_fencing.py` covers durable external dispatch, competing resumes and obsolete task callbacks.
`tests/test_radiomics_scheduler.py` covers scheduler part validation/promotion, pending-job recovery and fencing.
`tests/test_dicom_scheduler.py` covers owned DICOM scheduler handoff, resources and restart recovery;
`tests/test_scheduler_destinations.py` checks approved datasets and disk-monitoring destinations.
`scripts/dicom-namespace-smoke.py` checks the product image's owned DICOM dispatch, cancellation and recovery across two Docker PID namespaces in CI.

**Change together**
- Endpoint or response model → skill `rw-api-change`.
- QC codes: `app/ingest/codes.py` is the single source; keep it equal to `docs/domain/INPUT_METADATA.md`.
- Env var: `app/config.py` ↔ `docs/ops/DEPLOYMENT.md` §Config ↔ `.env.example`.
- Task or runner behavior → `plugins/AGENTS.md`.

**Read more:** the owning domain doc (`docs/INDEX.md`); endpoints and error slugs `docs/backend/API.md`; jobs and concurrency `docs/backend/ARCHITECTURE.md`.
