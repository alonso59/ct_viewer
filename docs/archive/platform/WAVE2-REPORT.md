# Wave 2 report: domain-independent core and generic data model

Frozen record of Wave 2 of the platform programme (ROADMAP phase PX, PLATFORM.md §Wave 2 plan and §Wave 2 status). Branch `wave2/core-data-model`, stacked on `wave1/integrity-recoverability` (`5af6ca6`). Written 2026-11-29. Nothing was pushed, merged or deployed; production (`127.0.0.1:5180`) was not touched. All data used is synthetic.

## A. Summary

| Commit | Change | Step, finding |
|---|---|---|
| `03b2f0a` | The 12-package backend import cycle is cut to the documented `ingest ↔ sources` pair: curation and label records move to a low `review` package, the read-time phase join and the relink check into `ingest`, the DICOM series probe into `sources`, counting into `projects`; the index import receives the variable catalog and Open mode the DICOM converter from their callers. The layering test fails on any other cycle and on any service reading the AppContext. OpenAPI unchanged | X1; R02-F01, CP-21..26 |
| `a8215c9` | Plugin boundary test: plugins never import `app`, `rw_dicom` imports neither `app` nor `plugins`, the core imports plugin code only from `rw_dicom`, `plugins.protocol`, `plugins.runner` plus three listed sites that may only shrink; backend and task-side run-protocol names pinned equal | P6, P3 (parity); PLG-11 |
| `83b191f` | Phase rules are a required argument (no ccRCC default); packs load once through the plugin registry from the configured root; an invalid `pack.json` is listed; an applied pack that is not loaded refuses tasks that would fall back to the generic organ profile, and a format 2 file that needs it is not migrated | P1, P2; CP-08, CP-10, CP-11; PLG-12 |
| `edea542` | The core imports and runs without `rw_dicom`: task settings code is core code pinned equal to the converter's copy, no module-level DICOM import remains, a builtin task whose entry needs a missing package is listed unavailable with the reason. Routers owned by radiomics, dashboards and VOI answer 404 problem JSON while their plugin is absent (VOI answered 500). The RP1 strict xfail is an ordinary test | X2, X5 (backend); RP1, R04-F05; PLG-13, TSK-19 |
| `750d853` | Scan indexes sort by number everywhere scans are listed; `voi.extract` writes side `-` for an unpaired organ, the importer accepts it without `ambiguous_side`, the case filter `has_voi` counts it | E3, E2; R06-F03, R06-F05; VOI-17 |
| `8dee572` | Side pairs key on the lesion instance; rows an earlier scan already covers are counted in `n_dropped` (API change, shown in the view); one effective-phase rule for radiomics tables and dashboards | E4; R05-M01, CP-32; DB-12 |
| `fc9b73d` | Every phase picker, filter and palette command offers the whole project vocabulary; the frontend `PHASES` constant is gone | X4; R05-F17, CP-43 (part); PHS-09 |
| `61ba94c` | PLATFORM.md Wave 2 plan and status, traceability, decision register, ADR-0067 status line, ROADMAP | — |

New requirements: PLG-11, PLG-12, PLG-13, TSK-19, VOI-17, DB-12, PHS-09. API change: `ConsistencyResponse.n_dropped` (snapshot and types regenerated; the recorded mock has no consistency exchange, so it was not re-recorded).

## B. Decisions taken inside the approved direction

- **`rw_dicom`.** PLATFORM.md §Classification asks for the core to run without it ("lazy import, DICOM-absent degraded mode"); the assessment's P6 calls it a core library. Both hold: the core may import it (PLG-11), only lazily, and runs without it. The task settings validator and settings hash, which lived only in `rw_dicom.settings`, now have a core copy pinned equal by `test_task_settings_parity.py`; this follows the existing precedent of the converter's schema copy kept equal by a test. Owner confirmation requested (§G).
- **Where records live.** Records the core reads (curation events, reducer and state; label tables and readers) moved to `app/review`; the curation and labeling services stay where they were. Pure moves; no persisted change.
- **Dependency inversion instead of new layers.** The index import gets a `Variables` protocol (rebuild, case values); Open mode gets the DICOM converter as a callable from the API layer. No new package or abstraction beyond these two parameters.
- **Which routers are extension-owned.** Radiomics, dashboards and VOI (ADR-0067 §2 extensions). Curation and labeling are treated as core (review primitives are core in §Classification; labeling is not named there). Owner confirmation requested.
- **Missing applied pack.** Refused only where the old behaviour was silent: a task whose settings schema has `target_profile` and whose run sets none. Project data copied from the pack keeps working; nothing is persisted.
- **Phase pairing key.** No `scan_idx` (a phase pair spans two scans); repeated scans of one phase are counted in `n_dropped`, the lowest scan by number is used.
- **Open vocabulary.** Projects without a pack still get one fixed list of phase suggestions (`frontend/src/lib/phases.ts`) until the index can list the values in use.
- **P3.** A single definition needs `plugins/` on the production import path (`Dockerfile`, `scripts/rw-native.py`, both changed by the HPC branch); done as a parity test now.

