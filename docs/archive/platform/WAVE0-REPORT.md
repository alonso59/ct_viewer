# Wave 0 report: platform hardening and safety nets

Frozen record of Wave 0 of the platform programme (ROADMAP phase PX, PLATFORM.md). Branch `wave0/platform-hardening` from `d091ebd` (local `main`, Release 3.7.1 plus two commits not on `origin/main`). Written 2026-11-29. Nothing was pushed, merged or deployed; production (`127.0.0.1:5180`, native conda) was only read (its host and base-URL settings).

## A. Executive summary

**What changed.** Nine implementation commits (one of them withdraws part of an earlier one) and two documentation commits:

- the live source-operations defect (list and new-operation start answered 404 once a record's project was archived or unregistered) is fixed, with a regression test that failed before the fix;
- a browser request guard refuses forged Host headers and cross-origin writes, closing the reproduced cross-origin bundle import;
- the production entry point refuses to start without data roots in native mode too;
- the host runner runs only tasks a `plugin.json` contributes (an environment allowlist was tried, broke the operator-configured nnU-Net path in the full gate, and was withdrawn);
- the two browser specs that kept CI red on 3.7.0 and 3.7.1 are fixed (one stale expectation, one Firefox race) together with the real UI defect behind one of them;
- characterization and strict-xfail evidence pins task identity and reproduces the review-binding and zero-plugin defects;
- governance: owner direction, `AP-01`..`AP-15`, ADR-0067..0070 reconciling C1..C6, decision register, traceability map, HPC record, Wave 1 plan, roadmap phase PX.

**Safer or better verified.** RB4 (live) fixed; RB2 closed for the loopback profile; RB3 closed for empty roots; S6 runner discovery fixed (environment still open); RB9 disclosed accurately; RB8's two failing specs pass locally in both browsers; RB6, S19 and RP1 now have executable evidence.

**Unresolved.** No CI run on the branch (not pushed); `main` has no branch protection; characterization goldens CT-01..CT-14 and an old-format corpus do not exist yet; root-contains-workspace and dot-directory rules wait for the production root decision; the GPU sandbox remains escapable through same-UID services; HPC has fake-scheduler tests only.

## B. Architecture decision register

PLATFORM.md §Decision register is the owner; summary:

| Kind | Items |
|---|---|
| Accepted strategic | Owner direction 1-6 (PLATFORM.md §Direction); ADR-0067, 0068, 0069, 0070 directions |
| Accepted implementation | NFR-19 guard; entry-point root refusal; runner contribution check; API-69 stale-row policy |
| Proposed | Wave 1 record formats and read rules (ADR-0068, PLATFORM.md §Wave 1 plan); SEC2, SEC3, SEC4(b)(c); CSP and framing |
| Deferred | Public SDK and `api: 1`; third-party and packaged extensions; marketplace; write-once runs; sealed formats; id spine; peer-UID or instance secret |
| Superseded or amended | ADR-0004 amended by 0070; ADR-0018 extended by 0067. Numbers 0063-0066 reserved for the HPC branch's ADRs |
| Owner decisions required | §G |

## C. Implementation ledger

| Work package | Commit | Components | Requirements |
|---|---|---|---|
| W0.4 source-operations hotfix | `35751ee` | `api/v1/source_operations.py`, `tasks/source_import.py`, `tasks/source_retention.py`, API.md, DEPLOYMENT.md | API-69, AP-10 (RB4) |
| W0.5 browser guard | `38c2b24` | `core/same_origin.py`, `main.py`, `config.py`, `core/errors.py`, NFR.md, API.md, `.env.example` | NFR-19 (RB2) |
| W0.5 root refusal | `24adbb0` | `scripts/container_app.py`, DEPLOYMENT.md | OPS-03 (RB3) |
| W0.5 runner trust | `6277837`, withdrawn in part by `2d5f658` | `scripts/rw-runner.py`, TASKS.md, SEGMENTATION_RUNTIMES.md | PLG-01, TSK-11 (S6 discovery, RB9 docs) |
| Review fixes | `73b2729` | `core/same_origin.py`, tests, DEPLOYMENT.md, PLATFORM.md | NFR-19, OPS-04 |
| W0.2 CI specs | `0f391c9` | `e2e/g4-radiomics.spec.ts`, `e2e/a11y.spec.ts`, `plugins/dashboard/DashboardEditor.tsx` | DB-01, UI-08 (RB8) |
| W0.3, W0.7 evidence | `df9a7b8` | `tests/test_platform_characterization.py`, `tests/test_integrity_characterization.py` | AP-03..AP-07 (RP1, RB6, S19) |
| W0.1 governance | `6bbedde`, `d1f09b2` | ADR-0067..0070, PLATFORM.md, ROADMAP, INDEX, SRS, VISION, SITE, tracker page | AP-* |

Per-package detail (scope, behaviour, files, tests, compatibility, risk, rollback):

- **W0.4.** Expected: a record whose project is archived or unregistered is listed as stored, `error` names the reason, cleanup stays unverified so retention never expires it; any row whose live state raises `NotFound` is listed as stored; prune skips unreadable records. No record is written or removed by a GET. Compatibility: response model unchanged. Risk: a genuinely broken row now shows an error text instead of failing the page (intended). Rollback: revert the commit (restores the 404).
- **W0.5 guard.** Expected: 400 `host-not-allowed`, 403 `cross-origin-request`; reads, share links and header-less clients unchanged. Compatibility: a server reached by a LAN name needs `PUBLIC_BASE_URL` or `ALLOWED_HOSTS`; production (`127.0.0.1`, `PUBLIC_BASE_URL=http://localhost:5180`) needs no change. Risk: a reverse proxy that rewrites Host without forwarding `Sec-Fetch-Site`. Rollback: revert; no persisted effect.
- **W0.5 roots.** Expected: `refusing to start: ALLOWED_DATA_ROOTS …` from the image and the native unit. Production sets roots, so it starts unchanged. Rollback: revert.
- **W0.5 runner.** Expected: folders without a contributing `plugin.json` are ignored with a warning. All first-party external plugins (`nnunet`, `threshold`) list their tasks. The environment allowlist was withdrawn (`2d5f658`) because operators configure unsupervised tasks through the runner's environment; it returns in Wave 5 with a declared pass-through list. Rollback: revert.
- **W0.2.** Expected: specs follow ADR-0060 routing; the dashboard tab takes the table title once loaded; Firefox waits for editor content before tabbing. No assertion weakened or removed. Rollback: revert.
- **W0.3/W0.7.** Characterization tests describe current behaviour; strict xfails state corrected behaviour and become failures when fixed (remove the marker then). Each xfail was run with `--runxfail` and fails on its asserted property, not on setup.

## D. Verification matrix

All runs are local substitutes on this host with the CI lock (`backend/requirements-ci.lock` synced into a fresh venv, `FULL_TESTS=1` where stated). **No GitHub Actions run exists for this branch.**

| Check | Scope | Result |
|---|---|---|
| Baseline gate | pristine `d091ebd`, `make -k check FULL_TESTS=1` | PASS (665 s); lint, types, tests, dead code, API types, bundle, reqs |
| First baseline attempt | unlocked venv | 2 environment failures (no radiomics extra; newer nibabel, SimpleITK, isal vs the C01 lock pin); discarded in favour of the locked run |
| Branch full gate, first run | `make -k check FULL_TESTS=1` at `d1f09b2` | FAIL: 1 failed (`test_nnunet.py::test_external_runner_registers_indexed_segmentation_set`, caused by the environment allowlist), 1590 passed, 5 xfailed; every other target passed |
| Branch full gate, final | `make -k check FULL_TESTS=1` and serial `make test-runner` at `73b2729` | PASS (578 s): lint, types, backend 1591 passed and 5 xfailed (the strict xfails), frontend 157 files / 666 tests, dead code, API types, bundle, reqs; runner gate 143 passed |
| W0.4 regression | `test_source_operations_stale_project.py` | failed 3 of 3 before the fix (404), 4 of 4 pass after |
| Source-operation suites | 5 files | PASS |
| Guard | `test_same_origin.py` | PASS |
| Root refusal | `test_container_app.py` (native and container mode) | PASS |
| Runner | `test_runner*.py` incl. 1 new | PASS |
| Independent review | read-only agent over the code diff | no critical or high findings; 2 medium and 4 low applied in `73b2729`; websocket scopes are not guarded (no websocket routes exist) |
| Integrity evidence | 4 strict xfails; `--runxfail` shows each fails on its property | as expected |
| Characterization | manifest pins; empty-plugin boot; import without `rw_dicom` strict xfail | PASS / as expected |
| Browser, Firefox | `a11y.spec.ts:81` | before fix 1 of 3 pass; after fix 5 of 5 pass |
| Browser, both | `g4-radiomics.spec.ts` | PASS in Chromium and Firefox |
| Browser, full Chromium | `npx playwright test --project=chromium` at `0f391c9` (guard, hotfix and spec fixes in place) | PASS, 72 passed (11.1 min) |
| Dev environment | `:8020`/`:5190`, synthetic data | stale import listed (200), forged Host 400, cross-origin and cross-site POST 403, UI polling of `/source-operations` 200 |
| Docs | `make reqs`; Sphinx build | reqs 0 errors; Sphinx: no new warning (3 pre-existing orphan pages) |
| HPC branch | `origin/hpc-slurm-app` `78d15bc`, `make test-runner FULL_TESTS=1` | PASS, 155 tests (fake schedulers) |
| HPC branch | backend unit suite `make test FULL_TESTS=1` | backend 1600 passed; frontend tests not run (branch lockfile not installed) |
| Security checks | guard probes, root refusal, runner env and discovery | covered by the tests above; D-Bus escape not re-run (host effect; documented) |
| Compatibility | project formats | only synthesized migration tests exist; no stored old-format corpus (gap) |

Known gaps: CI not run; Firefox viewer-dependent specs cannot render locally (no xvfb, no Docker); real SLURM and GPU not exercised; no production data used, by design.

## E. Risk register

| Risk | Severity | Evidence | Mitigation | Blocks |
|---|---|---|---|---|
| Unsupervised tasks receive the runner's whole environment (S6) | Medium (first-party code) | `scripts/rw-runner.py` | declared pass-through list, Wave 5 | M3 |
| Websocket scopes bypass the browser guard | Low (no websocket routes) | `core/same_origin.py` | guard websockets before adding one | none |
| Review decisions not bound to judged content (RB6) | High | strict xfails; production counts in the assessment | Wave 1 steps 1-4 | M1 |
| No server-recorded actor kind (S8) | High | `curation/service.py` (client `source`, no actor field) | Wave 1 step 5 | M1 |
| Crashed pool worker disables later jobs (RB5) | High | assessment experiment | Wave 1 step 8 | M1 |
| Task identity ignores code; resume across drift (S19) | High | strict xfail | Wave 1 steps 6-7 | M1 |
| No old-format corpus, `workspace.json` not migratable (RB7) | High | migration tests synthesize old files | Wave 1 step 9, Wave 5 | preview |
| CI unverified on the branch; `main` unprotected (RB8) | High | `gh api …/branches/main/protection` → 404 | push the branch, protect `main`, CI-green release rule (O-6) | M1 |
| GPU sandbox escapable via user D-Bus (RB9) | Medium (first-party code only) | assessment V-S1/V-S2 | documented; first-party only until M3 | M3 |
| Data root may contain its own workspace; no dot rule (RB3 rest) | Medium | production root `$HOME` | O-3, then SEC4(b)(c) | preview |
| Collaborative server has no authorization (R2) | Medium | ADR-0004 | O-5 | M2 |
| Patient folder names in source-operation payloads (S3) | Medium | assessment counts | Wave 1 API change | preview |
| MCP visual tools uncommitted on the main checkout send CT montages to an agent (D12) | Medium | `git status` on main | keep out of commits until an ADR (O-7) | any merge of that work |
| HPC divergence grows (S24) | Medium | 30 ahead / 13 behind, 13 conflicts | rebase after Wave 2 (O-2) | Wave 3 |
| IBSI reference values written from memory (S21) | Medium | RADIOMICS.md | owner spot-check | scientific evaluation |
| Production deploy copies the full workspace each time, no retention | Low | assessment R01-M03 | Wave 5 X6 | none |

## F. Wave 1 proposal

PLATFORM.md §Wave 1 plan is the owner: logical vs revision identity (alternatives A refuse re-import, B bind by revision, B recommended), content fingerprinting with a cached full SHA-256 computed in workers, server-written review binding, `legacy-unverified` and `earlier-content` as a read rule with a dry-run report, server-recorded actor kind, an amend-only `rw-provenance/1` sidecar with code and environment digests, refuse-by-default resume with recorded exceptions, the recoverability fixes, an old-format corpus with previous-release round trips, flipped strict xfails, and measured performance before any default-on hashing. Acceptance criteria are listed there.

## G. Owner decision requests

Only what blocks or shapes the next step:

1. **O-6 (now).** Push `wave0/platform-hardening` and open a pull request so CI runs on it; ask the repository admin to protect `main` with the verify and browser jobs required.
2. **O-7 (now).** The uncommitted MCP visual-tool changes on the main checkout return patient-level CT montages to an agent. Keep them out of any commit until an ADR and a PHI rule exist, or drop them.
3. **O-3.** Name production data roots narrower than `$HOME`, so the root-contains-workspace and dot-directory rules can be enforced.
4. **O-2.** Confirm the HPC plan: rebase `hpc-slurm-app` after Wave 2 with its ADRs renumbered 0063-0066.
5. **O-1, O-4, O-5** before the public preview: licence and dependency audit; whether the assessment folder enters git after a hygiene scan; whether the collaborative-server profile is supported in M2.

## Exit criteria

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Approved direction in the architecture docs | PASS | PLATFORM.md §Direction; VISION.md; ADR-0067 |
| 2 | C1..C6 reconciled with existing ADRs | PASS | ADR-0067 (C1, C3), 0068 (C2, C6), 0069 (C4), 0070 (C5); 0004 amended, 0018 extended; owner overrides recorded |
| 3 | Consistent decision register and revised roadmap | PASS | PLATFORM.md §Decision register, §Waves; ROADMAP phase PX; `make reqs` 0 errors |
| 4 | Baseline verification report | PASS | §D: pristine `d091ebd` gate PASS with the CI lock (local, not CI) |
| 5 | Release-critical CI weaknesses addressed or named as blockers | BLOCKED | Red specs fixed and passing locally; no CI run until the branch is pushed; `main` unprotected (O-6) |
| 6 | Architecture-critical workflows have characterization tests | FAIL | Added manifest pins, zero-plugin and integrity evidence; existing DICOM golden and runner safety; CT-01..CT-14 goldens missing |
| 7 | Source-operations defect: regression test and verified fix | PASS | Test failed (404) before, passes after; dev UI polling 200 |
| 8 | Critical security findings: fix, containment or blocking status | PASS | RB2 and RB3 (empty roots) fixed with tests; RB9 and S6 environment disclosed as open with their blocking milestone (§E) |
| 9 | Existing project compatibility evaluated | FAIL | Only synthesized migration tests; no stored old-format corpus (RB7; Wave 1 step 9) |
| 10 | HPC branch preserved, verification requirements documented | PASS | Both refs untouched; trial merge recorded; runner gate 155 and backend 1600 passed; cluster needs in PLATFORM.md §HPC branch |
| 11 | Integrity defects: reproducible evidence and priorities | PASS | 4 strict xfails failing on their asserted property; priorities in §E and §F |
| 12 | No unapproved destructive migration or production change | PASS | Worktree only; production config read only; no data migration, push or deploy |
| 13 | Wave 1 actionable plan with acceptance criteria | PASS | PLATFORM.md §Wave 1 plan |
