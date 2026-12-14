# HPC acceptance: site facts and checklist

Scope: what is known about each cluster the HPC deployment is tried on, and what must be run there before it is accepted (OPS-20, OPS-23).
Read when: working on ADR-0063 or ADR-0064, or recording a result from a cluster.
Depends: DEPLOYMENT.md (OPS-20, OPS-23, OPS-24), HPC_INSTALL.md, STORAGE_SETUP.md, ../adr/0063-app-as-slurm-job-validated-compute-profiles.md, ../adr/0064-storage-locations-local-and-managed-workspaces.md.

The application and its ADRs are site-agnostic; this file is where a site is named. One section per site.

| Level | Meaning |
|---|---|
| DOCUMENTED | Supported by the site's official documentation |
| USER-TESTED | The owner ran it on the site |
| UNVERIFIED — MARVIN | Needs a run on the site or a formal policy confirmation |
| BLOCKED — MARVIN | Known not to work or not to be permitted; the feature stays off there until a supported mechanism is identified |

A local or fake-scheduler test never changes a level. Only the owner records a result, with its date.

## Marvin — University of Bonn

Source: official documentation at https://wiki.hpc.uni-bonn.de (JavaScript-rendered).
These are site facts, not application defaults; none is built into the code.

| Topic | Fact | Level |
|---|---|---|
| Login nodes | No computations, long-running services, processes after logout or `screen` | DOCUMENTED |
| Access | University network or VPN; SSH key registered through FreeIPA | DOCUMENTED |
| Hosts | `marvin.hpc.uni-bonn.de`; `gpu.marvin.hpc.uni-bonn.de` (`login03`: software environment of the GPU nodes, no GPU) | DOCUMENTED |
| Compute-node SSH | From a login node, while the user has a job on that node | DOCUMENTED |
| Account | `--account` is required; `sshare -U` and `sacctmgr show assoc` list associations | DOCUMENTED |
| GPUs | Requested with `--gpus`; CPUs and memory may follow the GPU count unless given | DOCUMENTED |
| Environment | `--export=NONE` recommended; then `unset SLURM_EXPORT_ENV` before job steps | DOCUMENTED |
| Tools | `sinfo`, `scontrol`, `squeue`, `sacct`, `seff`, `srun --pty` | DOCUMENTED |
| Partitions | `<node-type>_<queue-type>`; node types `intelsr`, `lm`, `vlm`, `sgpu` (32 nodes, 4× A100 80 GB), `mlgpu` (24 nodes, 8× A40 48 GB) | DOCUMENTED |
| Queue limits | `devel` 1 h, `short` 8 h, `medium` 1 day, `long` 7 days; some queues add job and node limits | DOCUMENTED |
| Mail | Notifications need an `@uni-bonn.de` address | DOCUMENTED |
| HOME | 100 GB, persistent, snapshots; no quota command (`du` estimates) | DOCUMENTED |
| Workspaces | `ws_allocate` on `scratch` or `mlnvme`; give the duration (default one day); 90 days, three extensions, 360 days in total; deleted 21 days after expiry; `ws_extend` needs the same `-F`; reminders in `~/.ws_user.conf` | DOCUMENTED |
| Lustre | Set striping before writing; moving files does not restripe them | DOCUMENTED |
| Job-local `/tmp` | Local SSD, about 2 TB per node, private to the job, removed at job end | DOCUMENTED |
| Software | `Miniforge3` module and conda-forge; Anaconda default channels not allowed; Lmod, EasyBuild, Apptainer | DOCUMENTED |
| Scheduler (2026-11-11) | `sinfo` GRES `gpu:a40:8` (`mlgpu_*`), `gpu:a100:4` (`sgpu_*`); `jupyter_default` (2 h, CPU) also exists; all partitions `AllowAccounts=ALL`; owner association QOS `normal`, MaxJobs 300, MaxSubmit 300 | USER-TESTED |
| Compute-node network (2026-11-11) | conda-forge, PyPI, npm registry and GitHub answer 200 from `intelsr_devel` | USER-TESTED |
| Python on login nodes (2026-11-11) | `/usr/bin/python3` 3.9; `Miniforge3/24.1.2-0` base 3.10 | USER-TESTED |
| Compute-node SSH from outside (2026-11-11) | `ssh -J <login alias> <node>` from the owner's computer asked for a password (the node did not accept the default key offered); not retried with the registered key | USER-TESTED |
| Storage (2026-11-11) | HOME `nfs4`; Lustre `/lustre` mounted with `flock` (cluster-wide locks) | USER-TESTED |
| Nested submission (2026-11-11) | `sbatch`, `squeue`, `scancel`, `sacct`, `seff` work from inside a job | USER-TESTED |
| App as a job | `dev_viewer.sh` on `intelsr_long` (7 days, 4 CPUs, 16 GB): development backend and Vite inside the job; `start`, `stop`, `status`, `log` from the login node | USER-TESTED |
| Connection | VS Code "Forward a Port" to `node:port` reaches the app in the job; the app listens on the node's interface. Works, but whether the login-to-compute segment is encrypted is not established (M7) | USER-TESTED |

