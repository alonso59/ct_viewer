# Platform programme: wave sequencing, plans and status (archive)

Scope: the wave table, the HPC branch notes and the Wave 1 to 5 plans and status paragraphs, moved verbatim from `product/PLATFORM.md` on 2026-12-19 after Waves 0 to 5 closed (2026-12-01). The archived WAVEn-REPORT files cite these sections as `PLATFORM.md §Wave N plan`; they are here now.
Read when: never, unless a task says so (frozen history; the reports in this folder hold the evidence, open work in ROADMAP).
Depends: product/PLATFORM.md.

## Waves

Owner sequencing (2026-11-29). The assessment's own wave numbers differ; its steps are re-bucketed here. Efforts are the assessment's inferred person-day ranges, not measurements.

| Wave | Goal | Assessment steps | Effort (inferred) |
|---|---|---|---|
| 0 | Governance, CI, safety nets, characterization, critical containment | H1, S1..S7, SEC1, SEC4(a), runner discovery part of SEC5, docs part of PUB | 18-40 |
| 1 | Artifact identity, review validity, provenance; recoverable execution for M1 | E1, B2, B3, B4, I1, I3, I4, H2, H3, builtin exclusivity (B1), S20 | 45-75 |
| 2 | Domain-independent core and generic data model | X1, X2, X4, X5, E2, E3, E4, P1..P3, P6 | 30-50 |
| 3 | Internal extension architecture, optional capability registration | C3 Option 0 gates, P4, P5, X3 | 15-30 |
| 4 | Research workbench UX, collaboration, onboarding | UX audit 2026-11-27 §4, S13..S15 | not estimated |
| 5 | Deployment portability, security completion, HPC validation | X6, I6, I7, SEC2, SEC3, SEC3b, SEC4(b)(c), runner environment pass-through list (SEC5), HPC rebase and real SLURM acceptance | 25-45 |

Cross-cutting in every wave: security, HPC verification, documentation and tests.

Independent packages that can run in parallel without touching the same files: Wave 1 provenance record (tasks) and review binding (curation); Wave 2 frontend vocabulary (X3, X4) and backend boot hygiene (X1, X2); publication hygiene (licence audit, history scan) at any time; real SLURM acceptance on the HPC branch at any time, on hardware.

## HPC branch

`origin/hpc-slurm-app` at `78d15bc` is 30 commits ahead of `main` and 13 behind; the local branch of the same name is an older `3d845b7` (25 commits behind its remote). Both refs are preserved untouched. A trial merge into `d091ebd` (discarded) touches 131 files with textual conflicts in 13: `backend/AGENTS.md`, `backend/app/api/v1/__init__.py`, `backend/app/radiomics/models.py`, `backend/app/radiomics/service.py`, `backend/tests/openapi.snapshot.json`, `docs/adr/README.md`, `docs/backend/API.md`, `docs/domain/TASKS.md`, `docs/product/ROADMAP.md`, `frontend/e2e/g3-review.spec.ts`, `frontend/src/api/mock/recorded.json`, `frontend/src/api/schema.d.ts`, `plugins/AGENTS.md`. Shared execution files auto-merge but change on both sides: `backend/app/main.py`, `backend/app/projects/models.py`, `backend/app/projects/service.py`, `backend/app/tasks/driver.py`, `backend/app/tasks/records.py`, `plugins/runner/*`, `scripts/rw-native.py`, `scripts/rw-runner.py`.

ADR numbering: the branch adds 0055 to 0058 (app as SLURM job, storage locations, one settings file, CPU tasks as scheduler jobs) and renames main's accepted 0055 and 0056 to 0059 and 0060, numbers main has since used. Resolution: at rebase the branch's ADRs become 0063 to 0066 and main's numbers stay (`adr/README.md`).

Verification on 2026-11-29, locally with the CI lock: runner gate `make test-runner` 155 passed; backend unit suite 1600 passed; the branch's frontend unit tests were not run (its 3.4.1 lockfile was not installed). These use fake schedulers only; they are not SLURM validation. Real validation needs a cluster account with `sbatch`, `squeue`, `scancel` and `sacct`, a GPU partition, a shared filesystem visible to the login and compute nodes, and the owner's site policy for long-running jobs. The branch never ran in CI: the workflow runs on pushes to `main` and on pull requests only.

