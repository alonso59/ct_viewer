# Wave 4 report: research workbench UX, part a

Frozen record of Wave 4a of the platform programme (ROADMAP phase PX, PLATFORM.md §Wave 4 plan and §Wave 4 status). Branches `wave4/workbench-ux` (pull request 15) and `wave4/quick-wins` (stacked on it), from `main` after Wave 3. Written 2026-11-30. Nothing was deployed; production (`127.0.0.1:5180`) was not touched. All data used is synthetic. Wave 4b waits for owner decisions (§F).

## A. Summary

| Commit | Change | Step, finding |
|---|---|---|
| `396a679` | Wave 4 plan; a phase code without a translation is its own tooltip, never the i18n key | 1; B3 |
| `e0ecaae` | A task its plugin starts with its own command (`task` on the command) gets no generic "Run …" command | 1; B4 |
| `97c92a0` | `voi.extract` is its own task kind, `extraction`; its manifest hash pin changes on purpose | 1; B5 |
| `e180935` | Workspace runs report `dataset_exists` when listed (never stored); Home lists only conversion-kind runs whose folder exists | 1; B2 |
| `00a3692` | A path that failed to open leaves "Create project from this" disabled and secondary | 1; B7 |
| `0ec628f` | The design reference leaves the Help menu (palette only); the DICOM-tags toggle spans its row | 1; B9 |
| `fee8553` | The scatter legend row sits above the y-axis name | 1; B6 (visual; no test) |
| `a0eec26` | Thumbnails are keyed by image, mask, CT window and label colours; a project change to the window or colours schedules the pass | 1; S15 (IMP-12) |
| `f3e5d49` | Cancel answers at once: the run is `cancelling` until its worker returns, then `cancelled`; radiomics gains the status | 2; TSK-21 |
| `8aadfc1` | A refused resume carries `accept_changes`; run lists and the radiomics view offer it as a toast button; radiomics refuses a changed identity like tasks | 2; TSK-18, RAD-17 |
| `763813b` | `tools/verify_run.py`: journal chain, repeat or replication, seeded sampled recompute; writes nothing | 2; I4, TSK-22 |
| `5f16646` | Run lists count recycle and restore edits after a run ended | 2; I1 display, CUR-21 |
| `964da9d` | An open phase vocabulary offers the phases the index uses (`phases_in_use`) | 2; PHS-09 |
| `a9e0dfd` | Mock re-recorded; the recycle recorder waits for the hash pass a recycle starts | — |
| `ee1107e` | Slice bar: 6 px track filled in the plane colour, editable slice number | 3; VW-03 |
| `94bd2f0` | Folder browser: editable path bar; a pasted file opens its folder with the file selected | 3; UI_SHELL §Open mode |

New requirements: TSK-21, TSK-22. Changed: IMP-12, TSK-18, RAD-17, CUR-21, PHS-09, VW-03, API-46, API-62. API changes: `WorkspaceRun.dataset_exists`, task kind `extraction`, radiomics status `cancelling`, `RunResume` in the frontend surface, `TaskRunListItem.amendments`, `ProjectDetail.phases_in_use` (snapshot, types and mock regenerated).

## B. Decisions taken inside the approved direction

- **Workspace conversions keep recording, not refusing, a changed identity.** The DICOM converter verifies every committed unit again on resume; a refusal would block the converter screen after each deploy and adds no protection.
- **The verifier is a tool, not an endpoint.** It runs with the app's environment and prints JSON; nothing in the API or the UI changes.
- **Effective counts are shown as a note, not recomputed.** The run list says how many edits came after the run ended and that its counts are as recorded then; the counts themselves are not rewritten.
- **The header slice index stays.** The editable number sits beside the bar; e2e specs and users read the header.
- **mm on hover over the slice bar is not built.** The tile has no world position per slice without new viewer state; left for 4b with mask ticks.

## C. Verification

- Local full gate on `wave4/workbench-ux`: every target passed except one frontend test that expected the earlier recording's count. A direct probe of the recycle plan on the synthetic scan moves its image and mask (2 files); the test now expects 2 and passes. The full gate was not rerun after that one-line change; CI on pull request 15 runs it.
- Each item in §A has a test that fails on the previous code, except B6 (a chart layout change) and the CSS of B9 and the slice bar.
- `make e2e-one SPEC=g1-open` passed in Chromium after the path bar change.

