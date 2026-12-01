# Wave 5 report: deployment portability, security completion, HPC validation

Frozen record of Wave 5 of the platform programme (PLATFORM.md §Wave 5 plan). Pull requests 13 and 24 to 40, each merged into `main` only after verify, Chromium, Firefox and image passed in CI. Written 2026-12-01. Nothing was deployed; production (`127.0.0.1:5180`, native conda) was not touched.

## A. Summary

| Merge | Pull request | Change | Step, finding |
|---|---|---|---|
| `e4e9912` | 24 | Wave 5 plan and owner decisions | plan |
| `0f877bd` | 13 | HPC branch integrated with Waves 3 and 4; radiomics scheduler fixes | 1; O-2 |
| `bfb58dc` | 25 | A data root that holds the app's own folders is refused at start; hidden paths refused except `.workbench`; deploy refuses roots that leave a project out | 2; SEC4 b, c |
| `4134dee` | 26 | Reading a project writes nothing; the app reports the open | 3; SEC2, S5 |
| `12ccfd9` | 27 | Roots listing through the guards; shadowing project scripts badged and opt-in; an imported bundle gets no view token | 4; SEC3, SEC3b, S4 |
| `f66d953` | 28 | Unsupervised tasks and `check.py` get an allowlisted environment plus `RW_TASK_ENV`; the access log drops query strings | 5; SEC5 |
| `f1dc2c4` | 29 | Enforced Content Security Policy and `frame-ancestors 'none'`; CI runs the build under it (ADR-0073) | 6; D16 |
| `460713b`, `aeedd98` | 30, 31 | Readiness from the runner's own tasks, lock comparison, release tree, rollback active-work check; releases only from `origin/main` | 7; X6 |
| `e534b57` | 32 | `schema_version` on new phase, label and recycle-journal lines; a newer `workspace.json` refused untouched; the format corpus checks the `project.json.bak` rollback; ADR-0073 corrected (VS Code Simple Browser shows the app) | 8; I6, RB7 |
| `570e435` | 33 | One run-protocol definition: the repo root is on the production import path and the backend imports the shared names from `plugins.protocol` | 9; CP-34 |
| `01d8693` | 34 | `limits.gpus` above 2 refused; one supervised start per poll and one admission per waiting job; wall-clock pause deadline | 10; H3, R08-F04, R08-F05 |
| `5e4138b` | 35 | GPU attempts hide the session bus where the host allows it; each attempt and the startup probe check and report it | 11; RB9 |
| `c4b88e7` | 36 | Peer-UID check recorded as not run; security profiles brought up to date | 12; I7 |
| `42dc983`, `8de9410`, `60fc922` | 38, 39, 40 | E2E: `showView` waits longer and decides again until the view shows; the segmentation spec retries opening the label editor | CI (§G) |
| `f779028` | 37 | Collaborative laboratory server profile: `DEPLOYMENT_PROFILE=lab-server`; a non-loopback bind refused without it (ADR-0074, OPS-26) | 14; O-5 |

## B. Decisions taken inside the approved direction

- Step 8: no `workspace.json` migration code, because version 1 is the only version every release wrote; PRJ-11 states the rule for the first bump (migrate, keep `workspace.json.v1.bak`). New event-line keys stay out of the API models; the phase SSE payload is the stored line.
- Step 10: a waiting job's admission verdict is reused until its `job.json` changes. Identity is still verified before any GPU allocation, and the task verifies profile hashes and inputs again at launch.
- Step 11: the owner refined W5-GPU to "contain where possible" on 2026-12-01, after the feasibility check in §E.
- Step 14: the image (its own network) and a scheduler job (session code, ADR-0065) are exempt from the bind check; `rw-native.py run --bind node` outside a job now needs the profile.

## C. Verification

