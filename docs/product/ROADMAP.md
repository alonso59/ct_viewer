# Roadmap

Scope: phases, exit criteria, progress.
Read when: choosing what to work on next.
Depends: all docs (by ID).

Rules: work in phase order; mark tasks `[x]` when done; stop for user confirmation at every phase exit.
Order: **P7b → P7c → quality audit (all done) → P7d nnU-Net planning → P7e nnU-Net generation → P7f job-safety planning → P7g supervised segmentation jobs → P7h CTFlow console (C0–C7) → P7i standalone DICOM converter → VOI extractor → P7 remote checks → P8 Electron**. P7i does not depend on P7h; its phases were implemented in one pass on 2026-11-03 (owner decision). P7l (agent interface, ADR-0048) is independent of P7k.

## Progress

| Phase | Title | Status |
|---|---|---|
| P0 | Documentation & ADRs | ✅ Done (2026-09-23) |
| P0.5 | UX design system & clickable prototype | 🟨 Built and approved 2026-09-23; curator/researcher walkthrough pending |
| P1 | Backend core: projects, import, index | ✅ 2026-09-23 (verified on `.fixtures/synthetic`; Dataset820 run deferred to P7 on the remote server, command in ops/TESTING.md §Dataset820 import check) |
| P1b | Study variables (backend): profiling, catalog, derived, external table; remove hard-coded `group` | ✅ 2026-09-24 |
| P2 | Frontend shell + explorer | ✅ 2026-09-24 |
| P3 | Viewer (NiiVue) | ✅ 2026-09-24 (synthetic reference; Dataset820 in P7) |
| P4 | Curation + multi-user sync | ✅ 2026-09-24 (human check pending: queue CSV in 3D Slicer) |
| P5 | Radiomics engine + settings + runs | ✅ 2026-09-24 (human check pending: IBSI map vs manual) |
| P6 | Dashboard + guided analysis | ✅ 2026-09-24 |
| P7 | Packaging: test image, E2E, performance | ✅ Closed 2026-11-11 (owner acceptance): Docker image and TST-10 on arm64 and amd64; udocker dropped (ADR-0051); remote checks in §Open after P7 |
| P7b | Sources, derived data, tasks & plugins (ADR-0013..0017) | ✅ 2026-09-24 (exit criterion met; deferred: `plugins/nnunet/`; human checks pending: 3D Slicer orientation, PHI review) |
| P7c | Plugin platform, neutral projects, CT tools, curation & labeling plugins (ADR-0018..0022) | ✅ 2026-09-25 (exit criterion met: `e2e/p7c-exit.spec.ts`; pending plugins VOI extractor and nnU-Net follow) |
| P7d | nnU-Net segmentation planning | ✅ 2026-10-21 (ADR-0032 accepted; Dataset220; 2–4 GPU policy) |
| P7e | nnU-Net segmentation generation | ✅ 2026-10-21 (TST-21 fake CLI, one-case GPU and two-case/two-GPU acceptance) |
| P7f | Supervised segmentation job planning and requirement audit | ✅ 2026-10-22: owner accepted ADR-0033 and authorized P7g |
| P7g | Supervised segmentation jobs, tests first | ✅ Closed 2026-11-11 (owner acceptance): ADR-0034 containment, one/two-GPU inference, catalog and lifecycle verified by tests and on the GPU host; full browser regression and CI image lane in §Open after P7 |
| P7h | CTFlow console: commands, scripts, `ctflow` client (ADR-0041) | ✅ Closed 2026-11-11 (owner acceptance): C0–C7 done 2026-11-03 |
| P7i | Standalone DICOM converter package, per-unit pinning, parallel units (ADR-0042) | ✅ Closed 2026-11-11 (owner acceptance): S0–S8 implemented 2026-11-03; release gates and non-ext4 lanes in §Open after P7 |
| P7j | Deployment options: native, HPC (ADR-0043, ADR-0051, ADR-0063, ADR-0064) | ✅ Closed 2026-11-11 (owner acceptance): native deployed on `john` 2026-11-04; HPC phases 1–4 implemented; Marvin acceptance (OPS-20, OPS-23) in §Open after P7 |
| P7k | Cohort dashboard: K1 read-only grid, K2 clinical & labels, K3 Timeline (ADR-0045/0046, COHORT.md) | ✅ K1–K3 2026-11-05, exit accepted by the owner (ADR-0049 for K3); COH-11 not built. Accepted 2026-11-04; independent of P7g–P7j (owner decision) |
| P7l | Agent interface: agent origin, CTFlow commands, batch reassign, `rw-mcp` (ADR-0048) | ✅ 2026-11-05 (owner accepted the exit); independent of P7k |
| P7m | Analysis tables for the dashboard; VOI lesion measurement and training profile (ADR-0060, ADR-0061) | 🟨 T0–T4 done; 3.7.0 deployed 2026-11-20 (`native-20261120-7fa7d6f`); research loader done; owner walkthrough (T5.1) pending |
| PX | Platform programme: waves 0–5 toward milestones M1–M3 (ADR-0067..0070, PLATFORM.md) | ✅ Waves 0–5 closed 2026-12-01 (pull requests 10–49, CI green; reports in `docs/archive/platform/`); Wave 5 closed with its real SLURM acceptance open (owner decision W5-SLURM); M1 accepted by the owner 2026-12-02; latest release 3.11.1 (tag `v3.11.1`); the next wave is not planned yet (PLATFORM.md §Next-wave backlog) |
| P8 | Electron shell | ⬜ Pending start (P7 closed 2026-11-11, R6) |

