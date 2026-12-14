# Platform programme: direction, principles and architecture governance

Scope: approved product direction, architecture principles `AP-*`, target architecture, core and extension classification, migration principles, security deployment profiles, milestones, the decision register and the map from the 2026-11-27 assessment to requirements, decisions, work and tests.
Read when: planning or reviewing work of the platform programme (waves 0 to 5), or judging whether a change fits the target architecture.
Depends: VISION.md (product), ROADMAP.md (phase and gates), `adr/0067`..`adr/0070`.

The assessment itself (`docs/assessments/2026-11-27-architecture/`, finding ids such as `R07-F01`, blocker ids `RB1`..`RB9`, `RP1`..`RP3`, should-fix `S1`..`S27`, plan steps `H1`, `E1`, `SEC1`) stays outside version control until a publication hygiene scan (owner decision O-4); every finding this programme relies on is restated in §Traceability.

## Direction

Approved by the owner on 2026-11-29. These are decisions, not proposals.

| # | Decision |
|---|---|
| 1 | Product: a general-purpose medical imaging research platform. |
| 2 | Extensions: an open extension ecosystem is a long-term objective (milestone M3); first-party only until then (ADR-0018 §2, ADR-0067 §5). |
| 3 | Deployment: local workstations, collaborative laboratory servers and HPC, one product (R3, ADR-0043, ADR-0051). |
| 4 | Scientific scope: multimodal, longitudinal, multi-organ and multiple-lesion research. |
| 5 | AI agents: native, optional and supervised (ADR-0048); never sent patient-level data outside the host (ADR-0070 §6). |
| 6 | Publication: open-source technical preview, then arXiv, then JOSS. |

Research use only. No claim of clinical diagnostic validation, medical-device certification or fitness for clinical decisions (NFR-16). The public name is not chosen; internal names and package identifiers stay. No licence is chosen yet (O-1).

## Principles

`AP-*` are design constraints for every change in the programme. Where an existing requirement already states the rule it is cited instead of restated (R8); each row also says what enforces it today.

| ID | Requirement | Pri |
|---|---|---|
| AP-01 | Source immutability: platform operations never modify source data. Builds on: R1, NFR-11, ADR-0002, ADR-0014. Enforced today: source-immutability and derived-root tests (TST-07). | M |
| AP-02 | Domain independence: core behaviour needs no kidney, pancreas, tumour, contrast-phase or disease concept. Builds on: ADR-0019 (neutral projects), ADR-0067. Enforced today: not yet; RP2 sites listed in §Traceability. | M |
| AP-03 | Extension independence: disabling an optional extension never stops unrelated core functions. Builds on: ADR-0018, ADR-0067. Enforced today: `test_platform_characterization.py` (empty plugin folder boots, the core runs without `rw_dicom`, absent-extension routes answer 404). | M |
| AP-04 | Stable identity: persistent identifiers, references, URLs and project compatibility are preserved. Builds on: PRJ-*, SRC-* identity rules. Enforced today: pinned task manifest hashes (`test_platform_characterization.py`), OpenAPI snapshot, id and URL goldens (TST-28, UI-31), the session golden of event files, derived state and GET bodies (TST-29). | M |
| AP-05 | Artifact integrity: changed scientific content yields a distinguishable revision; a logical id is not proof of content. Builds on: ADR-0068 §2. Enforced today: not yet; reproduced as strict xfail. | M |
| AP-06 | Traceable derivation: outputs name the exact input revisions they came from. Builds on: ADR-0068 §6, TSK-07. Enforced today: partly (per-task records); strict xfail on task-code identity. | M |
| AP-07 | Review validity: a decision applies to the revision evaluated; history stays auditable and never validates changed content. Builds on: CUR-*, ADR-0022, ADR-0068 §4. Enforced today: not yet; strict xfails in `test_integrity_characterization.py`. | M |
| AP-08 | Actor accountability: human, agent and system actors are distinguishable; automation never counts as human review. Builds on: R2, CUR-01, ADR-0048, ADR-0068 §5. Enforced today: partly (agent origin on CTFlow runs); no server-recorded actor kind. | M |
| AP-09 | Execution portability: task contracts are independent of deployment details. Builds on: TSK-07, ADR-0016, ADR-0069. Enforced today: shared run protocol. | M |
| AP-10 | Recoverability: interruption never silently corrupts results, state or history. Builds on: TSK-15, DCM-17, DCM-18. Enforced today: DICOM and supervised paths; RB5 open for the pool. | M |
| AP-11 | Least privilege: filesystem, execution, network and project access only as authorized. Builds on: NFR-17, NFR-19, OPS-16..20, ADR-0070. Enforced today: browser guard, root refusal, runner allowlist (Wave 0); see §Security profiles. | M |
| AP-12 | Local-first: core workflows need no cloud service. Builds on: R5, NFR-12. Enforced today: network allowlist E2E spec. | M |
| AP-13 | Backward compatibility: persistent schema changes need compatibility analysis, migration tests and a recovery procedure. Builds on: PRJ migrations, ADR-0068. Enforced today: `project.json` migrations only; RB7 open. | M |
| AP-14 | Evidence-driven architecture: high-impact changes need alternatives, justification and executable criteria. Builds on: ADR process (`adr/README.md`). Enforced today: review. | M |
| AP-15 | Scientific transparency: versions, parameters, inputs, conditions, limitations and provenance are recorded; no bitwise claim without evidence. Builds on: NFR-15, RAD-09, ADR-0068 §6. Enforced today: per-task records; S18 to S22 open. | M |

