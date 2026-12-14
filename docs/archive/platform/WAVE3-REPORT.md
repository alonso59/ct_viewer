# Wave 3 report: extension boundaries and the open items of Waves 0 to 2

Frozen record of Wave 3 of the platform programme (ROADMAP phase PX, PLATFORM.md §Wave 3 plan and §Wave 3 status). Branch `wave3/extension-boundaries` on `main` after Waves 0 to 2 were merged. Written 2026-11-30. Nothing was deployed; production (`127.0.0.1:5180`) was not touched. All data used is synthetic.

## A. Summary

| Commit | Change | Step, finding |
|---|---|---|
| `1d23b9f` | Wave 3 plan. Safety net: the full item and case id sets after import and after reindex of the 900-file synthetic dataset are pinned in a golden file; the SPA URL table (deep links, share links, saved layouts) is an inline snapshot | 1; S2 (part); TST-28, UI-31 |
| `1abd323` | The event store refuses an event type outside the known namespaces before it creates or writes any file | P4; PLG-14 |
| `717d509` | Every plugin's `plugin.json` `contributes` equals what its frontend code registers (diffed per plugin); every loaded task has an owner that is a loaded plugin or the named core | P5; PLG-15 |
| `27ca808` | The core frontend runs without any plugin: the curation runtime mounts through a `runtime` registry slot, cohort charts through `widget` slots with an "unavailable" notice, the cell editor moves to `lib/`; tabs of a missing editor are kept; a type check with every plugin folder removed is part of `make typecheck` | X3; PLG-16 |
| `6cfbe4e` | The core reaches the DICOM task and the VOI engine and profile through their manifest entries; the list of core imports of extension code is empty | 5; PLG-11 |
| `e325c89` | The event stream's first connection refetches queries loaded before it opened, so an event sent before the connection is not missed | carried (cohort spec) |
| `4a621f0` | Analyzer builtin entries check cancel before and after the analysis | carried (H3); TSK-20 |
| `0a8bee7` | Full image hashing starts by itself after every index (W1-P measured about 3 to 6 minutes on the largest real dataset); a running hash job is not doubled | carried (Wave 1 step 2); IMP-17 |
| `2703aad` | Radiomics and workspace-scope runs keep the provenance record (attempts, code and settings identity) that DICOM runs had; a changed identity is recorded, not refused | 5, carried; RAD-17 |
| `3fcd681` | The case editor and thumbnails pick a scan by the project's phase priority, not by ccRCC phase codes; the labels view text is generic | carried (constants); PHS-10 |
| `1d2e39f` | The curation panel badges decisions made on earlier content (D9: annotate only) | carried (D9); CUR-20 |
| `81c5297`, `dbddf68` | Recycle and restore append a hash-chained amendments journal for every run file they rewrite, inside the same backed-up commit | carried (I1); CUR-21 |
| `06f2ee0` | The full-hash and log specs follow the automatic hash job instead of racing it | CI finding |

New requirements: TST-28, UI-31, PLG-14, PLG-15, PLG-16, TSK-20, IMP-17, RAD-17, PHS-10, CUR-20, CUR-21. API change: the curation binding report used by the badge (snapshot, types and mock regenerated).

## B. Decisions taken inside the approved direction

- **Radiomics resume records, does not refuse.** A run whose code or settings changed since its first attempt records the change and resumes. Refusing would strand every run a deploy interrupts until the resume UI with accepted changes exists (Wave 4). The refusal and its exception path move to Wave 4 together.
- **Kidney window kept.** It is one of five standard CT window presets and never a default, so it is not a domain constant in the sense of the carried item.
- **HPC integration (O-2) is a merge.** The HPC branch already contains merges from `main`; a rebase replays them and stops on about 15 commits. One merge commit records every resolution. Details in §F.

## C. Verification

- Local full gate on the branch (`make -k check FULL_TESTS=1`): backend 1647 passed, frontend 687 passed in 163 files, the zero-plugin type check passed with 10 plugin folders removed, requirement check 0 errors and 0 warnings.
- The two rewritten specs passed locally in Chromium and Firefox (10 runs).
- CI: the first run on the branch failed only on lint (fixed in `dbddf68`); the second failed one Firefox spec (§E); the run after `06f2ee0` is recorded in §G.

## D. Acceptance (PLATFORM.md §Wave 3 plan)

| Criterion | Result |
|---|---|
| P4 and P5 tests pass | PASS |
| Frontend `tsc` passes with every plugin removed, required in `make check` and CI | PASS (part of `make typecheck`) |
| The core imports no extension module (PLG-11 list empty) | PASS |
| Deep links and saved layouts unchanged | PASS (URL table snapshot unchanged since `1d23b9f`) |
| HPC branch integrated with its gates green | PASS locally (runner gate 157 passed, backend 1735, frontend 687); its CI and owner review pending (draft pull request 13) |
| Each carried item closed with a test that fails on the previous code | PASS for the items in §A; the rest carried (§E) |
| Full gate green in CI | §G |

## E. Not done, carried forward

- Wave 4 (UX): the I4 read-only verifier; effective counts in run views (I1 display); the resume UI with accepted changes and, with it, the refusal for radiomics and workspace runs; the cancel request returning before the worker stops; open-vocabulary phase suggestions.
- Wave 5 (deployment and security), unchanged: a single run-protocol definition, the `workspace.json` migration, the runner environment pass-through, the GPU sandbox, the framing policy (D16), the stricter root rules with the owner's six source folders and the release check.

CI finding: with hashing on after every index, `projects-bundle.spec.ts` clicked "Compute full hashes" after the automatic job had run, and Firefox found no new job. The output-panel spec had the same race and passed by timing. Both now open the project before the import and follow the automatic job.

## F. HPC integration (O-2)

Branch `hpc/integration` (merge commit `68947d6`), draft pull request 13; `hpc-slurm-app` unchanged.

- ADRs: the HPC branch's 0055 to 0058 become 0063 to 0066; main's 0055 to 0062 keep their numbers. References were remapped only in lines that came from the HPC side.
- API rows: compute, storage and backups become API-87 to API-89.
- Request guards: main's same-origin guard runs first, sign-in included; the sign-in gate's own origin check and its `cross-origin` problem type are removed. An app job not bound to loopback adds its node name to `ALLOWED_HOSTS`.
- Deploy note for the owner: the pinned manifest hashes of radiomics (scheduler entry) and nnU-Net (`compute_profile` setting) change. An nnU-Net run interrupted before that deploy is refused on resume; let running nnU-Net jobs finish first.

## G. CI

Pull request checks for the branch are the record; the result is added when they finish.
