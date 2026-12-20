# ADR-0068 Artifact revisions, review validity and scientific provenance, added beside existing identifiers

Status: Accepted (direction, owner 2026-11-29); record formats implemented in Wave 1 (CUR-18, CUR-19, TSK-18) and accepted by the owner 2026-11-29 · Date: 2026-11-29
Extends: ADR-0015 (segmentation sets), ADR-0022 (event store), ADR-0029/0058 (recycling). Reconciles assessment candidates C2 and C6.

**Context.** Review decisions attach to an item, a target and a `seg_id`, not to judged content: a set re-imported under a removed `seg_id` keeps the id while its content changes, the audit stamp names the item's imported mask rather than the decided set, and client context can replace server stamps. Run identity hashes `task.json` bytes only; finished records can be rewritten by recycling. Reproduced as strict xfails in `backend/tests/test_integrity_characterization.py` (RB6, S8, S19).

**Decision.**
1. Keep every existing identifier, URL and the navigation hierarchy. Add, never replace: typed artifact and lineage records beside current data (C2 Alternative A, revised). No new canonical identifier spine and no bulk migration.
2. Distinguish logical artifact identity, revision (content) identity, storage location, type, scientific metadata and derivation. A logical id is never proof of content.
3. Lineage is many-to-many; nothing assumes one subject has one lesion, modality, acquisition, segmentation or time point.
4. New review decisions bind to the revision evaluated (server-written stamps, not client-overridable). Historical decisions stay auditable and are classified `legacy-unverified` when their binding cannot be proven; they never silently validate changed content (AP-07). No checksum, model version or binding is ever fabricated for history.
5. Actor kind (human, agent, system) is recorded by the server; automated decisions never count as human review (AP-08). R2 (no accounts) is unchanged.
6. New scientific records name the exact input revisions, code, parameters and environment they were derived from (staged, additive provenance record; C6 B1).
7. Resume across a code or environment change is refused by default. An explicit, recorded exception policy may allow it per run (owner decision; replaces the assessment's "record and continue" default, its D11).
8. Write-once runs and sealed formats remain out of scope until their own ADR.

**Consequences.** Wave 1 implements this (`../archive/platform/WAVE-PLANS.md` §Wave 1 plan). New persisted keys live in free-form `context` or new sidecars so the previous release round-trips them; each data-writing step ships only after the previous release opens its files.

**Rejected alternatives.** New id spine (expensive, irreversible). Graph-first store (no demonstrated need; adds a second source of truth). Rewriting existing events (append-only history is the audit).