## Wave 1 plan

Implements ADR-0068 and the M1 recoverability items. Every step is additive, has its own test and leaves the previous release able to read what it writes.

1. **Logical vs revision identity.** Keep `seg_id`, `item_id`, `import_id` as logical ids. A segmentation set's revision is its `artifact_id` (the import or run that produced it, already persisted, R06-M03) plus a content digest of its member files. Re-import under an existing or removed `seg_id` creates a new revision of the same logical set. Alternative A: refuse re-import under a removed `seg_id` without an explicit new name (simplest, changes a workflow). Alternative B: allow it and bind decisions by revision (recommended; no workflow change).
2. **Content fingerprinting.** Full SHA-256 of the files a decision or run used, computed in job workers, cached by `(path, size, mtime_ns, inode)` and invalidated on change; the existing quick fingerprint stays for change detection only. Cost: the "Compute full hashes" action already measures this; budget it on the PanTS-scale project (8,901 scans) before enabling by default.
3. **Review-to-revision binding.** The server writes `context.bind = {seg_artifact_id, mask_sha256, image_sha256}` for the decided set, ignoring client values for those keys; turns the three review strict xfails into passing tests.
4. **Legacy classification.** A read rule, not a migration: events without `bind` are `legacy-unverified`; events whose bound digest differs from the current revision are `earlier-content`. Dry-run report first (counts per project); state-changing use only after D9.
5. **Actor kind.** Server-recorded `actor = human | agent | system` from the request path (CTFlow agent origin, scripts, UI); reports never count `agent` or `system` as human review.
6. **Lineage.** A per-run provenance sidecar `rw-provenance/1` listing input revisions (artifact id and digest), task manifest hash, task code digest (files under the plugin folder), release commit, lock digest, parameters and host facts; amend-only.
7. **Resume policy.** A resume whose code digest, manifest hash or environment differs from the attempt it continues is refused with an actionable message; an explicit per-run exception is recorded in the sidecar.
8. **Recoverable execution.** Rebuild a broken process pool and fail only the affected job (H2); keep builtin exclusivity until the worker returns; kill the process group of unsupervised external tasks.
9. **Compatibility and migration.** Store a format corpus (one project per release tag available) and test that HEAD opens it and the previous release opens what HEAD writes (MG-01..04).
10. **Regression tests.** Flip the strict xfails; add tests for each record, the read rule and the resume refusal.
11. **Performance.** Measure full hashing and the read rule on the largest available synthetic and owner-provided anonymized projects; no default-on hashing until measured.

Acceptance: the four integrity strict xfails pass; a decision on a re-imported set reports `earlier-content`; a resume after a code change is refused unless excepted; the previous release opens every new file; the H2 crash experiment leaves later jobs working; full gate green in CI.

### Wave 1 status (2026-11-29, branch `wave1/integrity-recoverability`)

Done, each with a test that fails on the previous code: steps 1 (Alternative B, read-time revision from the producing import or run; no persisted change), 3, 4 (report only; D9 open), 5, 6, 7, 8 (pool renewal, builtin exclusivity, process groups), 9 (corpus; reverse check by hand), 10, S3, S20, I3 (row order). Measured (step 11, synthetic only): a decision with mask hashing 4.4 ms median (31 ms worst, cold cache), the binding report over 9,040 decisions 119-188 ms; no owner-provided anonymized project was available, and full image hashing stays off by default.

Not done in Wave 1, carried forward: step 2's default-on full image hashing (needs the PanTS-scale budget); I1 amendments journal for recycle and restore; I4 read-only verifier; H3 remainder (refuse `limits.gpus > MAX_GPUS`, one `start()` per poll, pause deadline); analyzer builtin entries polling cancel; cancel HTTP returning before the worker stops; a UI action for resuming with accepted changes (the API and CTFlow have it); the provenance sidecar for radiomics runs and workspace-scope runs. The acceptance line "full gate green in CI" passed on 2026-11-29 on the pushed branch (https://github.com/alonso59/ct_viewer/actions/runs/46266264429, second attempt after one intermittent cohort spec timeout).

## Wave 2 plan

Owner set (§Waves): X1, X2, X4, X5, E2, E3, E4, P1, P2, P3, P6. X3 (frontend runtime moves) and the frontend zero-plugin build check stay with Wave 3; X6 with Wave 5. Structural steps change no persisted data and no URL; data-model steps are read-side or additive.

