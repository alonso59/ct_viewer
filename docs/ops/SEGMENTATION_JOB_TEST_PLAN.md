# Supervised segmentation jobs: tests and environment gates

Scope: tests-first acceptance matrix, environment lanes and failure policy for supervised segmentation jobs. The P7f baseline and the P7g execution evidence: `docs/archive/v3/SEGMENTATION_JOB_EVIDENCE.md`.
Read when: adding supervised-runner tests, debugging a failed lane or signing off P7g.
Depends: ../domain/SEGMENTATION_JOB_PLAN.md, TESTING.md, DEV_ENV.md, ../adr/0034-capability-based-segmentation-runtimes.md.

## Tests-first execution contract

For each implementation wave:
1. Assign accepted requirement IDs in owner docs; link each test to its criterion and those IDs.
2. Write public-boundary tests with independent expected results, fixture data and bounded failure diagnostics.
3. Run them against the previous implementation. Record the expected behavioral failure, not just an import/syntax error. Introduce minimal interfaces only where needed to reach the assertion.
4. Implement the smallest change that satisfies them; rerun targeted tests and directly affected regression modules.
5. Exercise the designated real-process/host lane; run full gates at the integration boundary. No xfail/skip, snapshot refresh, tolerance inflation or automatic retries to turn a real regression green.

Fast tests may fake clock, GPU inventory and service adapter. They must still exercise allocation/state/persistence code. Real lifecycle tests launch actual harmless subprocesses.
Every process fixture records ownership before returning control, always cleans up in finally/finalizers, and captures stdout/stderr, attempt IDs and last observed state on timeout.
Use readiness files/events/barriers and monotonic deadlines instead of fixed sleeps to arrange races. Inject a clock for lease/freshness/timeout unit tests; actual signals need bounded wall time.
Use property/state-machine testing for control sequences and crash points; keep failing seeds in regression cases. Use synchronization to guarantee collision in concurrency tests.

## Acceptance matrix: concrete cases to write

File names below are historical P7f proposals; only `test_nnunet_catalog.py`, `test_gpu_allocation.py`, `test_task_archive.py` and `test_runner_capabilities.py` exist under these names. Split existing combined tests into focused assertions where doing so improves diagnosis.

