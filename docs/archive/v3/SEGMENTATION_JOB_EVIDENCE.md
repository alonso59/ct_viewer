# Supervised segmentation jobs: P7f baseline and P7g evidence (archive)

Scope: the P7f baseline audit, the pipeline and host findings, the P7g execution evidence and its containment follow-up, moved verbatim from `ops/SEGMENTATION_JOB_TEST_PLAN.md` on 2026-12-19 after P7g closed (2026-11-11). They describe environments since removed (udocker, the old `build.yml`).
Read when: never, unless a task says so (frozen history; remaining cases, lanes and failure policy in ops/SEGMENTATION_JOB_TEST_PLAN.md, open work in ROADMAP).
Depends: ops/SEGMENTATION_JOB_TEST_PLAN.md.

## Baseline audit: 2026-10-22

The baseline below predates P7g changes. The execution record distinguishes implemented regressions from future acceptance cases; the complete supervised-job implementation is not yet present.
Baseline passes do not prove the later guarantees.

| Check | Observed result | Implication |
|---|---|---|
| Focused backend: nnU-Net, runner, tasks, lifecycle, jobs/spawn, plugins, contract | 46 passed, 2 skipped, 17.49 s | Existing success/cancel/resume paths pass; skips require PyRadiomics |
| Full backend: Python 3.12.3, pytest 9.1.1, four xdist workers, loadscope, numerical threads = 1 | 562 passed, 5 skipped, 56.96 s | Three PyRadiomics modules and two task cases are unverified in this environment |
| Warnings from full backend | 65 NumPy/skimage deprecation warnings in mesh tests | Record separately; do not globally suppress warnings or confuse them with failures |
| Ruff lint / format | Passed; 260 files formatted | Existing Python gate passes |
| Strict mypy | Passed: 197 app/tool/plugin files and 4 scripts | Existing typing baseline passes |
| Requirement checks | 402 IDs; zero errors/warnings | Proposal must preserve owner tables and ID routing |
| Frontend typecheck / eslint | Passed in existing `rw-node` udocker container | No native Node on the remote host (R4) |
| Frontend unit tests | 81 files / 326 tests passed, 164.04 s, in `rw-node` with two workers | Existing UI baseline passes; no real GPU or real-browser rendering exercised |

Repeatable backend baseline (from `backend/`):

```bash
OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 .venv/bin/python -m pytest -n 4 --dist loadscope -ra
```

Frontend uses the existing Node container through Makefile's `RUNTIME=udocker`; cap Vitest with `npm test -- --maxWorkers=2`.
On this host the wrapper's default Python failed even for `udocker ps` (no curl/pycurl); setting `UDOCKER_PYTHON` to the existing backend venv, which already contains pycurl, restored execution. Use an operator-selected absolute path; do not install system tools or hardcode a personal path into the workflow.

## Pipeline and host findings

| Finding | Evidence | Required preparation in P7g wave 0 |
|---|---|---|
| Image publication is not gated by tests | `.github/workflows/build.yml` builds/pushes directly; no test job or dependency | Add PR/push verification; publication must depend on successful required checks |
| Documented nightly/full gates have no workflow here | Only build workflow is checked in | Add explicit browser, full-radiomics and manual host acceptance lanes; label unavailable gates honestly |
| Backend parallelism is unbounded by default | `make test`: `-n auto`; this host reports 64 CPUs | Configurable bounded worker default, loadscope, one numerical thread per worker; test serial and bounded parallel |
| Frontend workers are not bounded in config | `vitest.config.ts` has no worker cap | Add a configurable cap and record runtime/container version |
| Backend dependencies are range-based | `pyproject.toml`; no checked-in backend lock | Produce a reviewed reproducible CI dependency resolution; keep the pinned PyRadiomics revision; record installed versions |
| Optional dependency skips can mask lost coverage | PyRadiomics importorskip in three modules and two task cases | Separate lean and full lanes; required full lane preflights imports and fails on missing packages |
| Most backend tests use inline workers | `tests/conftest.py`; `test_jobs_spawn.py` supplies some actual spawn coverage | Add real subprocess/daemon/restart tests; inline tests cannot prove isolation or orphan cleanup |
| Process-test cleanup is incomplete | nnU-Net cancellation test has no finally; browser runner afterEach signals without awaiting exit | Register finalizers immediately, wait/reap with deadlines, escalate only verified test-owned processes |
| Fake CLI environment inherits host settings | `test_nnunet.py::plugin_env` copies os.environ | Strip host model/GPU/failure-injection settings; fake executable discovery must fail closed |
| Canvas warnings occur in jsdom | Existing Vitest emits getContext-not-implemented | Keep DOM assertions separate from real browser/WebGL verification; do not count a jsdom pass as rendered-image evidence |
| Host has systemd/cgroup v2 but logout persistence is disabled | Read-only: systemd 255.4, user manager present, `Linger=no`, unprivileged user namespaces enabled | Probe delegated controllers, enforced namespaces/device access and service lifecycle; report logout prerequisite; no automatic host-policy changes |