### Acceptance plan

Ordered by priority. `dev_viewer.sh` stays the USER-TESTED reference; `rw-app.sbatch` replaces it only after groups A to F pass here.
Procedures: HPC_INSTALL.md. Record each result in the Level column with its date; a failed or forbidden item becomes BLOCKED — MARVIN.

| # | Check on Marvin | Pass when | Level |
|---|---|---|---|
| **A** | **Application job startup and shutdown** | | |
| M1 | `rw-native.py prepare` inside an interactive allocation | A release is built; compute nodes reach conda-forge, PyPI and npm | USER-TESTED 2026-11-11: job 28808939 (`intelsr_devel`, node159), release `native-20261111-3d845b7`, both smokes pass, every package from conda-forge; `prepare` needs Python ≥ 3.11 before `a3d6b5f` |
| M2 | `rw-app.sbatch start`, `status`, `log`, `stop` with the owner's account and a CPU partition | The job runs, the app answers, `status` shows node and port, `stop` ends it and removes both files in HOME | USER-TESTED 2026-11-11: job 28809200 (node159): health 200, `status` node and port, `stop` → SIGTERM, clean shutdown, both HOME files removed |
| M3 | The site formally permits an HTTP application server inside a compute allocation | A written answer from the site; the tested run alone is not approval | UNVERIFIED — MARVIN: no site answer available (2026-11-11) |
| **B** | **VS Code forwarding with `BIND=loopback`** | | |
| M4 | Open the job's node in VS Code Remote-SSH and forward the port | The sign-in page loads through the forward; record whether the site allows a VS Code server on a compute node | UNVERIFIED — MARVIN: not reached 2026-11-11 (job 28812666, node075); VS Code on the node not available to the owner; direct SSH asked for a password |
| **C** | **Existing forwarding with `BIND=node`** | | |
| M5 | From VS Code on the login node, "Forward a Port" to `<node>:<port>` | The sign-in page loads, as with `dev_viewer.sh` | USER-TESTED 2026-11-11: job 28812980 (node073) and 28813625 (node083), `BIND=node`; SSH forward through the login node to `<node>:<port>`, sign-in page and sign-in work |
| **D** | **Network exposure and transport security** | | |
| M6 | From a second account or node, connect to the job's port in both bind modes | Recorded: who can reach the interface and who can reach loopback | USER-TESTED 2026-11-11 (one account only): `BIND=node` (job 28816627, node073) answers from the login node and from another compute node (node075); `BIND=loopback` (job 28816638, node073) refuses both and answers only inside the job; whether other users' processes on the same node reach loopback was not tried |
| M7 | Establish which segments of each forward are encrypted (site documentation or support) | Recorded per bind mode; until then no deployment here is called secure | UNVERIFIED — MARVIN: no site answer available (2026-11-11) |
| M8 | Open OnDemand, JupyterHub or another site-approved forward is offered | Recorded; optional launcher only | UNVERIFIED — MARVIN: no site answer available; a `jupyter_default` partition exists (2026-11-11) |
| **E** | **Session authentication and credential protection** | | |
| M9 | Unauthenticated request, wrong code, right code, second browser | Refused, refused, accepted, asks again | USER-TESTED 2026-11-11 (job 28813625): unauthenticated API 401, wrong code 401, right code 303 and the owner's browser signs in; second browser not tried |
| M10 | Inspect the job log, `scontrol show job` and `squeue` output; modes of the two HOME files | The code appears nowhere but its 0600 file; the folder is 0700 | USER-TESTED 2026-11-11 (jobs 28809200, 28813619): code found 0 times in the job log, `scontrol show job`, `squeue -o %all`, `app-job.json`; files 0600, folder 0700 |
| M11 | After `stop`, a time-limit end and `init --new-code` (ADR-0065) | After `stop` or the limit nothing answers on the old port; the next job accepts the code of `rw.env`; after `init --new-code` and a restart the old code is refused | USER-TESTED 2026-11-11: after `stop` (28816627) the port refuses connections; after `init --new-code` the next job (28816638) refused the old code (401) and accepted the new one (303); after the time limit (28813625) both HOME files were removed |
| **F** | **HOME file locking and SQLite WAL** | | |
| M12 | `rw-native.py run` start check on HOME; HOME filesystem type | The check passes, or names what fails; recorded | USER-TESTED 2026-11-11: HOME is `nfs4`; every `run` passed its lock and SQLite WAL check on HOME (jobs 28809200 to 28813625) |
| M13 | `flock` on a Lustre workspace (project locks, OPS-24) | Two processes on two nodes exclude each other | USER-TESTED 2026-11-11: job 28814804 (node073, node075): Lustre mounted with `flock`; the second node was refused while the first held the lock and got it when released; the app's lock and WAL probe also passes on Lustre |
| **G** | **Nested `sbatch` from the app job** | | |
| M14 | `sbatch --test-only`, then a trivial `sbatch`, from inside the app job; also `squeue`, `sacct`, `scancel`, `seff` | Accepted; a refusal sets job submission to BLOCKED — MARVIN | USER-TESTED 2026-11-11: steps in app job 28813625 (node083), scheduler variables removed: `--test-only` accepted, `sbatch --wrap=true` 28814806 COMPLETED, `squeue`, `scancel` (28814807), `sacct`, `seff` work |
| M15 | Only if M14 fails: a site-supported submission service (scheduler REST API with a user token) | Identified and documented by the site, or submission stays blocked | Not needed: M14 passed (2026-11-11) |
| **H** | **Scheduler permissions and account associations** | | |
| M16 | `sshare -U`, `sacctmgr show assoc`, `scontrol show partitions`, `sinfo` for the owner | Accounts, partitions, limits, GPU types and concurrent-job limits recorded | USER-TESTED 2026-11-11: account `<account>` (single association, QOS `normal`, MaxJobs/MaxSubmit 300); partitions and limits in the site facts; the same seen by the runner inside app job 28815483 (`GET /compute`) |
| M17 | `--gres=gpu:N` and `--gpus=N` with `--test-only` | The site's GPU request form recorded | USER-TESTED 2026-11-11 (`--test-only` from app job 28813625): `--gres=gpu:1`, `--gpus=1` (`mlgpu_devel`), `--gres=gpu:a100:1`, `--gpus=a100:1` (`sgpu_devel`) all accepted; in the app (job 28815483) a 1-GPU `mlgpu_devel` profile was `valid` with the scheduler's start estimate and a 2 h profile `rejected` by the operator limit |
| **I** | **Workspace discovery, expiration and renewal** | | |
| M18 | `ws_list` output; `ws_allocate` and `ws_extend` on a login node and inside a job | Format recorded; where the commands work recorded | USER-TESTED 2026-11-11 for discovery: `ws_list` fields recorded (parsed by the runner); `ws_allocate` works on a login node; the runner inside app job 28815483 lists both workspaces with filesystem, expiry and extensions. Open: `ws_allocate`/`ws_extend` inside a job; a location registered below a workspace shows no expiry (ROADMAP) |
| M19 | A dataset in a workspace listed in `ALLOWED_DATA_ROOTS`: create and reopen a project | Works; paths are identical on login and compute nodes | USER-TESTED 2026-11-11: app job 28815417 (node147): `<ws>/fixtures/synthetic` registered read-only; project created, imported, reopened (`storage_available`); radiomics run (1520 feature rows) and `dicom.convert` into `<ws>/derived`; fixtures unchanged; paths identical on login and compute nodes. Data and output roots must not overlap (start refused, job 28815161) |
| **J** | **Independent lifecycle of application and compute jobs** | | |
| M20 | Stop the app job while a compute job it submitted runs (needs M14) | The compute job continues and writes its outputs | USER-TESTED 2026-11-12: app job 28845090 stopped 11 s after its compute job 28845114 (`mlgpu_devel`, 1 A40) started; the compute job ran on and ended COMPLETED 0:0 (56 s), mask written. The job was short: the stop came about 45 s before its end |
| **K** | **Recovery after restarting the application** | | |
| M21 | `start` again after M20 | The app finds the compute job again and shows its real state; projects and settings are intact | USER-TESTED 2026-11-12: app job 28845393 showed the run `completed` with scheduler job 28845114 (state, accounting, efficiency) and its registered mask; project and settings intact; no run errors |
| **L** | **Graceful termination before the wall-time limit** | | |
| M22 | An app job with a short `TIME` | SIGTERM arrives before the limit, the app shuts down cleanly, both HOME files are removed | USER-TESTED 2026-11-11: app job 28813625 (`TIME` 50 min) got SIGTERM at 47:56, clean shutdown, COMPLETED 0:0, both HOME files removed |
| M23 | One GPU segmentation run end to end (needs M14, M16) | OPS-20 for this site | USER-TESTED 2026-11-12: `segment.nnunet`, profile `kits2023-dataset220` (13/13 artifacts match, job 28845063), compute profile `a40-devel`, one synthetic 64×64×48 case: submitted by the app, mask registered as a segmentation set. The mask is empty (synthetic volume), so this shows the path, not segmentation quality. The app needed `PLUGINS_ROOT` to list the task (fixed in `rw-native.py` afterwards) |