| Criteria | Proposed tests / independent oracle |
|---|---|
| M1 | `tests/test_nnunet_catalog.py`: enumerate two valid profiles plus missing/corrupt sibling; stable IDs/order and explicit reasons; refresh generation changes on artifact/profile change; no host paths/commands in public payload |
| M1/M2 | Reject traversal, absolute/outside-root and symlink escape, unregistered root, duplicate profile ID, incomplete fold set, absent trainer and altered checkpoint; zero worker launches and no lease acquired |
| M2 | `tests/test_nnunet_profiles.py`: integer labels without regions_class_order; region tuples/order; background rules; invalid/duplicate values and label/name conflicts; profile labels derive from fixture dataset.json, not copied expected implementation output |
| M2 | CT single-channel succeeds; incompatible modality/channel count/multi-configuration/cascade is unavailable with a stable reason; one invalid model does not disable KiTS; changed profile while queued is rejected before execution |
| G1 | `tests/test_gpu_inventory.py`: physical indices 0/6 map to fixture UUIDs despite reversed/reordered CUDA visibility; UI IDs never become local ordinals; duplicates by index+UUID alias are rejected |
| G1/G3 | Missing nvidia-smi/NVML, permission error, N/A memory, stale inventory, removed GPU, busy GPU and foreign context each yield unavailable/unknown, never implicitly free; cap/count bounds and outside-pool selection are rejected |
| G2 | `tests/test_gpu_allocation.py`: synchronized real allocator processes share one durable host slot across workspaces; exactly one wins and stale release cannot free it. The initial conservative policy also queues disjoint sets |
| G2 | Barrier at each reservation step; request all-or-nothing; timeout/failure never strands a partial lease; lock order avoids deadlock; cross-workspace state is shared; malformed/symlink pool state refuses unsafe allocation |
| G2/S4 | Owner exits while descendants survive; missing heartbeat, PID reuse, host reboot and delayed stale release must not free a newer/live generation; cleanup failure blocks the affected devices |
| J1 | `tests/test_external_attempts.py`: duplicate/reordered controls, replay after crash, partial JSON/JSONL writes, atomic replace failure and disk full; recover last acknowledged state; stale attempt cannot publish or change successor state |
| J1/J2 | Real backend and supervisor: restart API during prediction/postprocess/publication; no second predictor; recover cursor once; no duplicate item/ledger/index rows; old terminal and builtin records retain documented behavior |
| J3/J4 | `tests/test_segmentation_lifecycle.py`: pause before claim, during inference, postprocess and immediately before/after atomic commit using barriers; incomplete output is never indexed; paused means zero owned live workers and zero leases |
| J3/J4 | Resume on another approved GPU; completed mask bytes/hashes unchanged; only unfinished cases run. Changed image/profile/model/output blocks resume. Completed-with-errors retries failed items without duplicating successes |
| J4 | Crash after mask rename but before progress/registration; reconcile artifact identity and register once. Crash after registration but before acknowledgement must not rerun or duplicate it |
| J5 | Cancel before claim and race with claim; repeated cancel; cancel vs complete/pause; TERM ignored then KILL; second worker spawn raises; log/claim write fails; every started descendant accounted for |
| J6 | `tests/test_task_archive.py`: active/pausing/reconciling/cleanup-pending archive returns conflict; queued deletion cannot race into launch; terminal archive hides only history; masks/viewer/provenance remain reachable; no source/output deletion |
| S1/S2 | `tests/test_runner_capabilities.py`: missing user manager/delegated controller/namespace/device rule/required limit prevents launch with a specific reason; no advertised strict mode after fallback; budgets bounded across concurrent jobs |
| S1 | Real disposable cgroup: child/grandchild and setsid descendant stay within attempt boundary; CPU/memory/pids/runtime limits are effective. Exercise exceed-limit behavior only inside verified test cgroup with conservative operator-approved limits |
| S1 | Real sandbox: writes to copied sources/model/outside sentinel denied; scratch/derived writes succeed; symlink escape denied; attempted network to a disposable local listener is denied. No external traffic or real patient data |
| S1/S2 | Disk full during publication, excessive logs and low space stop only the owned job and preserve committed files. Local/server report no aggregate quota under ADR-0034; an optional quota-backed deployment must prove its tiny disposable hard limit separately |
| S3/S4 | `tests/test_runner_cleanup.py`: unrelated sentinel under same UID and separate unit survives cancel, hard runner crash, plugin crash and orphan cleanup; unknown/foreign UID/unit/start identity is never signalled |
| S3/S4 | Worker leader dies while its grandchild ignores TERM; cleanup waits/escalates for descendants; unit-empty plus GPU-context checks gate release; lingering context yields cleanup_pending, never GPU reset or arbitrary kill |
| U1 | Vitest: catalog/GPU selection sends IDs and normalized cap; stale options and unavailable profile disable Run with reason; pending controls are not displayed as completed; every lifecycle state translated; view-only hides writes |
| U1/J2 | Playwright on real API/supervisor: start -> close all pages -> reopen -> progress; pause -> no leases -> resume -> complete; cancel -> cleanup; archive; API restart; second browser sees the same durable state |
| U1 | Direct API requests from view-only routes cannot pause/cancel/resume/archive/clean. No arbitrary argv, executable, host path, PID or cgroup may be supplied through control payloads |
| V1 | Adversarial parent environment (real-looking nnUNet_results/CUDA_VISIBLE_DEVICES/FAKE_* settings) cannot change fake fixture behavior; force an assertion failure after spawn and verify fixture finalizer reaps owned descendants |

