# Phase

Scope: native phase selection — one-click correction, storage, precedence, exports.
Read when: touching phase anywhere (Inspector Curation section, scan list, Explorer, labeling reference columns, exports).
Depends: ANALYZERS.md (phase guesses, resolution), INPUT_METADATA.md (`phase.json`, §Phase resolution), PROJECT_FORMAT.md (`phase_vocabulary`, PRJ-16), ADR-0022 (event store), ADR-0026, ADR-0031, ADR-0055, ADR-0056, ADR-0082.

Phase selection is a native app capability (ADR-0026) — always available, not gated by any plugin. The `analyzers` plugin still guesses (ANALYZERS.md); the `curation` form shows the control, but a phase is not a curation event (ADR-0082).

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| PHS-01 | One phase drop-down per scan in the Inspector's **Curation** section, titled "Phase · scan NN", above the decision controls: one review task among the others, not part of navigation (ADR-0082). A mark before the title says whether the task is done: the phase is known (not `UNK`) and is not a guess still to accept. The section stays in place while a scan loads, so the decision buttons do not move. It lists the `phase_vocabulary` values as code and name (ADR-0055). Choosing a value writes an event immediately and replaces the effective phase for that scan; its toast offers Undo, which writes the previous phase again as a new event; no confirmation step, no separate "unsure" flag. Explorer case and scan/item rows display the effective phase as read-only badges: blue for known phases, yellow for `UNK`; hover, focus and selection never expose phase editing controls (ADR-0031). | M |
| PHS-02 | Storage: the `phase` namespace on the core event store (ADR-0022), `events/phase.jsonl`. Event: `{event_id, at, reviewer, session_id, case_id, scan_idx, value, source: "manual" \| "analyzer_accept" \| "guess_accept" \| "v2_import" \| "converter_import", accepted_run_id}`. State = latest event per `(case_id, scan_idx)`. | M |
| PHS-03 | Effective phase precedence: latest `phase` event (if any) → `Item.phase.canonical` (INPUT_METADATA §Phase resolution, unchanged). The event never touches `metadata.jsonl`, `phase.json` or the index (R1) — it is a layer joined at read time (ADR-0020 §3), same pattern curation/labeling state already use. | M |
| PHS-04 | Accepting the active `analyzer.phase` run's guess is the same one-click action, `source: "analyzer_accept"`, `accepted_run_id` set (replaces the prior curation-event flow, ANZ-07). When the effective phase comes from the imported `phase_guess` field, "Accept guess" writes `source: "guess_accept"` (no run id); the server accepts it only when the value is that scan's `phase_guess` (ADR-0056). A guess of a run that is no longer the active one (another was chosen, the index not yet rebuilt) is accepted as a `manual` selection. | M |
| PHS-05 | Live sync: a `phase.appended` event pushes to other open browsers via SSE (as ADR-0022); "Updated by {reviewer}". | M |
| PHS-06 | Export: `exports/phase_selections.json`, shaped like `phase.json` (INPUT_METADATA §`phase.json`), so a correction can be fed back in as a future import override. | M |
| PHS-07 | History panel per scan, newest first (same pattern as CUR-14). | S |
| PHS-08 | Import compatibility: the standalone converter's `curation.csv` `curated_phase` (previously CUR-15) and v2's `phase_issue` map to a native `phase` event (`source: "converter_import"` / `"v2_import"`) instead of a curation event. One import per `case_id\|scan_idx` (v2: the latest row per scan). An import never overrides a scan that already has a selection: that row is reported under `skipped` with the reason "phase already set", and `phase_events` counts the events written. | S |
| PHS-09 | Every phase picker, filter and "Set phase" palette command offers the project's whole `phase_vocabulary`, in its order (explorer, cohort, radiomics selection, dashboards, analysis unit, phase control); no list of ccRCC codes is intersected with it. A code without a translated name shows as its code. An open vocabulary (no pack) offers the phases its index uses (`phases_in_use` of the project detail, API-02), and a fixed list of suggestions before anything is indexed. | M |
| PHS-10 | *Retired by ADR-0082* (the scan a case opens on no longer depends on its phase, VIEWER.md VW-15; `phase_priority` only orders the analysis unit, ANA-03); the ID is not reused. | — |

## Where the effective phase surfaces

- Inspector (Curation, Info), Explorer, scan list: PHS-03's effective value, always.
- `dataset_table` / `dataset.jsonl` (ADR-0020 §4, ADR-0025): `phase` = effective value; a `phase_source` note is `manual` or the INPUT_METADATA resolution winner (e.g. `analyzer:{run_id}`).
- Labeling reference columns (LABELING.md LBL-02, `VAR-13 comparable`): the native phase (and, separately, the analyzer's guess) can be added read-only into any label table.
- Radiomics run outputs (FB5, AUD-A5-04): dashboards, analyses and feature exports join the effective phase at read time; the run's recorded value stays as `phase_at_run` ("phase at run time").

## Implementation (ADR-0026 amendment)

- Backend `app/phase/` (API-63..65): events via the core event store; the effective phase is joined where the index is loaded (`phase.source = "manual"`, the replaced value in `phase.resolved`), never written to `index/`.
- Frontend `features/phase/` (core, not a plugin): `PhaseTask`, the section the curation form shows for the scan on screen; "Accept guess" when the effective value comes from the active `analyzer.phase` run (`analyzer:{run_id}`) or imported `phase_guess`; "was …" shows the replaced value; a history dialog per scan (PHS-07); "updated by" toasts for other browsers (PHS-05); the command "Export phase selections" (Project menu, PHS-06). Explorer rows use static `PhaseChip` badges (PHS-01); a view-only link has no Curation section and shows the phase in Info.