1. **X1 cycle cut.** Package import graph without cycles except `ingest ↔ sources`; services never import the AppContext; OpenAPI unchanged.
2. **P6 boundary.** Plugins never import `app`; `rw_dicom` imports neither `app` nor `plugins`; the core imports plugin code only from the core libraries, plus a listed set that may only shrink.
3. **P1 rules.** Phase rules are a required argument; no pack id in the core except the format 2 migration's historical meaning.
4. **P2 packs.** One loader through the plugin registry from the configured root; a missing applied pack is reported, never replaced by `generic`.
5. **P3 protocol.** One definition of the run-protocol names, or both definitions pinned equal.
6. **X2 guard and degraded mode.** Extension-owned routers answer 404 problem JSON when their plugin is absent; the core imports and runs without `rw_dicom`, with the converter and the analyzers built on it reported unavailable.
7. **X5 gate.** The zero-plugin and DICOM-absent tests are ordinary tests in `make check`.
8. **E2** unpaired VOI side `-`; **E3** numeric scan order; **E4** pairing keys with `instance`, dropped rows reported, one effective-phase rule.
9. **X4** phase options from the project vocabulary.

Acceptance: the layering and boundary tests pass; the OpenAPI snapshot is unchanged by X1, X2, P1, P2; every route of an absent extension answers 404 problem JSON; the app boots with an empty plugin folder and without `rw_dicom`; a project vocabulary such as NC, CM, NG, EX is offered in full; dashboard pairing reports the rows it leaves out; full gate green in CI.

### Wave 2 status (2026-11-29, branch `wave2/core-data-model`)

Done, each with a test that fails on the previous code: X1, P6, P1, P2, X2, X5 (backend), E2, E3, E4, X4. P3 is done as a parity test, not a single definition.

Decisions taken inside the approved direction (owner review pending): records the core reads move to `app/review`, services keep writing them; the index import receives the variable catalog and Open mode the DICOM converter from their callers; `rw_dicom` follows §Classification (the core runs without it) while P6 lists it as a core library the core may import lazily, and the core keeps its own copy of the task settings code, pinned equal to the converter's; routers owned by radiomics, dashboards and VOI are gated, curation and labeling are treated as core; a missing applied pack refuses only tasks whose settings schema has `target_profile` when the run sets none, and a format 2 file that needs the pack is not migrated; the phase pairing key keeps no `scan_idx` (a phase pair spans two scans), so repeated scans are counted in `n_dropped` instead.