## Target architecture

An incrementally evolving modular monolith (ADR-0067): one process and repository with

- a domain-independent **Scientific Core**: workspaces and projects, dataset discovery and navigation, imaging access, visualization and overlays, generic metadata and variables, artifact and revision identity, lineage, event persistence, generic review primitives, actor attribution, provenance, task orchestration, storage boundaries, generic result tables and extension registration;
- **extensions** behind explicit internal contracts, bundled or optional;
- **study packs** as declarative configuration only;
- **supervised execution** with deployment-specific adapters (local CPU, local GPU, server, SLURM) converging on shared contracts (ADR-0069);
- **artifact identity and provenance** added beside existing identifiers (ADR-0068);
- optional human and agent interaction through the same services (CTFlow, ADR-0041, ADR-0048).

Not introduced without a demonstrated requirement and its own ADR: microservices, Kubernetes, external message brokers, distributed databases.

## Classification

Logical ownership, not file location. "Seam" is the coupling to cut before the core can run without the extension.

| Capability | Owner | Today | Seam to cut | Wave |
|---|---|---|---|---|
| Workspaces, projects, roots, event store, jobs, SSE, viewer, Open mode, variables, result tables | core | `backend/app`, `frontend/src` | ccRCC default rules (`ingest/normalize.py`, `ingest/cases.py`), paired-organ identifiers (`core/ids.py`), frontend `PHASES` | 2 |
| Review primitives (statuses, queue, history) | core | curation plugin with core event store (ADR-0022) | domain vocabularies into packs | 2 |
| DICOM dataset conversion (`rw_dicom`) | bundled extension (library) | `plugins/dicom`; the core imports `rw_dicom` only lazily and runs without it (Wave 2, TSK-19) | none for boot; `dicom_worker` still imports the task entry (listed in PLG-11) | 2 (done), 3 |
| Radiomics | bundled extension | builtin task in `backend/app/radiomics` | registration through the extension contract | 3 |
| nnU-Net and other segmentation | optional extension | `plugins/nnunet`, host runner | none beyond contract tests | 3 |
| VOI extraction, derived regions | bundled extensions | `plugins/voi`, `plugins/regions`; `app/voi` imports the VOI engine | engine behind an interface | 3 |
| Metadata analyzers, domain QC | bundled extensions | `plugins/analyzers` | none beyond contract tests | 3 |
| Dashboards, domain analytics | bundled extensions | `plugins/dashboard` | none beyond contract tests | 3 |
| Study packs (ccRCC, generic CT, CT phases, PDAC presets) | declarative configuration | `plugins/ccrcc`, `generic-ct`, `ct-phases`; loaded by the plugin registry from the configured root (PLG-12) | none (Wave 2) | 2 (done) |

## Migration principles

1. One step, one commit, one test; no behaviour change inside a refactor.
2. Never edit shipped `task.json` bytes; a needed change is a declared manifest-hash break (pinned in `test_platform_characterization.py`).
3. Never rename persisted identifiers (plugin and task ids, namespaces, routes, editor and command ids, `lbl.*`).
4. New persisted data goes into free-form `context` or new sidecars; the previous release must open every new file before a data-writing step ships.
5. No destructive migration, no bulk identifier migration, no rewritten history.
6. Characterization first: a structural step starts only when the behaviour it touches is pinned.
7. Every deploy goes through `scripts/rw-native.py` on idle work, by the owner (R3).

