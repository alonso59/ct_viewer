# ADR-0076 A run may use every GPU of the server
Status: Accepted (owner decision, 2026-12-05) · Date: 2026-12-05
Amends: the GPU maximum of ADR-0033 §3 (initially 4, kept under ADR-0034) and the fixed cap of two GPUs per run added in Wave 5 (`../archive/platform/WAVE-PLANS.md` §Wave 5 plan, step 10).

## Context

A standalone server ran nnU-Net under three caps the operator could not raise:
- 3.8.0 refused a deployment file whose `limits.gpus` was above 2, so that other runs would keep devices of the pool;
- an attempt could never take more than 4 GPUs;
- the deployment file allowed at most 12 CPUs, and every GPU part needs three CPU workers, so a run split into at most four parts.

The owner's GPU server has 8 GPUs, 64 CPUs and 503 GiB of RAM, and the owner wants one run to be able to use all of them.

## Decision

1. The operator's deployment file sets the per-run budget. `limits.gpus` may be anything from 1 to the 8 devices a pool can name, and `limits.cpus` anything up to the host's CPU count (at least 12, so existing files stay valid). No fixed cap per run or per attempt is left in the code.
2. A run uses up to `limits.gpus` ready devices of the approved pool, fewer when fewer items are pending. Explicit `gpu_ids` may name up to that many. The task form's GPU picker follows the limit the runner reports.
3. nnU-Net splits a run into one part per GPU while the CPU budget allows three workers per part. Worker counts per GPU stay bounded (`MAX_WORKERS`).
4. HPC compute profiles keep their limit of 2 GPUs per job. The scheduler assigns those devices, and that limit is a separate decision.

## Consequences

- One run can hold every GPU of the pool, and a second run waits until devices are free. Sharing is now set by the operator through `limits.gpus`, not by the code.
- The CPU and memory budget must grow with the GPU count. The run's cgroup enforces `limits.cpus` and `limits.memory_mb`, so 8 parts need at least 24 CPUs and enough memory for 8 predictors.
- A deployment file written for 3.8.0 (`limits.gpus` at most 2) stays valid.
- The nnU-Net `task.json` changes (the GPU picker's maximum and help), a declared manifest-hash break: an nnU-Net run paused or interrupted before the upgrade resumes only after its changes are accepted.