### Status

| Area | Status |
|---|---|
| App as a job with the development servers (`dev_viewer.sh`, `intelsr_long`) | USER-TESTED |
| Forward to `<node>:<port>` from the login node | USER-TESTED for reachability; its encryption is UNVERIFIED — MARVIN (M7) |
| `rw-native.py run`, `rw-app.sbatch`, `rw.env`, session sign-in | USER-TESTED 2026-11-11 for A (M1, M2), C (M5) and E (M9, M10); B (M4) not reached; M3 UNVERIFIED — MARVIN |
| Secure transport | UNVERIFIED — MARVIN (D); `BIND=node` is not a verified secure deployment |
| Compute-job submission from the app | `sbatch` from inside the app job works (M14, 2026-11-11); submission by the app itself, stop and restart around a running compute job USER-TESTED 2026-11-12 (J, K, M23; one short run on one A40) |
| Compute profiles, scheduler status, storage registry, workspace status, backups | Runner discovery, profile checks and workspace discovery USER-TESTED 2026-11-11 (job 28815483); the scheduler status of a real run USER-TESTED 2026-11-12 (M21); backups: UNVERIFIED — MARVIN |
| BLOCKED — MARVIN items | None recorded (2026-11-11) |

### CPU implementation evidence awaiting owner acceptance

