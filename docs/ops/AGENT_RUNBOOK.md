# Agent Runbook (for humans)

Scope: copy-paste prompts to build the roadmap with several Claude Code sessions in parallel.
Read when: you (the human) start a step. Agents: do not read this file unless told to.
Depends: product/ROADMAP.md.

## How it works

- **Integration branch:** `main`. Each lane works on its own branch in its own **git worktree**, so parallel sessions never share a working copy.
- **Integrator:** the VS Code session. At the end of every step it merges the lane branches into `main`, runs all checks, and stops for your approval (AGENTS.md workflow rule).
- **Gate you cannot skip:** the P7 test of the native release on the remote server.
- For long shell runs, switch the permission mode with `Shift+Tab` so the agent is not blocked on every edit.

## Schedule

| Step | VS Code extension (integrator) | Shell A | Shell B | Gate |
|---|---|---|---|---|
| 4 | Review | P7 on remote server (native release, Dataset820, perf), after P7b | — | NFRs met |
| 5 | P8 Electron | — | — | Release |

## Lanes

A lane edits **only** the paths it owns. Anything it needs elsewhere goes into its commit message as a note for the integrator.
Every lane may also tick its own lines in `product/ROADMAP.md`.

| Step | Lane | Branch | Runs in | Owns |
|---|---|---|---|---|
| 4 | P7 remote verification | `main` | Shell (remote server) | `scripts/**`, `docs/ops/DEPLOYMENT.md` (§Native) |
| 5 | P8 Electron | `lane/5-electron` | VS Code | `desktop/**` |

Shared files that only the integrator edits: `Makefile`, `backend/pyproject.toml` dependency list, `frontend/package.json`/lockfile (lanes may add dependencies in their own branch; the integrator resolves lockfile conflicts at merge), `AGENTS.md`, `docs/INDEX.md`.

## Worktree setup (run once per step, from the repo root)

```bash
cd <repo root>
git worktree add "../wt/A" -b lane/<step>-A main  # Shell A
git worktree add "../wt/B" -b lane/<step>-B main  # Shell B
cd "../wt/A" && claude                           # then paste the lane prompt
```

After merging, clean up with `git worktree remove "../wt/A"`.

## LANE RULES (paste this at the top of every lane prompt)

```text
LANE RULES
- Read AGENTS.md, then docs/INDEX.md, then ONLY the docs listed for this lane.
- You own ONLY the paths listed under "Owns". Do not edit anything else; if you need a
  change elsewhere, note it for the integrator in your commit message and continue.
- Implement against requirement IDs; cite IDs in commit messages.
- Run the lane's checks before every commit. Never commit red.
- Use sub-agents in parallel for independent modules within your lane.
- On the remote server, Node comes only from the rwnode conda environment (AGENTS R4).
- Commits are local only. Never git push.
- Dev servers: port 5173 is taken by VS Code on the dev Mac; use the port given in the lane prompt.
- When the lane's exit criteria pass: tick the tasks in docs/product/ROADMAP.md
  (only your lines), commit with a summary (and integrator notes) in the message, and STOP.
- If a requirement is ambiguous or contradicts another, stop and ask. Do not guess.
```

---

## Finished steps

Steps 0 to 3b, P7b, P7c and the P7c addendum are done; their prompts are frozen in `archive/v3/AGENT_RUNBOOK-done.md`.

## Step 4: Shell on the remote server (P7)

```text
[LANE RULES]
Lane: P7. You are on the remote no-sudo server. Branch: main.
Read: docs/ops/DEPLOYMENT.md, docs/ops/TESTING.md, docs/product/NFR.md.
Owns: scripts/**, docs/ops/DEPLOYMENT.md (§Native only).
1. Prepare and deploy a native release (scripts/rw-native.py prepare, then deploy).
2. Verify DEPLOYMENT.md §Native against what you ran and correct it.
3. Import Dataset820 via the API; run TST-05 and TST-09 against it (TST-10 runs where Docker exists).
Exit: all NFRs met or gaps listed with numbers. Commit and STOP.
```

## Step 5: VS Code, P8 Electron

```text
[LANE RULES]
Lane: P8. Branch: lane/5-electron.
Read: docs/adr/0001-web-first-electron-later.md, docs/ops/DEPLOYMENT.md §Electron,
docs/frontend/ARCHITECTURE.md (FE-07).
Owns: desktop/**.
Build a thin Electron shell loading PUBLIC_BASE_URL with a preload bridge for native
folder dialogs. Exit: ROADMAP P8 exit. Commit and STOP.
```
