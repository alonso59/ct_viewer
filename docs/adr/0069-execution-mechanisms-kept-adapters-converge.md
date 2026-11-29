# ADR-0069 Keep the working execution mechanisms; converge on contracts, not on one runtime

Status: Accepted (direction, owner 2026-11-29) · Date: 2026-11-29
Extends: ADR-0016 (one task contract), ADR-0034 (capability-based runtimes), ADR-0047 (DICOM outside the host pool). Reconciles assessment candidate C4.

**Context.** The task I/O protocol is already shared. Attempts are not: builtin pool jobs, DICOM owned process groups, unsupervised external tasks and supervised GPU attempts (SLURM as a subclass) each own their lifecycle. Verified defects are local: a crashed pool worker disables later jobs (RB5), builtin cancel releases exclusivity before the worker stops (S9), the unsupervised path leaks grandchildren and passes the runner's whole environment (S6). The `hpc-slurm-app` branch changes the same execution files and has never run in CI.

**Decision.**
1. Preserve every working mechanism. Fix verified defects where they live; no replacement only for a cleaner abstraction.
2. Local CPU, local GPU, server and SLURM converge progressively on shared contracts for inputs, parameters, resource requests, task state, attempts, cancellation, failure recovery, outputs, provenance and security enforcement. No single runtime is required.
3. Scientific task contracts stay independent of deployment details (AP-09).
4. No change to a shared execution contract invalidates the HPC branch without a written migration plan; HPC is rebased onto the result after the structural waves (owner decision D1 for the merge order).
5. Wave 0 applied one low-risk runner correction: tasks run only when a `plugin.json` contributes them (TASKS.md §External runtime). An environment allowlist for unsupervised tasks was tried and withdrawn: operators configure tasks through the runner's environment (the nnU-Net `env_hint` names `nnUNet_results`), so an allowlist needs a declared pass-through list first (Wave 5).

**Consequences.** H2 (rebuild a broken pool), builtin exclusivity until the worker returns and grandchild kill are Wave 1 recoverability items. A unified attempt record is reconsidered only with evidence from those fixes.

**Rejected alternatives.** One attempt contract for all paths now (touches the contested HPC files; no evidence it is needed). Replacing the pool with an external queue (new infrastructure without a requirement).