Automated checks below ran on Marvin against the working source without Git. They do not
change any Level above. The owner still records acceptance; the candidate has not been
prepared or deployed as a new native release.

- 2026-11-14, parent job `28924408`, `intelsr_devel`, account `ag_irumls_effland`:
  a real CPU profile validated, estimates stayed in the app, and radiomics produced the same
  36,160 feature rows through both execution paths. The API and runner were closed while
  scheduler job `28924416` was RUNNING; recovery retained its job identity and results.
- The same parent produced a nonempty `voi.extract` image/mask crop, and compared one
  DICOM series in-app and through scheduler job `28924669`: voxel hashes, shape and affine
  matched. The scheduled workspace conversion used an explicitly chosen new dataset folder.
  All synthetic source-file hashes were unchanged.
- Evidence: `~/rw-acceptance/no-git-cpu-28924408/evidence.json`, its parent log and the
  private queue's scheduler/attempt records. API calls used `TestClient`; this is source
  integration evidence, with browser and native-release verification recorded separately.
- Additional parent `28924710`: exact DICOM metadata rows and sidecar hashes matched
  (no fields ignored). Project conversion job `28924740` completed while the API and runner
  were absent, including its optional phase checkpoint. Two recoveries retained the same
  operation/run/job, one case/item/import and unchanged committed output hashes. A
  dataset-local project backup/import round trip preserved state and image hashes.
  Evidence: `evidence-extra-28924710.json` in the same evidence folder.