No GPUs, services, host resource limits, lingering settings or user processes were changed during this audit. Availability of a kernel feature is not proof that the user service can enforce it.

## P7g execution evidence (2026-10-22)

| Gate / implementation | Result |
|---|---|
| Tests first | Initial runner/probe failures retained. Further red checkpoints cover configuration/selection, effective sandbox writes/network, cleanup generations, API restart, duplicate mask registration, worker budgets, long-path Manager IPC, ITK/native thread naming, native launch policy, cancellation at claim and managed outputs |
| Full backend compatibility | 759 passed, zero skipped, 386.19 s; Python 3.12.15 in existing `rw-build` udocker, actual non-root UID, four workers/numerical threads 1 and full PyRadiomics. Final project-reader/GPU-display follow-ups also pass their targeted tests; the final CI full lane remains a separate gate |
| Frontend units | 89 files / 345 tests passed, 194.81 s in `rw-node`; eslint, strict tsc and knip passed. Existing canvas warnings remain separate from rendering acceptance |
| GPU-free host lane | 21 passed, 60.75 s: actual Landlock source mutations/proc-fd escape, nonlocal sockets, inherited restrictions, Manager IPC, native thread policy, per-CLI sandbox, cancel/crash/setsid cleanup and unrelated sentinel survival. Normal container CI excludes this opt-in lane |
| Original strict host profile | Resource bounds/setsid containment passed; namespace read-only/device/network protections failed and the disposable source sentinel changed. Kept as failed evidence; strict readiness is not advertised |
| ADR-0034 host profile | User-cgroup limits, source visibility/unchanged content, denied writes/nonlocal sockets and setsid containment passed with Landlock ABI 4/seccomp. `/dev/ptmx` denial proves only the tested write restriction, not exclusive GPU ioctl/device isolation |
| Native GPU acceptance | One-case/server GPU 0 and two-case/local GPUs 0/6 completed official prediction/postprocessing. Indexed/served masks have valid geometry/labels; all 191 source and 13 model file hashes unchanged. Retained workspaces: `/tmp/rw-nnunet-acceptance-tn34venf`, `/tmp/rw-nnunet-acceptance-wflvblz2` |
| Browser environment | Initial 11/14 passed; missing radiomics and Firefox WebGL2 were explicit failures. Reused full test packages; proved software Firefox WebGL2 with existing Xvfb. Full 62-test Chromium/Firefox lane is being checked; no full-browser pass claimed |
| CI/deployment | `Dockerfile.verify` built in CI; its first check failed on the omitted Ruff config, fixed below. Product image/Docker acceptance remains open. Production was updated to frozen release `3.0.0-local-20261022-picker` (`b62c770`); HTTP health, SPA/task asset hashes, item API and available runner passed |

### Containment follow-up

Executor shell and parent Codex app-server both reported `CODEX_HOME=/home/alonso/.codex-gpinedo`; branch `version_3-dev-seg`, existing uncommitted changes preserved.
Original systemd 255.4 probe: `read_only`, `device_policy`, `network_isolation`, `source_unchanged` failed; random unit `rw-containment-probe-3ee72e25d49546cb97b2f3282768fc27.service` was inactive/collected. This was GPU-free and changed only its disposable fixture.
The probe was hardened tests-first against false readiness after failed cleanup, absent effective blockers and a unit collected before explicit stop.