Runbook steps 0–3 (bootstrap and parallel lanes) integrated 2026-09-23..24.
Lanes (branches and owned paths per step): ops/AGENT_RUNBOOK.md §Lanes.

## Phases

Finished phases and the done items of open ones (tasks, exit criteria): `docs/archive/v3/ROADMAP-done.md` — P0, P1, P1b, P2, P3, P4, P6, P7c, the native phase selection (ADR-0026) and dataset.jsonl (ADR-0025) amendments, all done 2026-09-23..25; P7, P7b, P7d–P7l, the VOI extractor plugin, runner registration of managed datasets, the quality audit and the v2 → v3 migration table. Below: only phases with open items.

### P0.5 — UX design system & prototype (ADR-0010)
- [ ] Walkthrough with a curator and a researcher: open case → review → mark status → next case; configure → run → open outlier
**Exit:** user approves the look, layout and the main flows; design changes are reflected in UI_SHELL.md.

### P5 — Radiomics
- [ ] **Human check:** spot-check `backend/app/radiomics/ibsi_map.json` codes and the extended phantom reference values against the IBSI manual (written from memory by an agent); run the IBSI CT phantom (TST-06 part 2) once the dataset is available
**Exit:** TST-06 passes for the compliant features; a run over the fixtures is reproducible (NFR-15).

### P7m — Analysis tables and VOI lesion profile (ADR-0060, ADR-0061, TABLES_PLAN.md)

Steps as TABLES_PLAN.md; owner confirmation between steps.
- [x] T0 ADR-0060, ADR-0061 and the plan accepted (2026-11-20)
- [x] T1 Analysis tables in the backend, no visible change (2026-11-20)
- [x] T2 Lesion measurement in `voi.extract` (parity with Dataset421: 179/179 VOIs, 182 lesions; 2026-11-20)
- [x] T3 Training contract: lesion catalog, sampling profile, fingerprint, profile endpoints (2026-11-20)
- [x] T4 Frontend: VOI Lesions & profile tab, dashboard over tables (2026-11-20)
- [ ] T5 Release 3.7.0 (deployed 2026-11-20) and the research loader (done); owner walkthrough on Kidney_ukb pending
**Exit:** on Kidney_ukb, one `voi.extract` run gives the three training files and a lesion table the dashboard analyzes; a training config samples patches from that run; radiomics runs and saved analyses behave as in 3.6.1.