- Parent `28925140` strengthened backup acceptance on a separate disposable dataset/workspace:
  one indexed case/item/import survived backup and bundle import, preserving project metadata,
  image voxel hashes and geometry. Evidence:
  `~/rw-acceptance/no-git-backup-28925140/evidence-backup-28925140.json`.

Infrastructure: Git metadata on login02 is blocked by NFS. No Git commands, push, lock
removal, mount changes or replacement of `dev_viewer.sh` form part of this continuation.
The initial recovery copy remains `~/rw-acceptance/recovery-20261113-28880413/`.
Subsequent changes need a source snapshot and hashes until the site restores reliable Git
access; native `prepare` uses Git and stays pending.

Site acceptance remains open for M9's second fresh browser, M18 inside an allocation,
M6's second-account scope, and the site's M3/M4/M7/M8 permission and encrypted-access
answers. Software-rendered browser tests do not establish an approved or encrypted route.

Final browser verification: job `28927417` passed all 144 Chromium/Firefox cases in one
complete run. Both WebGL2 probes passed with software rendering. Earlier failures led to
the interpreter override in the runner test, viewport scrolling for menus, removal of a
redundant Cohort toggle in the test, and explicit waits for asynchronous Open operations.
The original failures and follow-up logs remain in `~/rw-acceptance/`.

Source gates `28926199` passed `make check FULL_TESTS=1` and the serial
`make test-runner FULL_TESTS=1`: 1,593 backend, 662 frontend and 155 runner tests,
plus lint, types, API types, dead code, bundle size and requirement tables. Ruff used the
temporary `--no-respect-gitignore` adaptation documented in the continuation handoff;
the repository Makefile was unchanged. The final browser run and the latest Open-wait
lint/types/requirement checks (`28927408`) also completed with exit code zero.

### Native snapshot manual test — 2026-11-15

At the owner's request, build job `28984460` prepared
`native-20261115-snapshot-a279f16` from the verified source archive (SHA256
`a279f16a7417eca8b9f688f80d97bd3d4ed492c22a901a9cfbed89d9aac8508e`).
It reused the native installer build/smoke functions and the matching pinned conda environment,
without Git; the release metadata explicitly identifies snapshot provenance. Both native
IBSI and DICOM smokes passed. This is a test candidate, with the committed release still pending.

App job `28984594` uses `intelsr_short`, account `ag_irumls_effland`, four CPUs and
16 GiB for a four-hour allocation. It has separate state/settings/credentials and a new
synthetic-data workspace; the existing `rw.env` and production workspace were unchanged.
Six CT cases/twelve scans were indexed. Scheduler radiomics job `28984660` completed through
the candidate's real API/runner. An authenticated Chromium check rendered its CT/mask views
with WebGL2, no page errors, and confirmed that a fresh browser context asks for sign-in.
Evidence: `~/.local/share/radiology-workbench-manual-test-20261115/` contains
`build-report.json`, `deployment-ready.json` and `browser-smoke.json`.

The manual-session helper is `~/rw-acceptance/manual-test-20261115.sh`
(`status`, `credential`, `log`, `stop`). It prints the current forwarding target without
exposing the code in the app log. This uses the owner's existing `BIND=node` route; M3/M4/M7/M8
and owner acceptance remain open. These automated results do not change USER-TESTED levels.
