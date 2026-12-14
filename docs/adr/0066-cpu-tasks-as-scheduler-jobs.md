# ADR-0066 CPU-heavy builtin tasks as their own scheduler jobs
Status: Proposed (steps (a), (b) and (c) implemented; automated source verification passed; native-release and owner/site acceptance pending) · Date: 2026-11-12
Amends: ADR-0063 §7 (a compute profile may ask for no GPU) and §9 (which tasks reach the scheduler). Does not change: R1, ADR-0034 (the API process runs no scheduler command), the task protocol (TASKS.md §Protocol), deployments without a scheduler.

**Context.** Under ADR-0063 only external GPU tasks (`segment.nnunet`) become scheduler jobs. Builtin tasks (`dicom.convert`, `radiomics.pyradiomics`, the analyzers, `voi.extract`) run in the job workers of the app process (BE-06), so on a cluster they run inside the app job: they share its CPUs and memory (`CPUS`, `MEMORY` in `rw.env`), they end when the app job reaches its wall time or is stopped, and a long conversion or radiomics run cannot outlive it (ROADMAP §Open after P7). The reference site showed that a compute job submitted by the app survives an app-job restart and is found again (HPC_ACCEPTANCE.md M20, M21), but only for the GPU task.

**Decision (proposed).**
1. **Opt-in per run, off by default.** Where the runner reports a SLURM backend and at least one valid CPU profile, the task form of a builtin task offers "Run in the app" (default, today's behavior) and each valid CPU profile. Everywhere else nothing changes. Estimates (`mode: estimate`) always run in the app.
2. **CPU compute profile.** A profile with zero GPUs is a CPU profile: account, partition, CPUs, memory and wall time, validated by `sbatch --test-only` exactly as a GPU profile (ADR-0063 §7, §8). The operator file's `slurm.partitions` and `limits` bound it; a GPU partition is refused for a CPU profile and a CPU partition for a GPU profile, from what the scheduler reports. GPU tasks list only GPU profiles; builtin tasks list only CPU profiles.
3. **One mechanism: the runner and the existing protocol.** A builtin run sent to the scheduler is published to `queue/{job_id}/` like an external one. The runner submits one job whose script runs the task's builtin entry (`run(job_dir) -> int`) with the release's application interpreter and import path, not the runner's GPU environment. `job.json`, `progress.jsonl`, `result.json` and `cancel` are unchanged, and the API follows the run as it follows an external run. No second submission path, no scheduler command in the API process.
4. **Lifecycle.** The job is a separate scheduler job named after the run: it continues when the app job ends, and the next app job finds it by name (ADR-0063 §6). Cancel uses `scancel`; resume starts a new job that skips finished items (existing `resume.skip`). Pause is not offered for these tasks. A job that ends without `result.json` is `failed` with the log tail and the scheduler's accounting.
5. **Storage and scratch.** The task reads source roots and writes only its `output_dir` in a derived root, both on storage the compute node mounts at the same path (ADR-0064). The job dir stays in the application state in HOME. Temporary files, the DICOM inventory and the task's `TMPDIR` use job-local disk (ADR-0063 §11). A run whose output workspace expires before the requested time is refused, as for GPU runs.
6. **Resources inside the job.** The task receives the profile's CPU count as its worker and thread budget (the settings that `JOB_WORKERS` and `DICOM_CPU_THREADS` give it in the app). It runs with the user's own permissions, as the job workers do today; no sandbox or network confinement is claimed for it.
7. **Order of work.** (a) CPU profiles and the generic path, proven with an analyzer and `voi.extract`; (b) `radiomics.pyradiomics`; (c) `dicom.convert`, last, because its source operations have their own recovery and inventory (DCM-17). Each step ends with a run on the reference site recorded in HPC_ACCEPTANCE.md.

**Consequences.**
- + A long conversion or radiomics run no longer depends on the app job's wall time, and no longer competes with the viewer for the app job's CPUs and memory.
- + The app job can stay small; CPU and memory are requested per run, where the queue allows.
- − Queue wait: a short task is slower as a job than in the app, which is why the app stays the default.
- − Builtin tasks get a second way to run; the same task must behave the same in both, so the acceptance tests run each migrated task both ways.
- − The compute node must have the release and its environment at the same path (true for HOME on the reference site; a site fact elsewhere).

**Alternatives rejected.** A larger and longer app job: still ends with the app and holds resources while idle. Steps (`srun`) inside the app job: die with it. Turning each builtin task into an external plugin with its own environment: duplicates manifests and environments for code that ships with the app. Submitting from the API process: against ADR-0034 §1.

**Owner review.** The implementation follows the proposed defaults and order in decisions 1,
4 and 7, including step (c), as requested in the implementation plan. Formal acceptance of
this proposed ADR remains with the owner. Evidence and remaining site checks live in
HPC_ACCEPTANCE.md.

**Storage clarification for review.** In decision 5, job-local DICOM inventory means the
conversion's working copy. The recoverable inventory remains persistent; its lifecycle is
specified in DICOM_CONVERTER.md. This does not move authoritative recovery state into scratch.
