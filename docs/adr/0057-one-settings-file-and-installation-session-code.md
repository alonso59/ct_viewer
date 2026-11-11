# ADR-0057 One settings file and a per-installation session code for the app job
Status: Accepted (owner decision 2026-11-11, during the Marvin acceptance) · Date: 2026-11-11
Supersedes in part: ADR-0055 §4 (lifetime of the credential) and §2 (where the job settings live). Amends: R2 (its exception). Does not change: ADR-0004 for standalone and server deployments, `rw-native.py deploy` and its `config/runtime.env`, Docker's `.env`.

**Context.** ADR-0055 split the app job's configuration into `config/runtime.env` (application) and `config/app-job.env` (scheduler) in the state folder, with no template, and generated a new session code for every job. On the first real cluster (HPC_ACCEPTANCE.md, Marvin) the owner had to write both files by hand from tables, and signed in with the code of the previous job: each restart changed the code. A new user on any SLURM site should configure the whole app once, in one place, before the first start.

**Decision.**
1. **One settings file.** `rw.env` at the repository root, git-ignored, mode 0600, is the only configuration `rw-native.py run` and `start` read: application environment, scheduler job and session code, in commented layers (storage, application, scheduler job, sign-in, optional GPU runner). The tracked template is `rw.env.example`; it names no site. `start` passes the file's path to the job.
2. **`rw-native.py init`** writes `rw.env` from the template on a login node, using only light queries: it fills `WORKSPACE_ROOT`, the newest prepared release, the account when the scheduler reports exactly one, and a new session code; it lists the user's workspaces and the partitions with their limits as comments. It never allows a data folder by itself: which folders the app may open stays the user's explicit choice. It refuses to overwrite an existing file.
3. **Refusals.** `run` and `start` refuse while a `<...>` placeholder is left, when a job value is malformed (ADR-0055 §2 checks unchanged), or when the file holds a session code and is readable by anyone but the owner.
4. **Per-installation session code.** `init` generates the code once (cryptographically random, at least 32 characters); every app job uses it until `init --new-code` replaces it. It is kept only in `rw.env` and, while a job runs, in the job's 0600 credential file; it never reaches the application's environment, the scheduler, the job log, a URL, a command line or `app-job.json`. Everything else in ADR-0055 §4 holds: sign-in page, session cookie, bearer token for scripts, constant-time comparison, throttling. A settings file without a code keeps the per-job code of ADR-0055.
5. **R2** reads: no accounts and no passwords; one exception, the app running as a scheduler job requires the installation's session code.

**Consequences.**
- + Install becomes: prepare, `init`, fill the placeholders, `start`. The same steps fit any SLURM site; site values live only in the user's `rw.env`.
- + The code survives restarts, so a reconnect after a time limit needs no new code.
- − The code is long-lived: anyone who reads `rw.env` can sign in to every later job until `init --new-code`. Mitigated by mode 0600 in a private HOME, the start-time permission check, and rotation after any suspected exposure. An old code no longer fails after `stop` by itself (HPC_ACCEPTANCE.md M11).
- − The settings belong to a checkout, not to the state folder: two checkouts have two settings files.

**Alternatives rejected.** A static secret in Docker's `.env`: Compose loads that whole file into the test container, whose paths differ. Keeping two files with two templates: still two places to configure. A per-job code only: the owner found it error-prone on reconnect.