## D. Acceptance (PLATFORM.md §Wave 4 plan, 4a)

| Criterion | Result |
|---|---|
| Each bug and carried item has a test that fails on the previous code | PASS, except the visual-only B6 |
| No persisted format change without a migration test | PASS (`dataset_exists` and `amendments` are read-time fields; nothing new is stored) |
| Deep links and saved layouts unchanged | PASS (UI-31 snapshot unchanged) |
| Full gate green in CI | PASS (§G) |

## E. Not done, carried forward

- The remaining audit quick wins depend on Wave 4b decisions: one curation form (W4-INS), system events in History (W4-CMT), glossary labels from the pack (pack vocabularies carry codes only; needs a label field).
- mm on hover and mask ticks on the slice bar.
- Wave 5 items unchanged.

Deploy notes for the owner: the `voi.extract` and (HPC branch) `segment.nnunet` manifests change, so a run of either interrupted before the deploy is refused on resume until the changes are accepted (now a button). After a recycle, the next recycle waits for the hash pass it starts.

## F. Owner decisions requested (programme tracker, Decide)

W4-IA activity bar, W4-INS Inspector, W4-SET Settings editor and per-project plugins, W4-DB Data browser, W4-OBS several observers, W4-CMT comments, W4-SAMPLE sample data.

## G. CI

Pull request 15: the first run failed one Firefox check, the two-reviewer spec waiting for the curation panel at the default 5 s (CI Firefox renders WebGL in software, as found in Wave 1); `82cf0e2` gives that step the 15 s the spec's later checks already allow. The second run passed verify, Chromium, Firefox and image; merged as `63b51a3`. The quick wins and this report follow in their own pull request. The HPC integration (pull request 13) is green on all four checks and stays a draft for owner review.

## H. Wave 4b (owner decisions 2026-11-30)

The owner chose the recommended option of all seven Wave 4b decisions (W4-IA merge, W4-INS accept, W4-SET full, W4-DB accept, W4-OBS full, W4-CMT full, W4-SAMPLE synthetic). Six slices, one pull request each, stacked and merged in order (18 to 23).

| Slice | Change | Decision, requirements |
|---|---|---|
| 1 (#18) | A synthetic sample CT with its mask opens from the home (generated into the app state, the only Open path outside the data roots); imports and scripts leave Comments for History; agents are marked | W4-SAMPLE, W4-CMT; SRC-21, CUR-22 |
| 2 (#19) | Inspector sections follow the active tab and the Inspector hides when none applies; one curation form, in the Inspector; the Image block becomes the Inspector's Info section | W4-INS; UI-13 |
| 3 (#20) | Seven activity-bar entries; grouped views are side-bar tabs; ids, commands and saved layouts unchanged | W4-IA; UI-02 |
| 4 (#21) | Data browser tab: subjects, studies, series; picked series become the Explorer selection | W4-DB; UI-32 |
| 5 (#22) | ADR-0071 and ADR-0072; plugin settings from the manifest, a details tab per plugin, a per-project switch for extensions (tasks refused, routes 404, contributions hidden); VOI declares its defaults | W4-SET; PLG-10 (C → M) |
| 6 (#23) | Comment threads with slice pins, resolve and reopen; blind review; assignments and per-reviewer progress; agreement with Cohen's or Fleiss' kappa | W4-OBS, W4-CMT; CUR-23..26 |

Decisions taken inside the approved direction: the sample is view-only (a project cannot be made from it); plugin settings live on each plugin's details tab (no single searchable settings editor); a plugin setting that names a task setting is the task form's starting value; blind review covers the events, state and threads APIs, not the rollup badges of lists; pins are axial; reads name the reviewer so blind review answers per reviewer.

Not done: mm on hover and per-label mask ticks on the slice bar; a searchable settings editor; drag and drop of local files; glossary labels from the pack vocabulary (packs carry codes only).

Verification: each slice ran the local full gate (backend 1656 to 1664 passed, frontend 699 to 708) and the affected browser specs; slice 3 ran the whole Chromium suite (72 passed). Failures found by those gates were fixed before the push: lint and types of the sample generator, an unused string, an event-store namespace test, an unused export, a literal query key and a racy mock recorder. CI is recorded on each pull request.
