# Segmentation execution backends

Scope: deployment topology, operator configuration and capability contracts for segmentation.
Read when: deploying local/server inference or the SLURM backend.
Depends: ../adr/0034-capability-based-segmentation-runtimes.md, SEGMENTATION.md, TASKS.md, ../ops/DEPLOYMENT.md.

## Deployment matrix

| Backend | Application | Execution | Resource authority | Acceptance |
|---|---|---|---|---|
| `local` | Web app on the workstation, native (OPS-22) | Existing Python/conda environment on the same Linux host | Verified user-service cgroup; unprivileged sandbox | Linux implementation; other desktop OS adapters and Electron remain future work |
| `server` | Web app on `john`, native (OPS-22) | Existing `torch` conda environment | Same owned cgroup/sandbox backend; cooperative host GPU pool | Real process and inference acceptance required |
| `slurm` | Web app plus lightweight runner on an approved submission host (OPS-23) | Compute allocations; never inference on a login node | Scheduler allocation, site policy and declared worker capabilities | Submission adapter tested against a fake scheduler only; real HPC acceptance open (OPS-20) |

The browser and API use the same task/job protocol for every backend. A backend is a deployment choice, not arbitrary code supplied by the browser. Three deployments do not imply that a local API can spawn processes on another machine; remote dispatch needs its own approved queue/transport contract.

## Local/server trust and limits

- Trusted first-party code, model checkpoints and operator-owned conda environments. No hostile-code or cross-UID isolation claim.
- User-service cgroups own complete attempts including setsid descendants. CPU, memory, swap, task and runtime bounds must pass an effective probe before advertising GPU tasks.
- Landlock ABI ≥ 3 restricts content writes/truncation/removal/linking to job/output roots, with explicit device/shared-memory allowances and write/truncate access to the calling PID's `/proc/PID/task` and `/proc/PID/comm` for native thread names. Other PID directories and procfs controls stay denied. Seccomp denies non-Unix socket creation and io_uring setup; descendants inherit restrictions. These controls do not establish a private network namespace, general metadata confidentiality or exclusive device ownership. Reads and Unix sockets stay open: a sandboxed process can reach same-UID services such as the user D-Bus at `/run/user/$UID/bus` and ask `systemd-run --user` to start an unsandboxed process that opens IP sockets and writes outside the job roots (verified 2026-11-28, assessment R09-F10). Each attempt unit asks systemd to hide the session bus and the service manager's private socket (`InaccessiblePaths=` on `%t/bus` and `%t/systemd`), which takes effect only where the host lets the user manager create user namespaces; the attempt then tries to connect to both sockets and to the address in `DBUS_SESSION_BUS_ADDRESS`, and writes `Session bus: contained` or the reachable sockets into the run log. The runner's startup probe makes the same check through the sandbox, prints `session bus: …` and reports it in the runner's `execution.session_bus` (`contained`, `reachable`); it never blocks readiness. On a host whose AppArmor restricts unprivileged user namespaces (Ubuntu 24.04 by default) systemd skips the hiding without failing, so the bus stays reachable and is reported as such (owner decision W5-GPU, 2026-12-01: contain where possible). Where the hiding works, the attempt also runs in a private user namespace, so files readable only through a supplementary group are not readable by the task. The sandbox therefore limits mistakes in trusted code; it is not a containment boundary against hostile plugin or model code (ADR-0070).
- A private per-attempt Unix socket accepts only same-UID callers in the owned cgroup, matching attempt identity, the two approved nnU-Net executable names from the configured environment, and an allocated GPU subset. The watchdog launches each official CLI in its own sandbox within the same resource cgroup, so CUDA can name its own threads without a writable `/proc` tree or a wider device allowlist. The file-queue wrapper remains sandboxed too.
- CUDA visibility selects approved GPUs by UUID. Resolve each UUID to its Linux device minor using the NVIDIA driver's procfs metadata; inventory indices may differ from device minors.
- Admission follows ADR-0039: fresh total minus used memory must meet the operator's `gpu_min_free_mb` budget (default 16384 MiB per GPU). GPU utilization and unrelated compute processes do not independently block selection. Unknown memory refuses admission. One durable host-pool slot serializes participating attempts across workspaces.
- Reservations are retained after runner death. Only verified boundary emptiness and fresh accounting with no GPU process in the owned attempt permit release; unrelated contexts may remain. Ambiguous launch/ownership/accounting requires reconciliation. No arbitrary PID kills, resets or eviction.
- RAM is bounded explicitly. `john` started with 32 GiB, CPU quota 12, numerical thread count 1 and GPUs selected from physical indices 0..7; the deployment file's `limits` set how much one run takes (ADR-0076). Pool membership grants no right to interrupt outside work.
- File-size limits, bounded logs and free-space monitoring reduce storage risk; no aggregate disk quota is claimed. `/dev/shm` is shared runtime storage. Linger is optional: closing a tab does not stop inference, but logout, eviction or reboot may interrupt it.
- R1/R4/R5 remain in force. No sudo, policy changes, runtime package/model downloads or external network requests.