- Every step has a test that fails on the previous code: checked locally by reverting the code and keeping the tests (steps 8, 10); step 9's test asserts the shared names are no longer defined in the backend, which the previous code did; steps 11 and 14 test new behaviour. Step 12 is documentation.
- Reverse format check (TESTING.md §Format corpus), run by hand on synthetic fixtures: HEAD wrote a workspace (import, mask decision, phase selection, label cell, task run); v3.7.1's own `backend/` read it with 95 items, one curation, phase and label event each and a completed run, then again from the `project.json.bak` copies. v3.7.1's recycle reader took a versioned journal line.
- The runner's startup probe, run on the owner's host: ready, session bus not contained (both sockets reachable), cleanup verified.
- Local: full backend suite on steps 8 and 14, `make test-runner` on steps 10 and 11, lint, mypy and reqs on every step.

## D. Acceptance (PLATFORM.md §Wave 5 plan)

| Criterion | Result |
|---|---|
| Each step has a test that fails on the previous code | PASS, except step 12 (documentation only) and step 13 (not run) |
| The previous release opens every file HEAD writes | PASS (§C) |
| Production start still works with the owner's roots | NOT RUN: production is deployed by the owner; deploy notes in §E |
| Full gate green in CI | PASS (§G) |
| HPC branch merged | PASS (pull request 13) |
| Cluster acceptance recorded, or its open items named | OPEN: M3, M4, M7, M8, M18 wait for the owner's cluster window (W5-SLURM, dates not given) |

## E. Not done, carried forward

- Step 13, real SLURM acceptance: waits for the owner's cluster window.
- RB9 on the owner's host: AppArmor restricts unprivileged user namespaces (`apparmor_restrict_unprivileged_userns=1`), so systemd skips `InaccessiblePaths=` without failing; Landlock ABI 4 cannot mediate Unix-socket `connect()`; denying `AF_UNIX` would break nnU-Net, which uses `torch.multiprocessing.Manager()`. The bus stays reachable there and every GPU run logs it. Closing it needs an administrator change (R4 forbids it to Claude).
- S2, sensitive view-link exports: open.
- Real project names: the committed tracker copy on `main` named three of the owner's projects before pull request 32 removed them; they remain in the public history. Rewriting history is the owner's decision.
- Two possible product bugs behind CI Firefox failures, not proven (§G): a click on "Edit label names and colors" that did not open the editor while the viewer reloaded a reimported set, and a click on an activity-bar group right after a page load that did not hold. The tests now retry; the product behaviour is not changed.

Deploy notes for the owner, before the next deploy: the six source folders in `runtime.env` `ALLOWED_DATA_ROOTS`; `git fetch` (releases only from `origin/main`); the variables of any unsupervised task in `RW_TASK_ENV`; the runner deployment file's `limits.gpus` at most 2. A shared, non-loopback bind needs `DEPLOYMENT_PROFILE=lab-server` (production binds loopback). After the deploy: interrupted nnU-Net and VOI runs are refused on resume until the changes are accepted; the next recycle waits for the automatic hash pass.

## F. Owner decisions

W5-HPC first; W5-ROOTS enforce; W5-ENV deploy; W5-CSP enforce; W5-GPU contain, refined to "contain where possible" (2026-12-01); W5-UID document; W5-SLURM window (dates pending); O-5 server.

## G. CI

All merged pull requests passed verify, Chromium, Firefox and image. Firefox failed on test timing several times; none of the failures touched the changed code, and each passed on rerun or after a test fix:

- Two-reviewer spec, `showView`'s first wait at the default 5 s (pull requests 33, 36, 37): pull request 38 gave it 15 s.
- `segmentation-lifecycle`, the label editor did not open after its button was clicked; the trace shows the click completed while the viewer reloaded the reimported set (pull requests 36, 37): pull request 39 retries opening it.
- Two-reviewer spec, the Review group click did not hold right after a page load, still showing Explorer after 15 s (pull request 37): pull request 40 makes `showView` decide again until the view shows.

Pull requests 33 and 36 were merged after a rerun of the failed Firefox job; pull request 40 was merged by hand at its green head commit after the session that watched it ended.