Not done in Wave 2, carried forward: a single run-protocol definition (needs `plugins/` on the production import path: `Dockerfile`, `scripts/rw-native.py`, contested with the HPC branch; Wave 5); the frontend zero-plugin build check and plugin isolation rule (Wave 3, with X3); the three listed core imports of extension code (DICOM task entry, VOI engine and profile; Wave 3); remaining frontend domain constants (nephrographic-first scan, thumbnail phase priority, kidney window, the labels view's ccRCC text; Wave 3 or 4); open-vocabulary phase suggestions until the index lists the values in use; two unpaired VOIs of one scan share an item id (VOI-13; widening needs an ADR); the lesions table's `side` semantics (R05-M03). The acceptance line "full gate green in CI" passed on 2026-11-29 on the pushed branch (https://github.com/alonso59/ct_viewer/actions/runs/46266268743).

## Wave 3 plan

Owner set (§Waves): the C3 Option 0 gates not yet in place (P4, P5), X3, and the extension seams of §Classification (VOI engine behind an interface, DICOM task entry through its manifest, radiomics registered through the extension contract). Entry: Waves 0 to 2 merged, `hpc-slurm-app` rebased on `main` (O-2). Owner request (2026-11-30): close the open items of Waves 0 to 2 that fit before Wave 4.

0. **HPC rebase (O-2).** `hpc-slurm-app` rebased on `main` in a new branch, the original kept; its ADRs renumbered 0063 to 0066; runner gate and full gate green; draft pull request. Real SLURM acceptance stays Wave 5 (needs a cluster).
1. **Safety net (S2, part).** Characterization of the identifiers and the SPA URL table X3 can break: full item and case id sets after import and reindex, curation-state snapshot, deep links and saved layouts.
2. **P4.** The event store refuses an unknown namespace before writing (no file created).
3. **P5.** Every loaded task has an owner that is a loaded plugin or named core; the frontend's registrations equal each plugin's `contributes`; a missing plugin shows an "unavailable" notice instead of nothing.
4. **X3.** The generic event-store runtime and the shared cells and widgets move from plugins into core `lib/`; lookups use `registry.has`; tabs of a missing plugin are kept; frontend `tsc` passes with every plugin folder removed (the zero-plugin check becomes a required test).
5. **Extension seams.** The DICOM worker resolves its task entry from the manifest; the VOI engine and profile sit behind an interface the core imports nothing from; radiomics runs register through the task contract with the provenance record (Wave 1 carry-over).

Carried over from Waves 0 to 2 and closed in Wave 3: the event stream's first connection refreshes what it may have missed (found by the cohort spec); analyzer builtin entries poll cancel; full image hashing on by default after an index (W1-P measured: minutes on PanTS); provenance record for workspace-scope runs; the intermittent two-reviewer spec investigated; the decision badge for earlier content (D9, annotate only); the frontend domain constants (nephrographic-first scan, thumbnail phase priority, kidney window, labels text); I1 amendments journal for recycle and restore; I4 read-only verifier.

Stay in their wave, with the reason: a single run-protocol definition, the `workspace.json` migration and rollback, the runner environment pass-through list, the GPU sandbox (D-Bus) and the framing policy (D16) belong to Wave 5 (deployment and security); the cancel request returning before the worker stops and the UI for resuming with accepted changes belong to Wave 4 (UX); the stricter root rules ship in Wave 5 with the owner's root list (O-3, 2026-11-30: the six source folders found by the pre-check; a read-only check found all 23 registered projects, archived included, with their project folder and every source inside them; sources stay read-only, R1; the rules must keep each dataset's `.workbench` folder reachable, and the release check refuses a root list that would leave a registered project outside); widening the unpaired-VOI identity needs its own ADR; the licence waits for the audit (O-1).

Acceptance: P4 and P5 tests pass; frontend `tsc` passes with every plugin removed and is required in `make check` and CI; the core imports no extension module (the PLG-11 list is empty); deep links and saved layouts unchanged; the HPC branch rebased with its gates green; each carried item closed with a test that fails on the previous code; full gate green in CI.

### Wave 3 status (2026-11-30, branch `wave3/extension-boundaries`)

Done, each with a test that fails on the previous code: steps 1 to 5, and from the carried items the event stream's first-connection refresh, analyzer cancel, full hashing after every index, provenance for radiomics and workspace-scope runs, the earlier-content badge (D9), the frontend phase and thumbnail constants, and the recycle and restore amendments journal (I1). The intermittent two-reviewer spec was a Firefox software-WebGL delay in CI, fixed in Wave 1's merge. Step 0 is a merge, not a rebase (the HPC branch already contains merges from `main`, so a rebase replays them); the result is the draft pull request `hpc/integration` with the runner gate and the local full gate green; the original branch is untouched.

Decisions taken inside the approved direction: a radiomics run whose code or settings changed since its first attempt records the change and resumes (refusing would strand runs interrupted by a deploy; the refusal with an exception path moves to Wave 4 with the resume UI); the kidney window stays as one of the five standard window presets (it is never a default); the HPC branch's ADRs take 0063 to 0066 and its API rows 87 to 89; main's request guard runs before the scheduler job's sign-in gate and the job adds its node name to the allowed hosts.

Not done in Wave 3, carried forward: the I4 read-only verifier, the effective counts in run views (I1 display), the resume UI with accepted changes and the radiomics and workspace-run refusal, the cancel request returning before the worker stops, and open-vocabulary phase suggestions go to Wave 4; the items listed as staying in Wave 5 above are unchanged.

## Wave 4 plan

Owner set (§Waves): research workbench UX, collaboration and onboarding (UX audit 2026-11-27 §3, §4; S15), plus the items Wave 3 carried. Entry: Wave 3 merged. The wave is split: 4a needs no new product decision and starts at once; 4b changes the information architecture or the review model and waits for owner decisions (programme tracker, Decide).

4a, in order:

1. **Audit bugs.** B2 Home lists only conversion runs whose dataset folder still exists; B3 a phase code without a translation shows the code, never the i18n key; B4 a task with its own command is not listed again as "Run …"; B5 `voi.extract` is not a conversion; B6 the embedding legend never covers the axis name; B7 a path that failed to open offers no project creation; B9 the DICOM-tags toggle is not truncated and the design reference leaves the user Help menu. S15: a thumbnail is regenerated when its mask, window or label colours change.
2. **Carried items.** The I4 read-only verifier (hash chains and recorded digests checked, nothing written); effective counts in run views after recycle and restore (I1 display); the resume UI with accepted changes, and with it the refusal of radiomics and workspace runs whose identity changed; the cancel request answers before the worker stops; phase suggestions from the values in use.
3. **Quick wins (audit §8 wave 1).** One curation form (the left view shows progress and queue only); the slice bar (filled track, editable index, mm on hover); glossary tooltips for code chips from the pack vocabulary; system events in History instead of Comments; the file picker's editable path bar with type-to-filter.

4b, after owner decisions: the activity-bar consolidation (audit §4.2), the context-aware Inspector, the Settings editor with schema-driven plugin sections and per-project enable (§4.6), the Data browser tab (§4.3), anchored comments with threads, multi-observer mode with blind review and agreement (§4.4), sample data in core (needs a licence-clean case), drag and drop.

Acceptance (4a): each bug and carried item has a test that fails on the previous code; no persisted format changes without a migration test; deep links and saved layouts unchanged (UI-31 snapshot); full gate green in CI.

### Wave 4 status (2026-11-30, branches `wave4/workbench-ux` and `wave4/quick-wins`)

4a done, each with a test that fails on the previous code except the visual B6: the audit bugs B2 to B7 and B9, S15, the five carried items (cancel answers at once, TSK-21; resume with accepted changes, radiomics refusing like tasks; the read-only verifier, TSK-22; run lists counting later edits; phases in use for an open vocabulary) and the decision-free quick wins (slice bar, editable path bar). Decisions inside the approved direction: workspace conversions keep recording a changed identity (the converter verifies each unit on resume); the verifier is a tool; effective counts are a note, not a rewrite. Not done: the quick wins that need 4b decisions (one curation form, system events in History, glossary labels), mm on hover and mask ticks on the slice bar. 4b waits for the owner decisions W4-IA, W4-INS, W4-SET, W4-DB, W4-OBS, W4-CMT and W4-SAMPLE (programme tracker).

Wave 4b (2026-11-30, pull requests 18 to 23): the owner chose the recommended option of all seven decisions; six slices built them (WAVE4-REPORT §H): sample CT and system events in History; the Inspector follows the tab with one curation form; seven activity-bar entries; the data browser; plugin settings, details and a per-project switch (ADR-0071); comment threads, blind review, assignments and agreement (ADR-0072). Closed 2026-12-01: the slice bar shows the hovered slice in mm and where the mask is (pull request 46), and code chips take their names from the pack glossary (API-28, pull request 47); the searchable settings editor and drag and drop moved to the next-wave backlog, each to be specified first (owner decision 2026-12-01).

## Wave 5 plan

Owner set (§Waves): deployment portability, security completion and HPC validation: X6, I6, I7, SEC2, SEC3, SEC3b, SEC4(b)(c), the runner environment pass-through list (SEC5), the HPC integration and real SLURM acceptance; with the items earlier waves kept here (single run-protocol definition, `workspace.json` migration and rollback, H3 remainder, GPU sandbox, framing policy D16, the stricter root rules with the owner's six source folders). Entry: Wave 4 merged. Effort (assessment, inferred): 25-45 person-days. Order: the HPC branch first, because X6, the protocol definition and H3 touch the same runner and deployment files.

1. **HPC integration (O-2).** Bring `main` (Waves 3 and 4) into `hpc/integration`, runner and full gates, owner review of pull request 13, merge. Deploy note kept: an interrupted nnU-Net run is refused on resume until the changes are accepted.
2. **Roots (SEC4 b, c; O-3).** Refuse a data root that contains the workspace or the managed derived root (unless they sit behind a hidden folder, the OPS-15 home layout); a dot-directory deny rule in the path guard, keeping each dataset's `.workbench` folder reachable (no exemption list: the root pre-check found no source under a hidden folder); the deploy and release checks refuse a root list that would leave a registered project (archived included) outside it. The six source folders found by the read-only pre-check become the production roots at the owner's next deploy; sources stay read-only (R1).
3. **Side-effect-free reads (SEC2).** `GET /projects/{pid}` writes nothing; the app reports an open explicitly, so the list's "last opened" still updates.
4. **Roots listing and shared links (SEC3, SEC3b).** `/roots` goes through the path guard; project scripts that shadow shipped or workspace names are badged and need opting in. An imported bundle gets a fresh view token, so the sender's link stops at the receiver (intended).
5. **Runner environment (SEC5).** CPU and supervised tasks receive an allowlisted environment; the deployment file names what else passes through (the variables operator-configured nnU-Net needs), so the earlier blanket allowlist that broke it is not repeated; access-log scrub.
6. **Framing policy (D16, test first).** Characterize what the app loads (scripts, workers, WebGL, blobs, fonts; no CDN, R5), then serve a Content Security Policy and `frame-ancestors 'none'`, report-only first if the owner prefers.
7. **Deployment (X6).** `rw-native.py`: readiness from the tasks a runner advertises (not a fixed nnU-Net task); deploy compares the environment with `rw-lock.sha256`; `release.json` records the source tree; rollback checks for active work first.
8. **Formats (I6).** `schema_version` on new lines of the tolerant namespaces (phase, recycle journal, labeling); a `workspace.json` migration path; the format corpus checks the previous release against HEAD files and the `.bak` rollback.
9. **One run-protocol definition.** The backend and the task side share one definition once `plugins/` is on the production import path (after step 1).
10. **H3 remainder.** Refuse `limits.gpus > MAX_GPUS`; one `start()` per poll; a pause deadline.
11. **GPU sandbox (RB9).** Contain the user D-Bus escape of GPU tasks, or keep it disclosed, per the owner's decision.
12. **Peer-UID check (I7).** With a second local account: requests from another user are refused, or the failure is documented.
13. **Real SLURM acceptance.** The open Marvin items (M3, M4, M7, M8, M18) on the reference cluster, in a window the owner and the site schedule.

Acceptance: each step has a test that fails on the previous code (host effects in `make test-host`, cluster checks in ops/HPC_ACCEPTANCE.md); the previous release opens every file HEAD writes; production start still works with the owner's roots; full gate green in CI; the HPC branch merged; the cluster acceptance recorded, or its open items named with the reason.

Owner decisions taken 2026-11-30 (programme tracker): W5-HPC review the HPC branch now and merge it as step 1; W5-ROOTS refuse at start and in the release check (no warning release); W5-ENV a fixed allowlist plus a pass-through list in the deployment file; W5-CSP enforce once the characterization passes; W5-GPU contain the escape in Wave 5; W5-UID no second account, so step 12 is recorded as not run; W5-SLURM the owner arranges a cluster window (dates pending). O-5 is reversed: one shared server on a trusted network becomes a supported M2 mode, so the wave gains step 14.

14. **Collaborative laboratory server (O-5).** A deployment profile for one shared server on a trusted network: the native release bound to a named host, the host allowlist and data roots it needs, no accounts (R2: anyone who reaches the port can write, reviewer names are stamps), and a start check that refuses a non-loopback bind without the profile. Tests: the profile starts, a request by the server's name is accepted, an unlisted host is refused.

Wave 5 status (2026-12-01, pull requests 13 and 24 to 40; WAVE5-REPORT): steps 1 to 12 and 14 merged with CI green. Step 11 is contained where the host allows user namespaces; on the owner's host the session bus stays reachable and each GPU run reports it (an administrator change closes it). Step 12 is recorded as not run (W5-UID). Not done: step 13, real SLURM acceptance, waits for the owner's cluster window (W5-SLURM); S2 sensitive view-link exports stay open. Two Firefox CI failures may hide product bugs (a dropped click on the label editor, a side-bar click overridden after a page load); the tests now retry (WAVE5-REPORT §E, §G). Closed 2026-12-01 with step 13 open (owner decision W5-SLURM): the cluster acceptance moves to the next-wave backlog.

Wave 0 closed 2026-12-01: its last exit criterion, characterization of the architecture-critical workflows, passes with the session golden (TST-29) and the radiomics table golden (TST-30), pull request 45.