User lingering remains disabled; no independently bounded scratch/output filesystem is configured. Standalone unshare is denied. No host policy or driver changes were made.
The owner accepted ADR-0034: quota, exclusive devices and logout survival are declared limitations rather than administrator prerequisites. The configured backend passed its required user-service/Landlock/seccomp effects; no full P7g wave exit is claimed.

`python scripts/rw-runner.py --preflight` retains original strict prerequisites. Configured capability checks use `--preflight --deployment /absolute/config.json --verify-host`.
The opt-in capability probe is `backend/.venv/bin/python -m plugins.runner.probe --run --unprivileged` from the repo root; it creates one random, bounded, GPU-free service and its own sentinel/listener, then stops/collects it. Omitting `--unprivileged` retains the original strict probe.
Checks require exact booleans, unchanged sentinel bytes and verified cleanup. A successful service launch alone never certifies containment.
Lifecycle host acceptance (TSK-15, 2026-10-22, GPU 0, real KiTS 2023 profile, 3 synthetic cases, `cd backend && .venv/bin/python -m tools.nnunet_acceptance --lifecycle --items 3 --gpus 0 --gpu-cap 1`): pause after the first committed case → `paused` with acknowledged control, lease released, no live attempt unit, 1 mask kept; resume → `completed` 3/3 with the committed mask hash unchanged; cancel during inference → `cancelled` with verified cleanup, lease released, no unit; archive hides the run; source and model hashes unchanged. The first attempt exposed the stdlib-shadowing defect (runner refused the profile); fixed by running plugin scripts with `-I` (`test_plugin_scripts_run_isolated_from_their_own_folder`).

Unconfigured GPU admission remains closed. Verified configured execution permitted only the authorized synthetic runs above; complete P7g acceptance remains open.

Closure follow-up (2026-10-22): `make test-host-browser` passed both Chromium and Firefox (59.9 s) against a real HTTP API and user-service supervisor: reconnect/API restart retained one attempt; pause/resume/cancel/archive waited for verified cleanup and released the lease. Retained workspace `/tmp/rw-browser-host-dd7byg9u`; its source hashes stayed unchanged. This lane uses a gated threshold CPU fixture and synthetic GPU telemetry, never CUDA, models or the production workspace.
The effective host lane passed 21 tests (61.05 s). Three native-broker fixtures first failed admission because they used a one-CPU limit and no test verifier; they now meet the actual admission contract without weakening production validation. Frontend compatibility: 341 tests / 87 files passed (188.54 s), strict TypeScript, eslint and knip passed. Full backend recheck and full browser/CI lanes are still running.
CI run `39836296307` built `Dockerfile.verify` successfully but failed `make lint`: the source allowlist omitted `ruff.toml`. The corrected context includes both that configuration and its own ignore file, with a regression test. CI now also builds the product image, runs Docker TST-10/IBSI/arbitrary-UID/source-hash acceptance, and retains the tested image for udocker verification.

2026-10-23 follow-up: select-all across filters/pages, 50/100/200/500-row sizing and fixed-height scrolling passed in both browsers. The focused browser lane passed 9/10; the remaining Firefox runner journey then passed (1.5 min) after waiting for its lazy task heading. A concurrent project-list mutation reproduced a real API failure and now has a deterministic regression. Release packaging now copies a private root before trimming/stripping; a suite affected by mutation of its shared verification root is not counted as a full pass. Required full-browser/CI/image closure stays open. Manual GPU refresh waits for a new runner sample without allocation; displayed idle status now shares the allocator rule (memory/utilization/context), covered by regression tests. The production runner configuration was verified at CPU 12, RAM 32 GiB, maximum 4 GPUs from approved indices 0..6; no new GPU inference was launched.

Native-runtime failures were reproduced before fixes: deep AF_UNIX temp paths, ITK/NumExpr thread excess, and CUDA error 304 caused by thread-name writes. Broad `/proc` access was rejected by automatic review and never applied. Only each calling PID's metadata was allowed; per-CLI sandboxes preserve the wrapper's restrictions. No outside process, source or model was changed. Numerical/deprecation warnings remain visible.
