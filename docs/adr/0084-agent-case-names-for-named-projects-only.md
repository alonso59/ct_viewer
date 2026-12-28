# ADR-0084 Case names for agents, for named projects only
Status: Accepted (owner 2026-12-28) · Date: 2026-12-28
Amends: ADR-0048 §2 (what an agent is told), ADR-0070 §6 (case and item ids, under §1 and §2 below)

**Context.** ADR-0070 §6 keeps identifiable records away from external AI services, and ADR-0081 opened that rule for images only. The text tools of `rw-mcp` did not follow it. A NIfTI import takes the case id from the folder or file name, which is often a patient's name (NFR-17), and `cases`, the examples of `diagnose`, the log of a run and the output of a script run all returned it, for any project the agent asked about.

**Decision.**
1. **Off by default, enabled by project.** An agent is told case and item ids only for the projects named at start with `--ids PROJECT[,PROJECT]`. There is no "all projects" form. The option is separate from `--images`: permission to share images does not always cover names. The image tools need an item id, so for a project named only in `--images` a person gives it.
2. **When a project may be named.** Only when the client's model runs on this host, or when the ids of the project identify nobody, or when its data agreement allows sending them to the service the client uses. The owner decides per project; an agent never does.
3. **What an agent gets for any other project.**
   - `cases`: the number of cases and items, and no value, so a script or an error message has no id to repeat.
   - `diagnose` and run logs: counts and causes. Item ids, case ids and the names of imported files become `<case>`; a path, with its folder names, is cut to its alias.
   - The output of a script run: refused, because a script prints what it likes. It is shown only when every project the script chose is named.
4. **The server hides, not the client.** The request says `client: agent` and lists the named projects. A project that is not listed is hidden, also when the list is missing.
5. **People keep everything.** The console and `ctflow` are unchanged.
6. **Ids only.** ADR-0048 §5 stands: an agent gets no clinical data and no patient rows.

**Consequences.**
- \+ An agent can start, follow and diagnose work in any project without learning who is in it.
- − In a project that is not named an agent cannot loop over cases. It can work on one case when a person gives it the id.
- − Hiding names in free text finds the names the project or the run knows, in any spelling that gives the same id. A task that prints a name in another form still leaks it; tasks must keep names out of their messages.
- − Where case ids are plain numbers, the same numbers in a message are hidden too (`exit code 1` may read `exit code <case>`).
- − Names a person types (projects, runs, batch plans, library scripts and their text) are not hidden.
- − The rule covers what `rw-mcp` answers. An agent with a shell on the host can call the API or read files without it.
- − This `rw-mcp` needs an app that knows the rule. An older app refuses its lines, so it cannot leak by being old.

**Rejected.** Counts only, with no option (an agent could never work case by case, not even on public data). One option for ids and images (§1). Stand-in ids that the agent can use as targets (a second identity to keep stable and explain). Hiding in `rw-mcp` (it does not know a project's names).