## Operator configuration

Create a private (0600), operator-owned JSON file. Paths below are placeholders; source/model roots must not overlap workspace/derived/state roots except the explicit PRJ-19 case below. The configured interpreter is used explicitly; shell activation is unnecessary during a job.

```json
{
  "deployment": 1,
  "backend": "server",
  "environment": "/operator/conda/envs/torch",
  "workspace": "/operator/workbench/workspace",
  "source_roots": ["/operator/data"],
  "model_roots": ["/operator/nnUNet_results"],
  "derived_roots": ["/operator/workbench/derived"],
  "gpu_pool": ["0", "1", "2", "3", "4", "5", "6", "7"],
  "limits": {"cpus": 12, "memory_mb": 32768, "tasks": 128, "seconds": 43200, "gpus": 2}
}
```

All participating runners on one host/Unix identity must use the same pool state. Default: `~/.local/state/radiology-workbench/gpu-pool`; `state_dir` is intended for an explicitly coordinated installation or disposable test namespace, never an independent production pool per workspace.

PRJ-19 datasets may be listed in optional `managed_datasets`, with each exact dataset present in `source_roots` and its exact `derived/` folder in `derived_roots`. Runtime paths must be canonical and the dataset must contain `.workbench/projects/`. Only the current output subfolder becomes writable; generated/state files cannot be submitted as source inputs. Model/workspace/pool overlap stays forbidden. This exception never grants write access to the whole source dataset.

Run the GPU-free host acceptance before inference:

```bash
backend/.venv/bin/python -m plugins.runner.probe --run --unprivileged   # from the repo root
```

Then start `scripts/rw-runner.py` with `--deployment /absolute/deployment.json`, the matching `--workspace`, trusted `--plugins`, `--tasks segment.nnunet` and `--concurrency 1`. Admission without a verified configured backend stays closed. While GPU jobs wait, the runner tries one of them per poll (queue order) and refreshes its heartbeat after it; a waiting job's admission script runs once until its `job.json` changes, and the task verifies its model and inputs again at launch.

A run uses at most `limits.gpus` GPUs, which the operator sets from 1 to every device of the pool (8); `limits.cpus` goes up to the host's CPU count, never below 12 (ADR-0076). A deployment file outside these bounds is refused when the runner loads it, not capped. Optional `gpu_ids` (at most `limits.gpus`, and the task form's picker follows that limit) selects physical indices, resolved against fresh inventory to UUIDs. Configure additional devices by UUID. Empty selection uses ready approved devices automatically. Effective count is capped by pending cases; requested devices are never replaced with outside devices. nnU-Net uses its official partitioned inference CLI. A run splits into one part per GPU while `limits.cpus` gives each part three CPU workers. Preprocessing and export workers are 1 or 2 per GPU and kind (`MAX_WORKERS`): two GPUs with 12 CPUs give at most 2 predictors, 4 preprocessors and 4 exporters; eight GPUs need at least 24 CPUs.

The task's **Check GPUs** button waits up to 20 seconds for a new runner inventory reading and refreshes the device choices, free memory and per-GPU budget. Every host GPU is listed with a state: ready (green: in the pool, enough free memory, idle), warning (yellow: usable but shared with other work) or unavailable (red: not in the approved pool or not enough free memory; it cannot be picked). It does not reserve devices or start inference. The state uses the allocator's admission rule; launch checks memory again. Shared memory can change during inference.

## SLURM backend

Off unless the deployment file says `"backend": "slurm"`; `local` and `server` are unchanged. The runner stays on the submission host and only submits and watches; the task runs inside the allocation.

```json
{
  "backend": "slurm",
  "slurm": {"partitions": ["gpu"], "accounts": ["research"], "qos": "normal", "gpu_request": "gres", "scratch": "/local/scratch"},
  "limits": {"cpus": 12, "memory_mb": 32768, "tasks": 128, "seconds": 43200, "gpus": 2}
}
```

The other keys are those of §Operator configuration. Every `slurm` key is optional; none accepts flags or shell text. `accounts` and `partitions` restrict what compute profiles may use (`account` and `partition` name the single one of a deployment without profiles); `gpu_request` is `gres` (`--gres=gpu:N`, default) or `gpus` (`--gpus=N`), as the site requires.

