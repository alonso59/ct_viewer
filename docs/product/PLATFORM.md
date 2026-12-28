# Platform programme: direction, principles and architecture governance

Scope: approved product direction, architecture principles `AP-*`, target architecture, core and extension classification, migration principles, security deployment profiles, milestones, the decision register and the map from the 2026-11-27 assessment to requirements, decisions, work and tests. The closed waves' sequencing, plans and status: `docs/archive/platform/WAVE-PLANS.md`.
Read when: planning or reviewing work of the platform programme, or judging whether a change fits the target architecture.
Depends: VISION.md (product), ROADMAP.md (phase and gates), ADR-0067..ADR-0070.

The assessment itself (`docs/assessments/2026-11-27-architecture/`, finding ids such as `R07-F01`, blocker ids `RB1`..`RB9`, `RP1`..`RP3`, should-fix `S1`..`S27`, plan steps `H1`, `E1`, `SEC1`) stays outside version control until a publication hygiene scan (owner decision O-4); every finding this programme relies on is restated in §Traceability.

## Direction

Approved by the owner on 2026-11-29. These are decisions, not proposals.

| # | Decision |
|---|---|
| 1 | Product: a general-purpose medical imaging research platform. |
| 2 | Extensions: an open extension ecosystem is a long-term objective (milestone M3); first-party only until then (ADR-0018 §2, ADR-0067 §5). |
| 3 | Deployment: local workstations, collaborative laboratory servers and HPC, one product (R3, ADR-0043, ADR-0051). |
| 4 | Scientific scope: multimodal, longitudinal, multi-organ and multiple-lesion research. |
| 5 | AI agents: native, optional and supervised (ADR-0048); never sent patient-level data outside the host (ADR-0070 §6), except images (ADR-0081 §1) or case ids (ADR-0084 §2) of a project whose data agreement allows it. |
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

## Decision register

| Kind | Items |
|---|---|
| Accepted strategic | §Direction 1-6; ADR-0067 (modular monolith, classification, packs declarative, first-party until M3); ADR-0068 direction; ADR-0069 direction; ADR-0070 direction |
| Accepted implementation (Wave 0) | NFR-19 browser guard; production entry point requires data roots; runner requires a `plugin.json` contribution; source-operation list and prune tolerate a missing project (API-69) |
| Accepted implementation (Wave 1, owner 2026-11-29) | Decision binding and actor kind (CUR-18); binding read rule and report (CUR-19, API-86); provenance sidecar and resume refusal with recorded exception (TSK-18); revision of a set = its producing import or run (Alternative B of WAVE-PLANS.md §Wave 1 plan step 1); pool renewal, builtin exclusivity until return, task process groups; patient folders out of responses; format corpus (TST-27) |
| Accepted implementation (Wave 2, owner 2026-11-29) | Review records in a low `review` package, one package cycle left (`ingest ↔ sources`); plugin boundary with core libraries `rw_dicom`, `plugins.protocol`, `plugins.runner` (PLG-11); packs only through the registry, loud missing pack (PLG-12); extension-owned routers radiomics, dashboard, VOI answer 404 when absent, curation and labeling treated as core (PLG-13); core runs without `rw_dicom`, task settings code duplicated in the core with a parity test (TSK-19); unpaired VOI side `-` (VOI-17); dashboard pair keys and `n_dropped` (DB-12); phase options from the project vocabulary (PHS-09) |
| Accepted implementation (Wave 5, owner 2026-11-30 and 2026-12-01) | Stricter data roots refused at start and in the release check (OPS-04); side-effect-free GET of a project (API-03); roots listing through the guards, opt-in shadowing scripts, imported bundles without a view token; task environment allowlist with `RW_TASK_ENV`; enforced CSP and `frame-ancestors 'none'` (ADR-0073); releases only from `origin/main`; `schema_version` on new event lines and the `workspace.json` version rule (PRJ-11); one run-protocol definition; GPU session bus contained where the host allows it (RB9); collaborative laboratory server profile (ADR-0074, OPS-26) |
| Proposed (need their wave) | Unified attempt record (only with evidence) |
| Deferred | Public SDK and `api: 1`; packaged or third-party extensions; marketplace; write-once runs; sealed formats; new id spine; peer-UID check or instance secret; Electron (R6) |
| Superseded or amended | ADR-0004 amended by 0070 (threat model; R2 unchanged); ADR-0018 extended by 0067 |
| Assessment defaults overridden by the owner | D3/D14 (radiomics as core) rejected; D11 (resume across drift: record, never refuse) replaced by refuse-by-default; D2, D4 settled by §Direction and the wave sequencing (`docs/archive/platform/WAVE-PLANS.md` §Waves) |

Owner decisions taken 2026-11-29 (programme tracker): O-2 rebase `hpc-slurm-app` on `main` after Waves 0 to 2 merge and before Wave 3, its ADRs renumbered 0063 to 0066; O-3 a read-only pre-check of the production roots, then the owner lists the roots; O-4 the assessment folder stays out of git; O-5 the collaborative-server profile is not a supported M2 mode (local single user and HPC only); O-6 protect `main` (required CI checks), then merge Waves 0, 1 and 2 in order; O-7 the MCP visual tools stay uncommitted until an ADR and a patient-data rule exist (closed 2026-12-26: ADR-0081); D9 decisions on earlier content are annotated only, counts unchanged; D16 test the VS Code Simple Browser first, fall back to `frame-ancestors 'self'`; D18 the kidney project's tables and masks were not used outside the app (no correction notices; Wave 4 I8 drops in priority); W1-P measure full image hashing on PanTS, read-only, timings only; W2-D, W2-G and the Wave 1 and Wave 2 requirements accepted as implemented. Still open: O-1 licence, after the dependency and model-weight licence audit (owner's choice; the audit comes first). Follow-up the same day: W1-P measured on PanTS read-only (17,802 image and mask files, 318 GB): about 6 minutes with one process and 3 with the production's 2 job workers, from samples of 120 files each (the operating-system cache may have helped; a cold first pass can be slower, still minutes); full image hashing is affordable as a background job and switching it on by default is the remaining step-2 work. O-3 pre-check: the only production data root is `$HOME`, so it contains the workspace and the derived root (rule (b) would refuse it); no source root sits under a dot folder (rule (c) changes nothing); six narrower roots cover all 15 live projects and contain neither; the owner's root list is pending.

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

## Next-wave backlog

Not planned; a wave starts only after the owner confirms its plan.

- Searchable settings editor with scope badges and reset; drag and drop of cases and files. Each needs a spec first (owner decision 2026-12-01).
- Wave 5 step 13, real SLURM acceptance: Wave 5 closed with it open (W5-SLURM); it runs when the owner sets a cluster window and is tracked in ROADMAP §Open after P7 ((P7j) Marvin acceptance). M2 needs it.
- S2, sensitive view-link exports.
- RP2: two unpaired VOIs of one scan share an item id; widening the id grammar needs an ADR.
- Two possible product bugs behind Firefox CI failures (WAVE5-REPORT §E): a click on "Edit label names and colors" that did not open the editor, and a side-bar click overridden right after a page load.
- RB9 stays disclosed on the owner's host (W5-RB9-HOST: no administrator change); RB1 (licence, security policy, history scan) is the owner's for the publication preview; the git history is left as it is (W5-HIST).