## Security profiles

What is enforced, per deployment. "Advisory" means documented behaviour that does not stop a determined local actor.

| Profile | Enforced | Advisory or not contained | Blocking for |
|---|---|---|---|
| Local single user (loopback, default) | Host allowlist and cross-origin write refusal (NFR-19); data-root guard with roots required by the production entry point, refusing a root that holds the app's own folders, and hidden paths except `.workbench` (Wave 5 step 2); derived-root guard; source opened read-only; enforced Content Security Policy and `frame-ancestors 'none'` (ADR-0073) | Loopback is no boundary against other local users or same-UID processes: no peer-UID check or instance secret (deferred). The check with a second local account was not run (Wave 5 step 12, owner decision W5-UID 2026-11-30: no second account), so another local user reaching the port is the expected, untested behaviour | none for M1 |
| Collaborative laboratory server | As local, with `DEPLOYMENT_PROFILE=lab-server` (OPS-26, ADR-0074): served by its `PUBLIC_BASE_URL` name and `ALLOWED_HOSTS`, other names refused; without the profile a non-loopback bind is refused at start | No accounts (R2): anyone who reaches the port can write; view tokens are links, not authorization; peer-UID check not built | M2, a supported mode (O-5, Wave 5 step 14) |
| HPC (app as a scheduler job) | On main since Wave 5 step 1 (pull request 13); with `SESSION_CREDENTIAL_FILE` every request needs the per-installation session code (ADR-0065, amends R2) | Real cluster behaviour unverified until the cluster acceptance (Wave 5 step 13) | M2 |
| Imported project bundle | Bundle entry validation; the imported copy gets no view token, so the sender's link stops at the receiver; project scripts that shadow shipped or workspace names are badged and run only when opted in (Wave 5 step 4) | none known beyond the bundle's own content | M2 |
| Extension code (first-party) | Runner runs only tasks a `plugin.json` contributes; GPU attempts in cgroups with Landlock writes and seccomp IP-socket rules | Reads and Unix sockets open: where the host refuses unprivileged user namespaces (the owner's host) the user D-Bus stays reachable, so `systemd-run --user` escapes the GPU sandbox; elsewhere it is hidden; every attempt checks and reports which (Wave 5 step 11). CPU tasks unsandboxed, with an allowlisted environment plus `RW_TASK_ENV` (Wave 5 step 5) | M3 (third-party), disclosed for M2 |
| Third-party extensions | none | not offered | M3 precondition |

## Milestones

| Milestone | Content | Gate |
|---|---|---|
| M1 Research-grade internal platform | Scientific integrity (ADR-0068), recoverable execution (RB5, S9), CI and regression protection, explicit security limits, preservation of existing projects, artifact revision and review validity | Waves 0 and 1 exit gates; RB4, RB5, RB6, RB8 closed; RB2, RB3 closed for loopback |
| Open-source technical preview (publication) | M1 plus licence (O-1), `SECURITY.md`, `CONTRIBUTING.md`, history scan, research-use statement, generic demonstration data | RB1, RB7, RB9 closed |
| M2 Open-source research workbench | Domain-independent core, internal extension boundaries, installable local deployment, documented server and HPC profiles, demonstration datasets, user docs, reproducible release, institutional approval | Waves 2, 3, 5 gates; RP1, RP2 closed |
| Scientific evaluation (arXiv, then JOSS) | Benchmarks, reproducibility experiments, usability evaluation | M2; claims limited to measured evidence (AP-15) |
| M3 Open imaging research platform | Public extension contracts, third-party development, extension trust and permissions, compatibility policy | RP3 closed; its own ADRs |

M2 never depends on a marketplace or a mature third-party ecosystem.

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

## Decision register

| Kind | Items |
|---|---|
| Accepted strategic | §Direction 1-6; ADR-0067 (modular monolith, classification, packs declarative, first-party until M3); ADR-0068 direction; ADR-0069 direction; ADR-0070 direction |
| Accepted implementation (Wave 0) | NFR-19 browser guard; production entry point requires data roots; runner requires a `plugin.json` contribution; source-operation list and prune tolerate a missing project (API-69) |
| Accepted implementation (Wave 1, owner 2026-11-29) | Decision binding and actor kind (CUR-18); binding read rule and report (CUR-19, API-86); provenance sidecar and resume refusal with recorded exception (TSK-18); revision of a set = its producing import or run (Alternative B of §Wave 1 plan step 1); pool renewal, builtin exclusivity until return, task process groups; patient folders out of responses; format corpus (TST-27) |
| Accepted implementation (Wave 2, owner 2026-11-29) | Review records in a low `review` package, one package cycle left (`ingest ↔ sources`); plugin boundary with core libraries `rw_dicom`, `plugins.protocol`, `plugins.runner` (PLG-11); packs only through the registry, loud missing pack (PLG-12); extension-owned routers radiomics, dashboard, VOI answer 404 when absent, curation and labeling treated as core (PLG-13); core runs without `rw_dicom`, task settings code duplicated in the core with a parity test (TSK-19); unpaired VOI side `-` (VOI-17); dashboard pair keys and `n_dropped` (DB-12); phase options from the project vocabulary (PHS-09) |
| Accepted implementation (Wave 5, owner 2026-11-30 and 2026-12-01) | Stricter data roots refused at start and in the release check (OPS-04); side-effect-free GET of a project (API-03); roots listing through the guards, opt-in shadowing scripts, imported bundles without a view token; task environment allowlist with `RW_TASK_ENV`; enforced CSP and `frame-ancestors 'none'` (ADR-0073); releases only from `origin/main`; `schema_version` on new event lines and the `workspace.json` version rule (PRJ-11); one run-protocol definition; GPU session bus contained where the host allows it (RB9); collaborative laboratory server profile (ADR-0074, OPS-26) |
| Proposed (need their wave) | Unified attempt record (only with evidence) |
| Deferred | Public SDK and `api: 1`; packaged or third-party extensions; marketplace; write-once runs; sealed formats; new id spine; peer-UID check or instance secret; Electron (R6) |
| Superseded or amended | ADR-0004 amended by 0070 (threat model; R2 unchanged); ADR-0018 extended by 0067 |
| Assessment defaults overridden by the owner | D3/D14 (radiomics as core) rejected; D11 (resume across drift: record, never refuse) replaced by refuse-by-default; D2, D4 settled by §Direction and §Waves |

Owner decisions taken 2026-11-29 (programme tracker): O-2 rebase `hpc-slurm-app` on `main` after Waves 0 to 2 merge and before Wave 3, its ADRs renumbered 0063 to 0066; O-3 a read-only pre-check of the production roots, then the owner lists the roots; O-4 the assessment folder stays out of git; O-5 the collaborative-server profile is not a supported M2 mode (local single user and HPC only); O-6 protect `main` (required CI checks), then merge Waves 0, 1 and 2 in order; O-7 the MCP visual tools stay uncommitted until an ADR and a patient-data rule exist; D9 decisions on earlier content are annotated only, counts unchanged; D16 test the VS Code Simple Browser first, fall back to `frame-ancestors 'self'`; D18 the kidney project's tables and masks were not used outside the app (no correction notices; Wave 4 I8 drops in priority); W1-P measure full image hashing on PanTS, read-only, timings only; W2-D, W2-G and the Wave 1 and Wave 2 requirements accepted as implemented. Still open: O-1 licence, after the dependency and model-weight licence audit (owner's choice; the audit comes first). Follow-up the same day: W1-P measured on PanTS read-only (17,802 image and mask files, 318 GB): about 6 minutes with one process and 3 with the production's 2 job workers, from samples of 120 files each (the operating-system cache may have helped; a cold first pass can be slower, still minutes); full image hashing is affordable as a background job and switching it on by default is the remaining step-2 work. O-3 pre-check: the only production data root is `$HOME`, so it contains the workspace and the derived root (rule (b) would refuse it); no source root sits under a dot folder (rule (c) changes nothing); six narrower roots cover all 15 live projects and contain neither; the owner's root list is pending.