**Compute profiles (ADR-0063 §7–§9).** The user's profiles (`WORKSPACE_ROOT/compute-profiles.json`, API-87) name an account, partition, GPUs (at most 2), CPUs, memory and wall time. The runner reads partitions, their limits and GPU types (`sinfo`) and the user's accounts (`sshare -U`, else `sacctmgr`) in a background thread, tests every profile with `sbatch --test-only` each time it reads the site (when profiles change, on request, and every 5 minutes), and publishes the facts and verdicts in its heartbeat; an unanswered query stays unknown. An empty account or partition means the operator's single `slurm.account` or `slurm.partition`; where the operator gives only a list, the profile must choose. A run names its profile in `settings.compute_profile`; with no user profile the operator file's values are the one profile. Right before `sbatch` the runner tests the profile again (after a silent scheduler, at most every 30 s), refuses it with the scheduler's reason, and refuses an output in a managed workspace that, read again with `ws_list`, expires before the profile's wall time ends.

- **Resources.** One `sbatch` job per attempt: the profile becomes `--cpus-per-task`, `--mem`, `--time`, `--partition`, `--account` and the GPU request, with N capped by the pending cases, the profile's GPUs (at most 2 per job) and `limits.gpus`. The scheduler picks the devices: a run with `gpu_ids` is refused, and the task form hides the GPU picker and Check GPUs and says the scheduler assigns GPUs, up to the per-run cap the runner reports (`gpus_per_run`). `limits.tasks` and `gpu_pool` are not used.
- **CPU profiles and builtin tasks (ADR-0066).** A profile with 0 GPUs is a CPU profile: no GPU request, and its partition must be one without GPUs (a GPU profile needs a GPU partition). With `--app-python`, the runner offers builtin item and row tasks under `PLUGINS_ROOT` (analyzers and `voi.extract`), plus radiomics and DICOM source jobs. The task forms default to "In the app" and offer valid CPU profiles when available; estimates remain in the app. A selected profile makes one scheduler job using the app's interpreter, followed and recovered like a GPU job. DICOM uses `backend/app/tasks/scheduled_dicom.py` to preserve API-owned cleanup, inventory and phase behavior across project and workspace queues, with scheduler attempts mapped to the logical run history. A GPU task refuses a CPU profile and the reverse. Scheduler jobs have no arrays or pause; one attempt at a time still holds across GPU and CPU runs. Radiomics part staging and promotion are specified in RADIOMICS.md.
- **Identity.** The job is named `rw-seg-{attempt}` and its id is kept with the attempt. The attempt is recorded before `sbatch` runs, so a runner that restarts, or that lost the answer of `sbatch`, finds its job again by name and never submits twice. Stopping the runner leaves the job running.
- **Environment.** Every scheduler command runs without the `SLURM_*`, `SBATCH_*`, `SQUEUE_*`, `SACCT_*`, `SINFO_*`, `SRUN_*` and `SALLOC_*` variables of an enclosing allocation (an app running as a job), except `SLURM_CONF`; submissions keep `--export=NONE`.
- **Status.** At most every 10 s the runner asks `squeue` for the attempt's state, pending reason, node, elapsed time and limit and writes them to `scheduler.json` in the job folder; the API exposes that scheduler status in the run's `execution` (API-45/62). At the end it adds `sacct` and `seff` output where the site has them, before `exit.json`, so the run record keeps the final state.
- **Completion.** `exit.json` is written only once `squeue`, or `sacct` where the site has it, shows the job finished or gone; it carries `scheduler_state`. An attempt the scheduler does not list waits 5 minutes from the end of the `sbatch` call before it counts as gone or never submitted; one that never got a job id is then cancelled by name, so a late-accepted submission cannot run unowned. While the scheduler does not answer, the attempt stays `cleanup_pending` and nothing new starts.
- **Cancel.** `scancel`, also for a job still queued. The submission asks for SIGTERM 60 s before the time limit.
- **Scratch and storage.** HOME, TMPDIR and caches of the task live in a private folder under `slurm.scratch`, else `$SLURM_TMPDIR`, `$TMPDIR` or `/tmp` of the compute node, removed when the task ends. Outputs use the approved persistent destination; radiomics stages parts as specified in RADIOMICS.md. Before submission, managed-workspace expiry is checked for the inputs, masks, conversion inventory, dataset destination and declared final project storage, as well as the queue output.
- **Boundary.** The scheduler's allocation is the only resource boundary: no Landlock sandbox, user-service cgroup or native-command broker on compute nodes. One attempt at a time; `max_parallel` and job arrays are not implemented.
- **Needs** the workspace, plugins, conda environment, model, source and derived roots at the same paths on the submission host and the compute nodes.

Site evidence and open checks belong to ../ops/HPC_ACCEPTANCE.md: GPU request syntax,
accounting, signal delivery, shared-storage visibility, quotas and permission for the runner
depend on the site. Source integration evidence does not certify another site's deployment.

## Closure

The accepted work order and current open gates live in SEGMENTATION_JOB_PLAN.md. Environment-specific execution evidence belongs to ../ops/SEGMENTATION_JOB_TEST_PLAN.md; configured paths and fake tests alone never certify a production deployment.