## Environment lanes and gates

| Lane | Environment and trigger | Required evidence |
|---|---|---|
| Fast contract | CPU-only, no CUDA/torch/model install; every PR | Profile/schema/path/state tests, API snapshot/types, frontend units, lint/types/requirements; zero dependency on host GPU IDs |
| Real-process fake inference | Linux, synthetic NIfTI, fake official CLI only; every PR | Process trees/signals, allocation races, daemon/API restart, incremental indexing, source/model hashes; serial and bounded parallel |
| Full compatibility | Reproducible Python 3.12 + pinned radiomics extra and locked Node deps; required integration/publication gate | Full pytest incl. radiomics/IBSI; Vitest; generated API/types/mock consistency; dead code and bundle size |
| Browser | Chromium and Firefox with provisioned browsers, real backend and disposable workspace; integration/publication gate | Lifecycle/reconnect/view-only plus existing converter, task, curation, viewer and radiomics journeys; TST-07 before/after |
| OS isolation | `make test-host`, explicit supported host, private disposable units, no GPU | Required backend cgroup/write/network effects, descendant crash cleanup, sentinel unchanged; absent required capability blocks acceptance. Optional namespace/quota/logout limits stay explicit |
| GPU acceptance | Explicit operator-approved idle UUIDs; manual phase sign-off | TST-21 one/two-case runs plus release/recovery/control checks; no device reset/compute-mode changes; no grabbing busy GPUs |

CI runners must not receive production model roots, workspace paths or GPU reservations. All writes belong under tmp_path or a run-created browser directory; data are synthetic. Never run the shared host out of memory, disk or processes to test a limit; prove the disposable boundary first.
Use separate tmp roots, pool namespaces, sockets/ports and fake model roots per worker. Do not weaken pool coordination tests by accidentally giving competitors different pool namespaces.
GPU-free host/browser fixtures report 64 GiB of synthetic VRAM and map only their synthetic UUID to `/dev/null` through a test-owned launcher. This permits testing real user-service and sandbox effects under the accepted memory policy without exposing a real GPU. Actual UUID/device-minor resolution remains a separate GPU acceptance obligation.
Pin node package installation to package-lock; preflight browser binaries and backend dependencies. E2E runners must prove the backend Python is executable in the chosen container/host topology; a Node-only image is not assumed to contain host conda Python.
Record dependency/runtime versions, command, commit, environment lane, skips, seeds, logs and teardown outcome. Upload diagnostics on failure with synthetic paths redacted; mark incomplete lanes as incomplete.
Run a deterministic collision case in both serial and bounded-parallel contexts; repeat race/fault cases only for documented scheduling coverage, never as automatic pass-on-retry.

## Failure investigation policy

1. Preserve the first failure, exact command, versions, fixture identities, seed, logs, process/lease state and exit code. Clean only verified test-owned resources.
2. Reproduce the smallest case under the recorded environment, then its module serially. Compare with the known baseline and the normal bounded-parallel lane.
3. Classify: product regression, test race/leak, missing/mismatched dependency, sandbox/port/permission issue, stale generated contract or unsupported host capability.
4. Product regression: fix production behavior with the failing regression test retained. Harness defect: fix isolation/readiness/finalizers and add a test of that failure mode. Environment defect: make preflight fail clearly and repair the declared environment; do not alter product assertions to suit it.
5. Review contract/schema/mock changes semantically before regeneration. Never blindly bless snapshots or rerecord real defects; never remove a failing unrelated suite from the gate.
6. Rerun the affected tests plus coupled pipelines. At integration run full required lanes once green; preserve existing skipped lanes as gaps until their designated environment executes them.

P7g sign-off requires every proposal criterion mapped to accepted requirements and passing tests, full compatibility/browser gates, and real host evidence. Fast mocks do not certify containment, GPU release or logout survival.
