# plugins/ map

First-party plugins (PLG-01). Each folder has a `plugin.json`; task plugins add `task*.json` manifests. Builtin plugins are installed into the image; `PLUGINS_ROOT` is the host copy the runner executes for `external` runtimes.

**Owns**
- Task plugins: `dicom/` (converter task glue, DCM), `analyzers/` (task glue for phase, readiness, target; ANZ), `nnunet/` (segmentation, SEG), `voi/` (VOI engine, lesion measures and training profile + `voi.extract`, VOI; the engine and `profile.py` also serve `backend/app/voi/`), `regions/` (`regions.derive`, RAD-15), `threshold/` (CI test task).
- `runner/`: host-runner safety (GPU allocation, sandbox, supervised lifecycle, SLURM submission, preflight; OPS-16..20). The API-side DICOM scheduler adapter is `backend/app/tasks/scheduled_dicom.py`; the host runner itself is `scripts/rw-runner.py` (TSK-11).
- Contribution-only (UI, routes or pack data): `radiomics/` (its builtin task lives in `backend/app/radiomics/`), `curation/`, `labeling/`, `dashboard/`; packs `ccrcc/`, `generic-ct/`, `ct-phases/`.
- Converter package `dicom/src/rw_dicom/` (distribution `rw-dicom`, ADR-0042): conversion, inventory, workers, dataset emission, settings, the metadata rules (`rw_dicom.analyzers`) and DICOM text helpers; also the standalone `rw-dicom` CLI and Python API. It imports neither `app` nor `plugins`.
- Shared: `protocol.py` (task side of the run protocol, TSK-07; `file_values` maps label names to a mask's values).

**Entry points:** a manifest's `runtime`: `builtin` → `entry` (`module:function`, run in a job worker); `external` → `command` run by the host runner in the plugin's own environment (R4).

**Boundaries**
- Plugin code does not import `backend/app`; it talks to the app only through job files (TASKS.md §Protocol). The core may import `rw_dicom`, `plugins/protocol.py` and `plugins/runner/` (core libraries, PLG-11); any other core import of plugin code is a listed exception in `backend/tests/test_plugin_boundary.py`.
- Task code writes only into the run's output folder or the task's `dataset/` in a `derived` root (BE-03, R1).
- The backend runs plugins only through `backend/app/tasks/`; the one library exception is `plugins/voi/` (`engine.py` for interactive previews, `profile.py` to recompute sampling profiles), which `backend/app/voi/` imports lazily. Plugin UI lives in `frontend/src/plugins/<name>/`.

**Tests:** in `backend/tests/`, named after the plugin (`test_dicom*`, `test_analyzers.py`, `test_nnunet*`, `test_radiomics_scheduler.py`, `test_runner*`, `test_gpu*`, `test_supervised*`, `test_voi*`, `test_plugins.py`). Runner safety gate: `make test-runner`; host effects: `make test-host`.

**Change together**
- `task*.json` settings ↔ the schema-driven task form (`frontend/src/features/tasks/`) ↔ the owning domain doc.
- `plugin.json` ↔ `docs/domain/PLUGINS.md` §Manifest.
- Runner, GPU or supervised behavior ↔ `docs/domain/SEGMENTATION_RUNTIMES.md` and the active P7g plan (`docs/INDEX.md` §Active plans).
- DICOM discovery or conversion ↔ `docs/domain/DICOM_CONVERTER.md` and the active DICOM plans.
- `dicom/task.json` settings ↔ `rw_dicom/task_settings.json` (`make gen-dicom-schema`; a test fails on drift).

**Read more:** protocol and runtimes `docs/domain/TASKS.md`; manifest and catalog `docs/domain/PLUGINS.md`; nnU-Net `docs/domain/SEGMENTATION.md`; analyzers `docs/domain/ANALYZERS.md`.