### PX — Platform programme (ADR-0067..0070)
Owner-approved direction and sequencing 2026-11-29; milestones, principles and the decision register: PLATFORM.md; wave plans and status: `docs/archive/platform/WAVE-PLANS.md`. One wave at a time; stop for owner confirmation between waves. Cross-cutting in every wave: security, HPC verification, docs and tests.
- [x] Wave 0 work packages W0.1–W0.7 on branch `wave0/platform-hardening` (report: Wave 0 report, `docs/product/wave-tracker.html` for status)
- [x] Wave 0 exit: owner review done and CI green (2026-11-29); merged into a protected `main` 2026-11-30
- [x] Wave 1: artifact identity, review validity, provenance, recoverable execution on branch `wave1/integrity-recoverability` (WAVE-PLANS.md §Wave 1 status lists what is carried forward)
- [x] Wave 1 exit: record formats accepted and CI green (2026-11-29); merged 2026-11-30
- [x] Wave 2: domain-independent core and generic data model on branch `wave2/core-data-model` (WAVE-PLANS.md §Wave 2 status lists what is carried forward)
- [x] Wave 2 exit: decisions accepted and CI green (2026-11-29); merged 2026-11-30
- [x] Wave 3: extension boundaries and the open items of Waves 0–2 on branch `wave3/extension-boundaries` (WAVE-PLANS.md §Wave 3 status)
- [x] Wave 3 exit: CI green and merged (pull request 14)
- [x] Wave 4: research workbench UX (4a pull requests 15–17, 4b pull requests 18–23; WAVE4-REPORT)
- [x] Wave 5: deployment portability, security completion, HPC integration (pull requests 13, 24–41; WAVE5-REPORT)
- Wave 5 step 13 (real SLURM acceptance) stayed open when Wave 5 closed (W5-SLURM): tracked in §Open after P7, (P7j) Marvin acceptance
- [x] M1 accepted by the owner 2026-12-02, after a review of main on a copy of the production workspace (two fixes, pull request 50; inline styles, ADR-0075)
- [x] Release 3.8.0: tag `v3.8.0`, format corpus `v3.8.0`; v3.7.1 opened a project 3.8.0 wrote and its rollback copy (reverse check, 2026-12-02)
- [x] Release 3.8.1: a run may use every GPU of the server (ADR-0076), tag `v3.8.1`
- [x] Release 3.9.0: cleanup Waves 0–8 (routes without a caller retired, ADR-0077) and the Islands identity (ADR-0078); tag `v3.9.0`, format corpus `v3.9.0`; v3.8.1 opened a project 3.9.0 wrote and its rollback copy (reverse check, 2026-12-14)
- [x] Release 3.9.1: a resume that accepts a changed task manifest also re-pins the nnU-Net identity (SEG-14), so runs paused before 3.8.1 resume; tag `v3.9.1`
- [x] Release 3.9.2: own icons for navigation and viewer tools (UI-15, ADR-0079); tag `v3.9.2`
- [x] Release 3.10.0: side panes UX (UI-13, ADR-0080) and a repo-wide cleanup; tag `v3.10.0`, format corpus `v3.10.0`; v3.9.2 opened a project 3.10.0 wrote and its rollback copy (reverse check, 2026-12-23)
- [x] Release 3.11.0: the case header navigates and Curation is a task checklist (ADR-0082), an accent mark on the open pane (ADR-0083) and visual review tools for agents (ADR-0081); tag `v3.11.0`, format corpus `v3.11.0`; v3.10.0 opened a project 3.11.0 wrote and its rollback copy (reverse check, 2026-12-27)
- [x] Release 3.11.1: an agent gets case names only for the projects named with `rw-mcp --ids` (CTF-26, ADR-0084); the app and `rw-mcp` are updated together; tag `v3.11.1`
- [ ] Deploy 3.11.1 on the GPU server; HPC test by the owner
**Exit (Wave 0):** the 13 criteria of the owner's Wave 0 brief evaluated with evidence as PASS, FAIL, BLOCKED or NOT RUN.

