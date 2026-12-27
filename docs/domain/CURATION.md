# Curation

Scope: reviewer identity, curation events, statuses, rollups, correction queue, exports, scan recycling.
Read when: building curation UI/API, audit, or multi-user sync.
Depends: DATA_MODEL.md, PROJECT_FORMAT.md, ADR-0004, ADR-0022, ADR-0026 (phase moved to PHASE.md, not a curation target).

Curation & QC is a first-party plugin (ADR-0022, PLUGINS.md). It appends through the core event store's namespace `curation` (`app/eventstore/`, file `curation/events.jsonl`); its reviewer rule is the shared `require_reviewer`. View-only links (PRJ-17) see it read-only.

Live sync: a `curation.appended` event updates the cached state row of its `(item, target, seg_id)` at once, then the state is refetched; a first load still in flight is restarted so the event is not lost (AUD-A0-02). A reconnect after an error, or a server `reset` (API-40), refetches the project (AUD-A5-11) (CUR-11/12).

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| CUR-01 | On first write in a browser, ask for a reviewer name or initials. Store it in `localStorage` and show it in the status bar, where it can be changed. | M |
| CUR-02 | Every decision is an append-only event in `curation/events.jsonl` (the core event store's `curation` namespace, ADR-0022). There is no update or delete; a correction is a new event. | M |
| CUR-03 | Decisions target an item (and optionally a label), a whole scan, or a whole case. A whole-scan decision is shared by the full volume and all VOIs of that scan. | M |
| CUR-04 | QC status set: see §Status. One-click buttons for the common ones, plus a keyboard shortcut per status (UI-12). | M |
| CUR-05 | Free-text comment and priority (`low`, `medium`, `high`) on any decision. | M |
| CUR-06 | *Retired by ADR-0026* (phase proposals moved to native phase selection, PHASE.md); the ID is not reused. | — |
| CUR-07 | Side/laterality flag: `wrong_side_suspected` with optional `proposed_side`. | M |
| CUR-08 | Derived state keeps the latest event for each item target and segmentation set, each whole-scan target by case and scan index, and each whole-case target. Case rollup = worst status by the severity order below over the case target, its active items and the scans they belong to (decisions on recycled items stay in the history but no longer count); a case is **reviewed** only when every active item has a decision (a latest status other than `not_reviewed`), on the item itself or on its scan. With decisions but an undecided active item it is **partial**: its rollup shows `partially_reviewed` unless the worst status is in the queue set. Badges, progress (API-02 `curation_progress`, overview %, Recent card) and "next unreviewed" count reviewed cases only. The form's Decision task carries a done mark under the same rule for the item on screen: decided itself or through its scan; a whole-case decision alone leaves it open. | M |
| CUR-09 | Correction queue = item and scan decisions whose latest status is in the queue set, or with `add_to_queue=true`; scan decisions open the full scan when available, otherwise a VOI; exportable as CSV for 3D Slicer work: all of it (Export all), or the rows a status filter shows (Export shown). The queue table says when no row matches the filter (with Show all statuses) apart from an empty queue, and sorts by any column (`aria-sort` on the header). | M |
| CUR-10 | Exports: `curation_state.csv` and `events.jsonl` copy into `exports/`. | M |
| CUR-11 | Live sync: new events are pushed to other open browsers via SSE (API-40). The UI shows "Updated by {reviewer}". | M |
| CUR-12 | Conflict policy: last-writer-wins on derived state; history shows every event. Before overwriting, the client checks the live events: if another session decided the same target after the item was opened, the decision is held and the form says so ("Dr. AP set Rejected 12 seconds ago") with **Keep mine** (write it) and **Use theirs** (drop it and the draft); a warning toast offers Keep mine to a reviewer working by keyboard. The server keeps last-writer-wins. | M |
| CUR-13 | Import v2 `curation_review.csv` as events (`source: "v2_import"`). | S |
| CUR-14 | History panel per item and per case, newest first. The Curation panel shows comments from all reviewers for the current case and its items, including earlier decisions and agent reviews, with the reviewer, target and status. | M |
| CUR-15 | Import the standalone converter's `curation.csv` once as events (`source: "converter_import"`): `curated_keep`, `curated_quality`, `notes` map to status and comment (DCM-08); target `seg`: keep false → `rejected`, quality poor/bad/low → major, fair/medium → minor correction, keep true or quality good → `accepted`. `curated_phase` maps to a native phase event instead (PHS-08), not a curation decision. One import per `case_id\|scan_idx`. | S |
| CUR-18 | Each new decision on an item is bound to what was judged (ADR-0068 §4, §5): the server writes `context.mask_fp` of the decided set (not the item's default mask), `context.bind` (`seg_artifact_id`: the import or run that produced the decided set's content; `mask_sha256`: full digest of its mask file, computed when the hash index has none, null for a folder set; `image_sha256`: from the hash index only, null until hashed) and `context.actor` (`human` only for a browser request that sends no `X-Client`; `agent` for `X-Client: agent`; otherwise `system`). Client values for `image_fp`, `mask_fp`, `phase`, `import_id`, `bind` and `actor` are dropped. The actor kind is advisory, like the reviewer name (R2): it keeps automated decisions out of human-review counts and does not authenticate. Events without `bind` are read as `legacy-unverified`. | M |
| CUR-19 | Binding read rule (ADR-0068 §4), annotate-only: each latest mask decision on an item (status other than `not_reviewed`) reads as `legacy-unverified` when it has no `bind`; `earlier-content` when the decided set is gone, its producing import or run differs from `bind.seg_artifact_id`, or its mask's quick fingerprint differs from `context.mask_fp` (a scan that had no mask then and has none now matches); else `current`. API-86 reports the counts per project, with counts per recorded actor (`unrecorded` before CUR-18). The rule changes no state, count or file; acting on `earlier-content` decisions waits for the owner's decision on binding earlier content (PLATFORM.md D9). Full-digest verification belongs to the verifier, not to this rule. | M |
| CUR-20 | Owner decision D9 (annotate only): in the curation panel, a current decision the binding report (CUR-19) reads as `earlier-content` carries an "Earlier content" badge with its reason; it still counts as reviewed, and no state changes. | M |
| CUR-21 | A recycle or restore (CUR-16/17) that rewrites a task or radiomics run file appends, in the same transaction, one entry per file to that run's `amendments.jsonl`: kind, recycle id, file, SHA-256 before and after, hash-chained (`prev`, `hash`); a rolled-back transaction leaves the journal as it was. Tables are still rewritten physically, so readers are unchanged; effective counts in the run views are Wave 4 work. A run list row counts its journal's entries (`amendments`) and says its counts are as recorded when the run ended | M |
| CUR-22 | Who made a decision is shown from what the server recorded (CUR-18 `context.actor`, the import `source`): the Comments list in the curation form shows what people and agents wrote, agents with an Agent badge; imports and scripts (`converter_import`, `v2_import`, actor `system`) appear only in History, as one collapsed line each that opens on demand | M |
| CUR-23 | Comments are their own append-only records (`curation/comments.jsonl`, ADR-0072), never a decision's text: a comment on a case (and optionally an item, target and set) with an optional anchor `{plane, slice, mm}` in patient coordinates, replies that name their thread's first comment, and resolve / reopen records; a thread is open until its latest is a resolve. Comments need `X-Reviewer` and record the actor kind (CUR-18) | M |
| CUR-24 | Blind review (`blind_review` in project settings): until a reviewer decided a target, the events and state APIs leave out other reviewers' decisions on it for that reviewer (`X-Reviewer`); others' comments on a case show once the reviewer decided anything in it. Case rollups in lists stay shared, and the reviewer name is advisory (R2), so blindness is a working agreement | M |
| CUR-25 | Assignments (`curation/assignments.jsonl`): assign or unassign cases to a reviewer; the current assignments and, per reviewer, how many assigned cases they decided | S |
| CUR-26 | Agreement (read-only): on the targets every compared reviewer decided, with each reviewer's latest status, the observed agreement and Cohen's kappa for two reviewers or Fleiss' kappa for more, overall and per target, with the counts; undefined values are null | S |

## Scan recycle bin (native action)

| ID | Requirement | Pri |
|---|---|---|
| CUR-16 | The case header offers “Move scan to recycle bin”, hidden on view-only links. When a VOI is open, the trash button defaults to the selected VOI and allows switching to the whole scan. Preview the selected VOI or whole scan, file/metadata counts and shared active projects; require confirmation, a current preview token and reviewer stamp. Move images, VOIs, all registered segmentations/outputs and sidecars to `DatasetID/recycle_bin/{recycle_id}/files/`. Clean that scan’s rows from dataset `metadata.jsonl`, VOI catalog and annotations, task manifests/ledgers and radiomics JSONL/Parquet tables. Individual VOI recycling keeps the parent scan, scan-level metadata and sibling VOIs. Whole-scan recycling keeps other scans. Store full indexed items, removed metadata/layer events, original file locations and original metadata/table backups in `manifest.json` plus `metadata/` there. Append only a deletion reference and item IDs to each affected project’s `logs/recycle.jsonl`; never add deletion records to `metadata.jsonl`. Update all active projects sharing the scan and their clients. Snapshot imports and event histories remain historical; the journal prevents index rebuilds from restoring deleted items from imports made before the recycle, while a later import of the same item id (e.g. a VOI extracted again) is indexed, and discovery skips `recycle_bin/`. Refuse active jobs of the projects sharing the scan or of the workspace (jobs of other projects do not block), unsafe paths, read-only destinations, archived projects using the scan, or files shared with unrelated scans. Roll back failed writes/moves and recover interrupted transactions at startup; verify copies before unlinking across filesystems. The action is an explicit exception to R1 and finished-output immutability (ADR-0029, ADR-0062). Restore and permanent delete: CUR-17. | M |
| CUR-17 | Project panel “Recycle bin” (project menu; not on view-only links) lists the project's recycled scans and individual VOIs: case, scan or VOI, date, reviewer, file count, shared projects. **Restore** previews the files and projects, needs confirmation, the current preview token and a reviewer stamp, moves the files back, merges the removed metadata and table rows into the current files, re-adds the items to every affected project's index and drops the journal entry. Refused when an original path exists, an item is already indexed, an affected project is archived or missing, or a job of an affected project or of the workspace is running. **Delete permanently** needs confirmation by typing the case ID and removes the whole `recycle_bin/{recycle_id}/` folder; the journal keeps only `recycle_id`, `item_ids` and `purged` so rebuilds keep excluding the items. Same transaction, rollback and startup recovery as CUR-16 (ADR-0058). | M |

## Status

| Status | Severity (rollup order, high→low) | In queue |
|---|---|---|
| `rejected` | 8 | ✓ |
| `needs_major_correction` | 7 | ✓ |
| `wrong_side_suspected` | 6 | ✓ |
| `needs_minor_correction` | 5 | ✓ |
| `missing` | 4 | ✓ |
| `cannot_assess` | 3 | |
| `accepted` | 1 | |
| `partially_reviewed` (case rollup only, CUR-08) | — | |
| `not_reviewed` | 0 | |

## Targets

`seg` (whole mask) · `label:{value}` (e.g. `label:2`, tumor) · `voi_mask` · `side` · `case`. (Phase is a native selection, PHASE.md, not a curation target.)
Targets follow the project label map (PRJ-07), so no label names are hard-coded.
Mask targets (`seg`, `label:*`, `voi_mask`) also carry `seg_id` (ADR-0015); a missing `seg_id` means `imported`. The derived state key is `(item_id, target, seg_id)`. API-50 fills `seg_id` with `default_seg` when a mask decision omits it, refuses it on other targets, and the viewer sends the set on screen (VW-19); the correction-queue CSV points at that set's mask file.

## Event schema (v1)

```jsonc
{
  "event_id": "01J…", "schema_version": 1,
  "at": "2026-09-23T10:00:00Z",
  "reviewer": "Dr. AP",
  "session_id": "…",                     // random per browser tab, for audit
  "item_id": "case_00001.01.complete.-", // or null when target = case
  "case_id": "case_00001",
  "target": "label:2",
  "seg_id": "imported",                  // mask targets only (ADR-0015); null otherwise
  "status": "needs_minor_correction",
  "priority": "medium",
  "comment": "Tumor boundary leaks into renal sinus on slices 110–118",
  "proposed_side": null,
  "add_to_queue": false,
  "context": {                            // server stamps (CUR-18) and the client's viewer snapshot
    "image_fp": "…", "mask_fp": "…", "phase": "NP", "import_id": "01J…",
    "actor": "human",
    "bind": { "seg_artifact_id": "01J…", "mask_sha256": "…", "image_sha256": null },
    "viewer": { "axis": "axial", "slice": 114, "ww": 400, "wl": 50 }
  },
  "source": "ui"                          // ui | v2_import | converter_import | analyzer | api
}
```

## Correction queue CSV columns

`case_id, item_id, scope, side, phase, target, seg_id, status, priority, comment, reviewer, at, image_path_abs, mask_path_abs`.
Absolute paths are resolved at export time so the 3D Slicer user can open the files directly; for a mask target `seg_id` names the set and `mask_path_abs` is that set's mask (ADR-0015). `curation_state.csv` carries `seg_id` too.

## Deferred

- Review sessions (start/stop timer, per-session progress): v3.1.

## Implementation notes

- v2 import target mapping: `SEG→seg`, `VOI_mask→voi_mask`, `side_laterality_issue→side`, `{name}_mask→label:{value}` via the label map; rows without `scan_idx` → `target=case`. `phase_issue` maps to a native phase event instead (PHS-08).
- The correction queue holds item-level entries only.
- The UI keeps an unsaved comment, queue flag and side with the item it was typed for (target and priority are working preferences); moving to another case never sends them with that case's decision. Every decision toast offers Undo, which appends the previous decision for the same item, target and set again (status, priority, comment, queue flag, side; `not_reviewed` when there was none), so the history shows both events.
- API-50 GET is a page; API-51 filters by `case_id`/`item_id`; API-53/54 return 201; API-54 needs `X-Reviewer`. Imports over 500 events publish one `project.updated {fields: ["curation"]}` instead of per-event SSE.
- The correction-queue CSV is produced by the server (API-52 `format=csv`), not built in the client. Writes also send `X-Session-Id` (API-50).