Owner decisions taken 2026-12-01 (programme tracker): W5-GPU refined to contain where possible (the owner's host cannot hide the bus without an administrator change); W5-RB9-HOST keep RB9 disclosed on the owner's host, no administrator change; W5-SLURM close Wave 5 with the cluster acceptance items open; W5-HIST leave the git history as it is (the project names an earlier tracker copy named stay in old commits); Wave 4's settings editor and drag and drop go to the next-wave backlog, spec first. M1 accepted by the owner 2026-12-02, released as 3.8.0.

## Traceability

Finding → requirement or decision → work → test. Status as of the Wave 2 branch.

| Finding | Summary | Requirement / ADR | Work | Test | Status |
|---|---|---|---|---|---|
| RB4, R07-F01/F02 | `GET /source-operations` 404 and prune-on-start 404 when a record's project is archived or unregistered | API-69, AP-10 | W0.4 | `test_source_operations_stale_project.py` | fixed |
| RB2, R09-F01..F03, M01 | No Host allowlist; cross-origin bundle import reproduced | NFR-19, ADR-0070 | W0.5 | `test_same_origin.py` | fixed; CSP and framing enforced (ADR-0073, Wave 5 step 6) |
| RB3, R01-F05, R12-M01 | Native release starts with unrestricted roots | OPS-03, ADR-0070 §3 | W0.5 | `test_container_app.py` | fixed: empty roots, a root holding the app's own folders and hidden paths are refused (Wave 5 step 2) |
| S6, R08-F02, F19 | Runner advertises folders without `plugin.json`; full environment to CPU tasks; grandchildren survive cancel | PLG-01, TSK-11, ADR-0069 §5 | W0.5; Wave 1 H3; Wave 5 | `test_runner_safety.py` (discovery, grandchild) | discovery and process-group kill fixed; environment open (allowlist withdrawn: breaks operator-configured tasks) |
| RB9, R09-F10 | GPU sandbox escape via user D-Bus; docs understated it | ADR-0070 §5 | W0.5 docs; Wave 5 step 11 | `test_runner_session_bus.py`; the startup probe on the owner's host reported the bus reachable | contained where the host allows user namespaces, checked per attempt and reported; on the owner's host (AppArmor restriction) still reachable and disclosed: needs an administrator change to close |
| RB8, R11-M01 | CI red on 3.7.0 and 3.7.1: two browser specs | D5 / O-6 | W0.2 | `g4-radiomics.spec.ts`, `a11y.spec.ts` | fixed; `main` protected: verify, Chromium, Firefox and image required (O-6) |
| RB6, R06-M01, R10-F17 | Decisions not bound to judged content; client can replace stamps; reissued `seg_id` | AP-05, AP-07, ADR-0068, CUR-18, CUR-19 | Wave 1 E1, B3, B4 | `test_integrity_characterization.py` (former xfails pass; read rule, legacy) | fixed for new decisions; history classified, never rewritten; acting on `earlier-content` waits for D9 |
| S19, R08-M01 | Task identity ignores task code | AP-06, ADR-0068 §6, §7, TSK-18 | Wave 1 B2 | `test_tasks.py` (sidecar, refused and accepted resume); former xfail passes | fixed: code digest in the provenance sidecar; resume across a change refused unless accepted |
| S8, R10-M02 | No server-recorded actor kind; `source` client-chosen | AP-08, ADR-0068 §5, CUR-18 | Wave 1 E1 | `test_integrity_characterization.py` (actor kinds) | fixed (advisory, R2): `human` only for browser requests without `X-Client`; `source` unchanged |
| RP1, R04-F01/F02 | Core cannot be imported without `rw_dicom`; ccRCC pack at import | AP-03, ADR-0067, PLG-12, TSK-19 | Wave 2 X1, X2, P1, P2 | `test_platform_characterization.py` (runs without `rw_dicom`, empty plugin folder, absent-extension routes), `test_packs.py` | fixed (former strict xfail passes) |
| RP2, R05-F01, R06-M04 | Paired-organ identifiers, hard-coded phases, non-lateral VOIs dropped | AP-02, VOI-17, PHS-09 | Wave 2 E2, X4 | `test_ingest.py`, `test_voi_api.py` (side `-`), `Filters.test.tsx` (vocabulary) | partly fixed: non-lateral VOIs import, phase options follow the vocabulary; the `L/R/-` id grammar stays (two unpaired VOIs of one scan share an id; widening needs an ADR) |
| P4, R04-M06 | Plugin boundary untested | AP-03, PLG-11 | Wave 2 P6 (backend), Wave 3 | `test_plugin_boundary.py` | backend boundary enforced; frontend plugin isolation and manifest-vs-registration open (Wave 3) |
| RB5, R07-M01 | Crashed pool worker disables later jobs | AP-10 | Wave 1 H2 | `test_jobs_spawn.py` (killed worker) | fixed; analyzer entries polling cancel still open |
| S9, R07-F03/F07 | Builtin cancel releases exclusivity before the worker stops | AP-10, BE-06 | Wave 1 B1 | `test_tasks.py` (exclusive until return) | fixed (cancel HTTP still waits up to its grace) |
| S20, R10-F04 | Imported dataset runs have empty identity | AP-06, TSK-10 | Wave 1 | `test_integrity_characterization.py` | fixed: settings hash and conversion run id copied; no manifest hash invented |
| R08-M05 | VOI outputs depend on worker completion order | AP-06 | Wave 1 I3 | `test_voi_profile.py` | fixed; finish-time table digests already recorded at registration |
| RB7, R06-F07, R11-F01 | No old-format corpus; `workspace.json` not migratable; rollback limits | AP-13, TST-27 | Waves 1 (S4 corpus), 5 (X6, I6) | `test_format_corpus.py` (v3.1.4, v3.5.2, v3.6.1, v3.7.1); `test_projects_service.py` (newer `workspace.json` refused untouched); v3.7.1 opened a HEAD workspace (Wave 5 step 8: with phase and label events, then from the `project.json.bak` copies; its reader also took a versioned `logs/recycle.jsonl` line) | fixed: corpus and both directions checked, `schema_version` on new phase, label and recycle-journal lines, `workspace.json` version rule (PRJ-11); its first migration lands with the first bump |
| RB1 | No licence, security policy or history scan | O-1 | publication | none | open (owner) |
| S3, R07-F13 | Patient folder names in source-operation payloads | NFR-17, ADR-0040 §8 | Wave 1 (API change) | `test_source_batches.py` | fixed: removed from source-operation and task-run responses |
| S2, S4, S5 | Sensitive view-link exports; imported view tokens; GET writes state | ADR-0070 | Wave 5 | `test_bundle.py` (S4), `test_projects_api.py` (S5) | S4 fixed in step 4, S5 in step 3 (pull requests 27, 26); S2 open |
| S21 | IBSI reference values written from memory | AP-15 | owner spot-check | `test_radiomics.py` | open (owner) |
| R02-F01, CP-21..26 | 14-package import cycle in the backend | AP-03 | Wave 2 X1 | `test_layering.py` (no cycle but `ingest ↔ sources`; services never read the AppContext) | fixed |
| R04-F05 | VOI routes answer 500 without the VOI plugin | AP-03, PLG-13 | Wave 2 X2 | `test_platform_characterization.py` | fixed: 404 problem on every route of an absent extension's router |
| CP-34, R12-M05 | Run-protocol names defined twice | AP-09 | Wave 2 P3 | `test_plugin_boundary.py` (one definition) | fixed in Wave 5 step 9: the repo root is on the production import path (image, `rw-native.py`) and the backend imports the shared names from `plugins.protocol` |
| R05-M01, CP-52, CP-32 | Pairing drops rows silently; `join_phase` implemented twice | AP-06, DB-12 | Wave 2 E4 | `test_dashboard_pairs.py` | fixed |
| R06-F03, CP-61 | `scan_idx` sorted as text by the API | AP-04 | Wave 2 E3 | `test_core.py` | fixed (natural order, as the frontend) |
| S24, R12-F02 | HPC ADR collisions and divergence | ADR numbering | W0.6 | trial merge | reconciled at planning level |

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

## Next-wave backlog

Not planned; a wave starts only after the owner confirms its plan.

- Searchable settings editor with scope badges and reset; drag and drop of cases and files. Each needs a spec first (owner decision 2026-12-01).
- Wave 5 step 13, real SLURM acceptance (M3, M4, M7, M8, M18): Wave 5 closed with it open (W5-SLURM); it runs when the owner sets a cluster window. M2 needs it.
- S2, sensitive view-link exports.
- RP2: two unpaired VOIs of one scan share an item id; widening the id grammar needs an ADR.
- Two possible product bugs behind Firefox CI failures (WAVE5-REPORT §E): a click on "Edit label names and colors" that did not open the editor, and a side-bar click overridden right after a page load.
- RB9 stays disclosed on the owner's host (W5-RB9-HOST: no administrator change); RB1 (licence, security policy, history scan) is the owner's for the publication preview; the git history is left as it is (W5-HIST).