### Open after P7
P7 was closed by the owner on 2026-11-11. These items were not run or decided by then; they do not block P8 and are not passed.
- [ ] (P7) TST-05, TST-09, TST-10; README quick start — TST-10 under Docker and README quick start done; TST-05, TST-09 in Step 4
  - TST-09 partial bench 2026-11-11 on this host (Chromium with SwiftShader, no GPU, synthetic 512×512×600 int16 reference-size volume): NFR-01 6.2 s (download + inflate 1.8 s, NiiVue parse 1.1 s of which ~1.0 s is its robust-range scan the app never reads, full-volume texture upload 1.1 s, NiiVue 3D proxy setup 1.1 s); NFR-03 30 ms per filter edit and 60 fps scroll at 3,000 cases; NFR-04 10,000 items in 19.6 s; NFR-08 317 MB. NFR-01 needs a run with a GPU before any change; if it still misses, parse the full volume without constructing a NiiVue image (only the 3D proxy needs one) and build the 3D proxy when the 3D tile is first shown
- [ ] (P7) Deferred from P1: Dataset820 import check on the remote server (ops/TESTING.md §Dataset820 import check); rerun `tools.ibsi_phantom_smoke` inside the Linux image (build stage needs `gcc`); add a container-mode signal so an empty `ALLOWED_DATA_ROOTS` refuses to start (OPS-04) — IBSI smoke in the image and OPS-04 `CONTAINER_MODE` done; Dataset820 check in Step 4
- [ ] (P7) **Human checks:** open the exported correction-queue CSV in 3D Slicer (P4 exit); import a real v2 `curation_review.csv` (API-54)
- [ ] (P7b) **Pending (user decision 2026-09-24):** keep `legacy/` until the owner decides to delete it (fully ported otherwise)
- [ ] (P7b) **Human checks:** a converted DICOM series opened next to the original in 3D Slicer (orientation); anonymized sidecar reviewed for PHI
- [ ] (P7g) The two lanes left in `domain/SEGMENTATION_JOB_PLAN.md` §P7g execution status: the full Chromium and Firefox regression, and the CI product-image acceptance (`ops/SEGMENTATION_JOB_TEST_PLAN.md`)
- [ ] (P7j) Marvin acceptance M1–M23 (ops/HPC_ACCEPTANCE.md): M20, M21, M23 ran 2026-11-12 and ADR-0063 and ADR-0064 are accepted (owner); still open: M3, M7, M8 (site answer), M4, M18 inside a job; replace `dev_viewer.sh` only after groups A–F pass
- [ ] (P7j) Decide the transport for `BIND=node` (ADR-0063 §Open)
- [ ] (P7j) CPU-heavy tasks as their own scheduler jobs with a CPU profile (ADR-0066, Proposed): steps (a)–(c) implemented; automated real-CPU integration, full source gates and Chromium/Firefox E2E passed. Evidence and remaining owner/site checks live in `ops/HPC_ACCEPTANCE.md`; a new native release remains pending while Git/NFS is unavailable.
- [x] (P7j) Storage: show a managed workspace's expiry for a location registered below it (with separate data and output subfolders the workspace itself is not registrable; ADR-0064 §11) — 2026-11-12
- [x] (P7j) Scheduler discovery (2026-11-12: user name passed; ADR-0063 §8 names `sinfo` only): the `sacctmgr` fallback passes the numeric uid (`user=<uid>` returns nothing; needs the user name), and ADR-0063 §8 names `scontrol show partitions` while `plugins/runner/scheduler.py` reads only `sinfo`: align code or ADR
- [x] (P7j) Small fixes from the Marvin run (2026-11-12): "choose a account" wording of the profile check; `status` prints the job end in UTC (show local time)
- [ ] (managed datasets) (2) An operator script registers a dataset (checks `.workbench/projects/`, writes the three lists, keeps a backup, validates)
- [ ] (P7i) Release gates and the open S1 lanes (B06 non-ext4 file systems, temporary disk, repeated large runs) in `ops/DICOM_STANDALONE_TEST_PLAN.md`
- [ ] (VOI) Owner review and release of the VOI extractor (v3.2.0, ADR-0050, VOI.md)

### P8 — Electron
- [ ] Thin shell + preload bridge for native folder dialogs (ADR-0001)
**Exit:** the desktop app connects to a local native release (Linux), a local Docker compose backend for development and tests (Windows, macOS) and a forwarded remote one (ADR-0054).