## C. Verification

| Check | Result |
|---|---|
| Each new behaviour test against the previous code | Fails before, passes after: package cycle (12 packages), absent-extension routes (VOI 500), import without `rw_dicom` (former strict xfail), packs from the configured folder (old loader read a fixed path), missing-pack refusal (old run used `generic`), side pairs (one pair instead of two), `n_dropped` (absent), project vocabulary (only `NC` offered for NC, CM, NG, EX) |
| OpenAPI snapshot after X1, P6, P1, P2, X2 | Byte-identical (checked after each step) |
| Format corpus (v3.1.4, v3.5.2, v3.6.1, v3.7.1) | Opens at HEAD (in the gate); no persisted format changed except the `side` value `voi.extract` writes, which the previous importer accepts with a warning |
| Dev environment (`:8020`, `:5190`, synthetic) | Health 200; packs from the registry; every builtin task available except radiomics (the dev venv lacks the extra, as before); VOI routes 200; `has_voi` filter 200; explorer loads, only console errors are the known broken fixture thumbnail |
| Full local gate (`make -k check FULL_TESTS=1`, CI lock) | PASS (573 s) at `61ba94c`: backend 1641 passed, no xfail left (the RP1 strict xfail is an ordinary test now); frontend 157 files, 667 tests; dead code, API types, bundle 256.0 KiB of 400; requirements 0 errors, 0 warnings. Runner gate `make test-runner` 144 passed. E2E Chromium with `E2E_PYTHON` set to the CI-lock venv: 72 passed. Firefox not run (local WebGL limit, F-W0-05) |
| CI | PASS | GitHub Actions `verify.yml` dispatched on the pushed branch, 2026-11-29: verify, browser (chromium), browser (firefox) and image all green (https://github.com/alonso59/ct_viewer/actions/runs/46266268743). Wave 0 green on the first attempt (https://github.com/alonso59/ct_viewer/actions/runs/46266260031); Wave 1 green on the second, after one timeout in the cohort clinical-editing spec on Chromium (https://github.com/alonso59/ct_viewer/actions/runs/46266264429) |

## D. Acceptance (PLATFORM.md §Wave 2 plan)

| Criterion | Status | Evidence |
|---|---|---|
| Layering and boundary tests pass | PASS | `test_layering.py`, `test_plugin_boundary.py` |
| OpenAPI unchanged by the structural steps | PASS | snapshot diff empty after X1, P6, P1, P2, X2 |
| Every route of an absent extension answers 404 problem JSON | PASS | `test_routes_of_an_absent_extension_answer_404` |
| Boots with an empty plugin folder and without `rw_dicom` | PASS | `test_platform_characterization.py` |
| A project vocabulary such as NC, CM, NG, EX is offered in full | PASS | `Filters.test.tsx` (explorer); cohort, radiomics, dashboard and palette use the same function |
| Dashboard pairing reports the rows it leaves out | PASS | `test_dashboard_pairs.py` |
| Full gate green in CI | PASS | https://github.com/alonso59/ct_viewer/actions/runs/46266268743 |

## E. Not done, carried forward

| Item | Why | Where |
|---|---|---|
| Single run-protocol definition | Needs `plugins/` on the production import path, files contested with the HPC branch | Wave 5 |
| Frontend zero-plugin build check, plugin isolation rule | Depends on X3 (frontend runtime moves) | Wave 3 |
| Three listed core imports of extension code (DICOM task entry, VOI engine, VOI profile) | Need the extension contract | Wave 3 |
| Frontend domain constants: nephrographic-first scan, thumbnail phase priority, kidney window, the labels view's ccRCC text | Not in the X4 scope (phase options) | Wave 3 or 4 |
| Open-vocabulary phase suggestions | Needs an index list of phase values in use | Wave 4 |
| Two unpaired VOIs of one scan share an item id | `L/R/-` id grammar (VOI-13); widening needs an ADR | trigger-gated |
| Lesions table `side` semantics (R05-M03) | Table format; not a Wave 2 step | later |

## F. Risks

- `voi.extract` code changed (side `-`), so its task code digest changed: resuming a `voi.extract` run interrupted before this change is refused unless the change is accepted (TSK-18, intended).
- The availability check reads each builtin entry's top-level imports; an entry that imports an optional package lazily inside functions is still listed available and fails at run time, as before.
- Two copies of the task settings code: a change to one without the other fails `test_task_settings_parity.py`, by design.
- `n_dropped` changes no number already shown, but side pairs on lesion tables now include every lesion, so those counts can rise.

## G. Owner decisions requested

1. Confirm the `rw_dicom` reading (core runs without it; core library imported lazily; settings code duplicated with a parity test).
2. Confirm curation and labeling as core (not gated when their plugin entry is absent); radiomics, dashboards and VOI as extension-owned.
3. Review PLG-11, PLG-12, PLG-13, TSK-19, VOI-17, DB-12, PHS-09.
4. O-6: the branches are pushed and green in CI; protecting `main` and merging still need you (repository admin).

## H. Check on real projects (2026-11-29, aggregates only)

Four production projects (a kidney project with a 5-code vocabulary and 1,576 review events, two pancreas projects, a TCGA-derived project) were copied without caches into an isolated workspace and served once by the production commit (`d091ebd`) and once by this branch, in-process, with no derived root. Production was only read; a file scan after the runs found 0 files modified under the production project folders and derived root. The probe printed counts and timings only; the copies were deleted afterwards.

| Observation | Kidney (5 codes) | Pancreas, ct-phases (6 codes) | Pancreas, open vocabulary | TCGA, open vocabulary |
|---|---|---|---|---|
| Items, cases (identical old and new) | 600, 105 | 1,783, 198 | 3,150, 40 | 1,282, 199 |
| Vocabulary codes the phase filter could not offer before | 3 of 5 | 4 of 6 | none (open) | none (open) |
| Items whose phase the old filter could not select | 556 (93 %) | 1,591 (89 %) | 4 (values outside the suggestions; unchanged) | 0 |
| Cases the item listing showed out of scan order before | 0 | 54 | 14 | 0 |
| Paired comparison, phase: pairs, rows left out silently before | 1, 1 | no table | no table | 57, 50 |
| Latest mask decisions: current, earlier content, legacy-unverified | 0, 0, 422 | none | none | none |
| VOI rows with side `-` | none (all kidney VOIs L/R) | none | none | none |

Timings did not change materially (boot 254 → 262 ms; case lists within 2 %; the 3,150-item listing 63 → 107 ms for the natural scan order). Every builtin task was available in both runs.

What a user notices: in projects whose study pack or vocabulary is not ccRCC's, every phase can now be filtered, picked and set from the palette (before, about nine of ten items could not be selected by phase); the paired comparison now says how many rows it left out (50 of the TCGA project's rows); scan order changes only where the API order is shown directly (the task item picker, CTFlow), since the explorer and viewer already sorted numerically. Every review decision in production predates the Wave 1 binding, so the binding report can classify none as current or earlier content (input for D9). The rest of Waves 0 to 2 (worker recovery, cancel exclusivity, resume refusal, browser guard, boundaries) is invisible until the failure it prevents.

## I. CI (added 2026-11-29)

The three branches were pushed and `verify.yml` was dispatched on each (no pull request opened):

| Branch | Result | Run |
|---|---|---|
| `wave0/platform-hardening` | all jobs green, first attempt | https://github.com/alonso59/ct_viewer/actions/runs/46266260031 |
| `wave1/integrity-recoverability` | `browser (chromium)` failed once: `cohort.spec.ts` "cohort clinical editing, balance check and timeline events" timed out waiting for the "Clinical & labels" button (71 other specs passed); the re-run of that job passed | https://github.com/alonso59/ct_viewer/actions/runs/46266264429 |
| `wave2/core-data-model` | all jobs green, first attempt | https://github.com/alonso59/ct_viewer/actions/runs/46266268743 |

Firefox and the WebGL viewer specs ran for the first time in this programme (they cannot run on the local host, F-W0-05). The cohort spec passed on Wave 0, on Wave 2 (which contains Wave 1) and locally; it is recorded as intermittent, not fixed.
