# UI Shell (QuPath layout × Islands shell × GitHub Dark)

Scope: workbench layout, QuPath-style panes, toolbar, panels, status bar, commands, keybindings, theme, icons.
Read when: building shell, navigation, theming, icons, or keyboard UX.
Depends: frontend/ARCHITECTURE.md, ADR-0008, ADR-0010, ADR-0023, ADR-0028, ADR-0078. Viewer internals: VIEWER.md.

## Concept

| Borrowed from | What |
|---|---|
| **QuPath** | Project-centric left pane with tabs (Project · Image · Curation · Labels · History), an image list with thumbnails, a tool toolbar above the viewer, and a Measurements table for the selected object |
| **VS Code** | The ergonomics only: activity bar, editor tabs + splits, bottom panel, status bar, command palette, quick open, keybindings |
| **Islands** (ADR-0078) | The app's own look: rounded panes on a canvas, pill tabs, a floating status bar, Inter and JetBrains Mono |
| **GitHub Dark** | Colors, borders, density, and badge/label style (Primer) |
| **3D Slicer** | The central 2×2 CT viewer (axial / sagittal / coronal / 3D), the addition beyond QuPath |

## Layout

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│ ◧ Dataset820 ▾   File Edit View Go Tasks Help            [⌕ Go to case… ⌘P]    │ title bar
├────────────────────────────────────────────────────────────────────────────────┤
│ ✥ ◐ ⌖ 🔍 │ ▦ 2×2 ▾ │ ◉ Overlay  ◌ Outline │ W/L [Soft tissue ▾] │ ↺ │ 📷          │ tool bar (QuPath style)
├──┬──────────────────────┬──────────────────────────────────────────────────────┤
│AB│ PROJECT  ▾           │ [case_00042 · NP · full ×] [Run NP tumor ×]          │ editor tabs
│  │ ⌕ filter cases       │ ┌─────────────────────────┬─────────────────────────┐│
│▣ │ ┌──┐ case_00041  ✓   │ │ Axial            114/600│ Sagittal         256/512││
│🛈 │ │▓▓│ A · NP CMP      │ │                         │                         ││
│☑ │ └──┘                 │ ├─────────────────────────┼─────────────────────────┤│
│🏷 │ ┌──┐ case_00042  ⚠ 2 │ │ Coronal          240/512│ 3D                      ││
│⟲ │ │▓▓│ A · NP CMP NC   │ │                         │                         ││
│⚗ │ └──┘   ▾ NP 01 full ●│ └─────────────────────────┴─────────────────────────┘│
│📈│         NP 01 VOI L  ├──────────────────────────────────────────────────────┤
│  │                      │ MEASUREMENTS │ PROBLEMS 2 │ HISTORY │ OUTPUT │ JOBS   │ panel
│⚙ │ ─ Image ─────────────│ feature              value   z     (run: NP tumor)  │
│  │ 512×512×600 · int16  │ firstorder_Mean      38.2   0.4                      │
│  │ 0.78×0.78×1.0 mm     │ shape_MeshVolume   42 113   3.9 ⚠                    │
├──┴──────────────────────┴──────────────────────────────────────────────────────┤
│ ⎇ Dataset820 · ● live · ⟳ radiomics 42/320        ijk 212,188,114 · HU 38 · W400 L50 · Dr. AP │
└────────────────────────────────────────────────────────────────────────────────┘
```

AB = activity bar. The left pane shows the active view; the image properties (geometry, spacing, dtype, phase, paths) are the Inspector's **Info** section on a case tab.
The side bar, each editor group, the panel, the inspector and the status bar are **islands** (ADR-0078): rounded panes on the canvas, a `--gap-region` gutter between them that is also the resize sash; the title, tool and activity bars sit on the canvas. The diagram shows the regions, not the gutters.
An optional right **Inspector** toggles with `Ctrl/Cmd+Alt+B`; its sections follow the active tab (UI-13): a case tab has the curation form, the labels of the case / scan (LBL-03), Layers, W/L and Info; a tab with no section for it (Settings, Welcome) hides the Inspector. It starts visible, with independently collapsible sections and persisted per-project choices.

## Left pane views (activity bar)

Seven activity-bar entries (UX audit 4.2): **Explorer**, **Review** (Curation, History), **Data** (Cohort, Labeling, Labels, Variables), **Tasks**, **Results** (Radiomics, Dashboards), **Plugin Library** and **Settings**. A group is one icon; its views are tabs at the top of the side bar, and each view keeps its id, its `view.show.*` command and its place in saved layouts.

| View | Icon | QuPath analog | Content |
|---|---|---|---|
| Project | `cases` | Project tab | Case list with **axial thumbnails** (IMP-12), status and warning badges; expands to phase → scan → items |
| Curation | `review` | Annotations | Review progress, a button that brings the Inspector's decision form into view, the correction queue (the form itself is only in the Inspector) |
| Labels | `labels` | Classes list | Project label map: swatch, visibility, opacity, hotkey; a name or colour saves on blur / Enter / picker close, 412 → reload + reapply (PRJ-15) |
| History | `history` | Workflow | Curation event log for the case (CUR-14) |
| Radiomics | `radiomics` | — | Profiles, runs, "New run" |
| Tasks | `tasks` | Run analysis / scripts | Every task (TSK-01) with availability; runs with status, and every waiting state (queued, waiting for the runner, waiting for GPUs or memory) with a reason line; a missing runner is said in user words with the start command under Details for administrators; outputs; annotation runs with Activate (ANZ-04) |
| Dashboards | `results` | — | Completed runs → dashboard tab (views + Analysis panel, DB-08) |
| Variables | codicon `symbol-variable` | — | Variable catalog (VAR-*): type/level/missing %, Review badges, visibility, tags, derived variables, external table import |
| Labeling | codicon `table` | — | Label tables of the project with fill progress (LBL-08); opens the table tab |
| Plugin Library | `plugins` | Extensions | Every installed plugin with status and **Open** (UI-22, PLG-05) |
| Settings *(bottom)* | `settings` | Preferences | Theme, interface size (UI-27), reviewer name, project list rows, keybindings |

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| UI-01 | Shell regions as drawn: title bar, tool bar, activity bar, left pane, editor area, panel, status bar, inspector (visible by default). The editor area is the page's `main` landmark (the home's start columns and the Open-mode page are theirs); a **Skip to editor** link is the first Tab stop, and `F6` / `Shift+F6` move focus to the next / previous region (title bar, left pane, editor area, panel, inspector; hidden ones are skipped). | M |
| UI-02 | Features register views, editor types, tools, inspector sections, panel tabs, commands and status items in a registry, and the shell renders them. A view may join an activity-bar group (`group`), which is one icon with its views as side-bar tabs. Registration is idempotent: every contribution is keyed by its id, so registering an id again replaces the entry (a hot-reloaded module swaps its component, AUD-A8-01). | M |
| UI-03 | Editor tabs: case, radiomics settings, run dashboard, correction queue, welcome, labeling table, project settings. Tabs support preview mode (italic until pinned), drag, split and close-others. | M |
| UI-04 | Workspace home (`/`) looks like the QuPath/VS Code welcome. Its entries are grouped by UI-17's levels: **View files** (Open file or folder…, Convert DICOM… (UI-25)) and **Projects** (New project… with name + optional default modality (PRJ-14), Reopen from a dataset folder…, Import project bundle…); then Open Recent (with thumbnail and progress) followed by the converted workspace datasets (name, series, Open · Create project; AUD-A2-14), and a share-link copy button. An empty workspace has exactly one primary action (New project…), and its empty Recent offers New project… and Open file or folder… as buttons; an empty project's Explorer offers Import data. | M |
| UI-05 | Command palette `Ctrl/Cmd+Shift+P` on every route (workspace home, Open mode, project) shows the commands of that route, word and prefix matches first; quick open `Ctrl/Cmd+P` jumps to a case or item (on the home and in Open mode: to a project). The title-bar search box opens quick open. Neither opens over a modal, and Escape closes the topmost overlay. A command that is disabled but says why (`disabledReason`) stays listed, dimmed, with its reason; one without a reason is hidden. | M |
| UI-06 | Tool bar (QuPath style) holds viewer tools and toggles, shown only while the active editor is a viewer (a case tab, Open mode); other editors leave it empty (AUD-A3-20), and an empty tool bar takes no height. Every `role="toolbar"` (this tool bar, the Open-mode actions, the item switcher, the dashboard filters, a label table's bar) is one Tab stop: ← → Home End move between its controls, a field keeps its own arrow keys, and Tab or Shift+Tab leaves it. The active tool is marked with `--bg-pressed` (≥ 3:1 against the bars, no blue; AUD-A3-02); each button has a tooltip with its shortcut. | M |
| UI-07 | Status bar shows project, live/offline SSE state, job progress, cursor ijk/RAS/value (HU on CT, VW-08), W/L, reviewer (click to change). One running job shows its progress; more background work shows counts (running · queued · waiting for a runner) and opens the Jobs panel; connection changes are announced once. After 10 s without the event stream it reads "offline: updates paused" (a button that refreshes now); meanwhile a project's jobs and task runs poll every 3 s and their progress bars are marked as possibly behind. | M |
| UI-08 | Project list: compact rows (`--h-row-compact`, 22 px at Compact size) or rows with thumbnail (`--h-row-thumb`, 56 px at Compact; default), virtualized, navigable with the keyboard; the badge follows the curation rollup (CUR-08). An item is named `case · phase · scope · side` (scan number when the phase is not loaded), and its row shows the modality badge of VW-05 (assumed ones marked); the raw `item_id` is only in the tooltip and in copy actions (AUD-A1-13). The same holds everywhere: task tabs and preflight suggestions show task titles, curation, history and the queue show target, label and set names, plugin cards keep what they register and server reasons behind Details, and opening a file or folder names it without DICOM counters (raw ids and paths in tooltips). An expanded case lists its scans under exam and series rows (ADR-0057): exams by day offset, series by series number, parts with their label (`t2`, `b800`); a level with one child is left out, a case without exam facts keeps scan order, and a filter hides a group with no matching item. A scan with VOIs has a collapsible Scan row holding the full scan and its VOIs. Group rows are open by default and show no UID or date (the UID is the tooltip). The tree is one Tab stop: the cursor row is its `aria-activedescendant`; ↑ ↓ move, → / ← expand and collapse a case or group, Enter or Space folds a group, Enter opens and Space previews a scan; the twisty is for the mouse. | M |
| UI-09 | The QC warnings panel (`problems` in code) lists the warnings of IMP-08 grouped by case; clicking one opens the item. | M |
| UI-10 | Notifications are toasts at bottom-right, e.g. "case_00042 updated by Dr. AP". Errors and warnings stay until dismissed and are announced at once (`role=alert`); info and success are polite and leave after 6 s, paused while hovered or focused; a repeat (same key, default tone + text) merges into one toast with a count; at most four, transient ones make room first; Escape dismisses the focused toast. One event, one primary channel (shell `notify`): when the active tab shows the object (e.g. a failed run in its task tab), that inline state is the one announcement and no toast repeats it; otherwise a toast; the Jobs row shows a job's error as text, not as a second alert; the Activity log keeps one line per event. | S |
| UI-11 | Dark (Primer's GitHub Dark values) is the default theme and Light (GitHub Light values) the alternative; Settings names them **Dark · Light · System** (AUD-A3-23). All colors come from tokens (`theme/tokens.css`; a unit test rejects raw colours elsewhere, AUD-A3-17). The Settings choice (`dark`, `light`, `system`) decides; `dark` applies until the user picks another, whatever the OS preference. | M |
| UI-12 | Keybindings (below) are overridable in Settings and stored in `localStorage`. Any command can get keys, also one without a default; a recorded chord that another command uses asks first (Replace takes it from there, Cancel keeps both); Restore default per command. The Settings fields are labelled. The Prototype section (design reference, mock reset with a confirm) shows only in development builds; Help › Open design reference stays. | S |
| UI-13 | Layout state (pane sizes, visibility, open tabs) persists per project. Each sash is a focusable separator with the pane's size as its value: the arrow keys resize by 16 px and Enter restores the default size. The inspector starts visible; its section headers toggle independently with mouse or Enter/Space, retaining mounted forms and collapsed state per project. Existing explicit visibility choices remain respected. The side bar, panel and inspector toggle from one title-bar **Layout** menu (ADR-0028). The panel's default height is min(220 px, 20 % of the window); on a case tab it stays closed until a panel tab has content for the item (a feature row, a problem), unless the user chose (AUD-A3-01). Also kept per project across reloads: the Explorer filter, expanded cases and folded exam / series rows (another project starts unfiltered) and the chosen segmentation set; per run, the dashboard filters and colouring (not its selection); per project item, its last view (VW-15). Saved tabs that cannot be restored are reported in an info toast, not dropped silently. Inspector sections declare the editor types they belong to (`editors`, e.g. `case`); the Inspector shows those of the active tab and hides when none applies. While loading, lists say "Loading…" (no "0 cases" count) and a case tab keeps its frame (header and viewer area). | S |
| UI-14 | Measurements panel: features of the active item from the selected run (API-36 `item_id` filter), with a robust z-score column against the run's population of the label (API-90); outliers are marked. | S |
| UI-15 | The app's own icon set (`theme/icons/CtIcon.tsx`, ADR-0079) draws the navigation, the viewer tools and the CT views; codicons stay for generic controls (close, chevrons, check, add, trash, warning…). One grammar: 16 px grid, `currentColor`, a 1 px stroke on half pixels, square caps, mitred joins, and a 40 % tint for what an action works on. CT views: plane-axial/sagittal/coronal, view-3d, window-level, crosshair (tool), crosshair-lines (show/hide crosshair), layout-four-up/conventional/three-mpr, label-overlay, label-outline, slice-stack. Navigation: cases, review, cohort, tasks, results, plugins, settings, history, labels, radiomics, find-case, shell-layout. Viewer tools: pan, zoom, distance, angle, roi, clear-measures, invert, slab, dicom-header, reset-views, snapshot, maximize, restore. A feature keeps its icon everywhere it appears (view, editor tab, command, welcome action). | M |
| UI-16 | Motion is limited to ≤150 ms fades/slides and respects `prefers-reduced-motion` (durations 0, spinners stop; AUD-A3-18). | S |
| UI-17 | Three entry levels, no more: **Open** (a file or folder → viewer, no project, SRC-09), **Project** (a study), **Tasks** (act on a selection). Welcome and the palette offer "Open file or folder…" next to "New project". Open mode has exactly three actions: Save as NIfTI… (SRC-14), Add to project… (SRC-15), Create project from this. Open-mode layout: a title row (logo = home, "Open", path, "No project" badge) and, above the viewer, one **left-aligned** action row in workflow order: **Create project from this** (primary) · Add to project… · Save as NIfTI… │ Attach segmentation…; the modality badge sits with W/L in the viewer toolbar (VW-05). Nothing is pushed to the far right, so the actions stay in reach on wide (1440p+) screens. | M |
| UI-18 | Every error shows its cause (`detail`) and its next actions (`actions[]`) as buttons (SRC-11); a bare "Validation failed" is a bug. The title is the problem in plain words (`problemTitle.{slug}` for API problems), never a raw exception or a slug chip, and never a server setting name. A disabled action says why: the reason is its tooltip and accessible description (`lib/ui` `Button` `reason`). | M |
| UI-19 | Requirements are asked when a task needs them, not at import: a task's settings tab shows the preflight (TSK-04) with counts and one-click suggested tasks; a task that writes volumes asks for the `DERIVED` folder on first use (PRJ-13). | M |
| UI-20 | Every task uses the same tab: Selection (All · Explorer filter · Item list, plus **Current scan** / **Current case** shortcuts that freeze the viewer's scan or case into the item list) · Settings (schema form, or the plugin's own form; under a scheduler-managed runner it says the scheduler assigns GPUs instead of a device picker) · Preflight/Estimate (a plugin may add a review step here) · Run · Runs (a run with results opens them in the same tab); outputs appear as a segmentation set, a features run, an import or annotations. Cancelling a run, conversion, analysis or job asks inline first, saying what is kept (`ConfirmInline`); nothing is sent until confirmed. Segmented single choices in task, radiomics, variable and analysis forms are radio groups (`lib/ui` `RadioSeg`): one Tab stop on the checked option, arrow keys move the choice. | M |
| UI-22 | Plugin Library view: one card per plugin (icon, name, version, what it adds, status + reason, **Open**); `pending` plugins are listed but cannot be opened (PLG-05/06/09). | M |
| UI-23 | Project settings tab: General · Display · Labels · Data · Plugins (PRJ-18); edits use `If-Match` and a 412 shows "changed by someone else — reload and reapply" (PRJ-15). | M |
| UI-24 | **Close**: File › Close project (and the palette) releases loaded volumes (VW-14) and returns to the workspace home without deleting anything; in Open mode a Close button, last in the action row, drops the session (`DELETE /open/{sid}`, API-07), releases the volumes and returns home. Other users are never affected. | M |
| UI-25 | Converter overlay window (ADR-0021): a modal work window with the steps source → settings (a taken dataset name is said there) → dry run (every series with its plan, skip reason and size, DCM-06) → run with progress → result (Open · Create project · Add to project), reachable from Welcome, Open mode on DICOM, the Library and a project's Data tab. | M |
| UI-26 | View-only mode (`/v/{token}`, PRJ-17): the shell shows a "View only" badge, hides every editing control, command and shortcut, and keeps all viewer tools. | M |
| UI-21 | The app logo (§Brand) appears only as identity, never as decoration: browser tab icon, title-bar project switcher, workspace home header, Open-mode home button. | S |
| UI-27 | Settings › **Interface size**: Compact · Default · Large (per browser). Every font size, control and row height is a token that the size sets (`<html data-size>`); Compact is the P7 scale (13 px UI), Default 14 px, Large 16 px (AUD-A3-16). | S |
| UI-28 | The existing converter work window unifies DICOM import/conversion and long source-loading progress in project/workspace contexts. Show files/confirmed DICOM/complete series, paged dry-run plan, stage progress/elapsed/ETA basis, minimize/restore/cancel and verified resume/retry controls. Restore server operations after reload; cancel waits for acknowledgment; multiple operations are not silently replaced. Other source adapters retain their workflow. | M |
| UI-29 | **Log channels**: the Log panel tab (UI-01; `output` in code) has a channel select: **Activity** (this session's server events) plus channels features contribute for a server log (a DICOM operation or workspace run, API-71), each a live, redacted log. Every channel, Activity included, uses one virtualised log view (`features/jobs/LogView`): level and text filters; auto-scroll that pauses while scrolled up (Jump to latest); Copy (the toast says how many of how many lines) and Download (a `.log` made in the browser, no request) act on the lines shown; it shows loading, a fetch error with Try again and "Log ended" when the source finished, and server channels say that host paths are redacted. `output.show <channel>` opens it on that channel; outside a project, where there is no panel (UI-13), the Log panel docks at the bottom. | S |
| UI-30 | **Console** panel tab (CTF-19; `console` in code, lazy): one input line (`ctflow`) and a transcript (`role=log`). Enter sends the line to the server session (API-72), Tab completes commands and options from the catalog, ↑/↓ walk this page's history, Esc clears; `plan <line>` plans it. Lines that are not plain reads (`help`, `cases`, `runs`, `status`, `scripts`, `project`) ask for the reviewer first. Results show their lines, plan issues and errors; started work has **Follow**, which opens its Log channel (UI-29: `project-run`, `source-operation`, `workspace-run`, `script-run`). An ended session restarts once with a note. Hidden on view-only links (UI-26) | S |
| UI-31 | URL contract: every saved deep link (`/p/{pid}/` plus `cohort`, `queue`, `settings`, `segmentations`, `recycle-bin`, `radiomics`, `table/{id}`, `tasks/{task}?run=`, `labeling/{table}`, `case/{case}?item=&layout=`) opens exactly one editor with the same params, and each editor's URL parses back to it (`frontend/src/app/urls.test.ts`). | M |
| UI-32 | The data browser tab (`/p/{pid}/browser`, palette "Open the data browser") shows three linked tables: subjects (the DICOM patient, else the imported case) with their cases and review status; the studies of the chosen subject (each DICOM exam of a case with its day from the first scan, else the whole case); and the series (scans) of the chosen study with phase, slices, spacing, masks and warnings. Series can be picked with checkboxes and sent to the Explorer as its selection, which every task can use; a double click opens the scan. It reads only, and changes no identifier | S |

Implementation (UI-24): File › Close project (palette "Close project") goes to the workspace home with a page change, which releases every loaded volume; Open mode's Close (last in the action row) calls `DELETE /open/{sid}` and returns home. Open mode shows the CT tool bar under its action row (VW-22).

Implementation (UI-25/28): the `dicom` plugin contributes the converter overlay on every route.
Welcome, Open mode, Library and Project commands retain their existing entry points and destination choices.
Header-worker admission displays folder listing and its folder count; conversion-start wording is reserved for pixel execution.
Settings and result actions retain UI-25; unfinished workspace outputs cannot be opened/imported as complete datasets.
Opening a file/folder uses the same window with an Open title, source counts and header-unit
progress. It supports minimize, reload restoration, cancel and resume without a project.
A completed unminimized opening enters the viewer automatically; restored/minimized results
offer Open in viewer. The source-operations command opens retained operations.

Import source inspection uses that shared work window with the title Inspect import
source. It supports minimize/reload/cancel/resume; Continue import restores the
saved project/alias/options, Preview or Index stage and completed detection to the existing adapter wizard.
Single-file/folder identity comes from detection, including extensionless DICOM.
DICOM selection enters the shared dry-run/conversion flow; other adapters keep their
Preview/Commit controls. Preview and Index reuse managed jobs in the background window; minimizing or reloading retains the operation ID. Form edits persist on the server. Without a project, continuing discovery asks the user to
create one explicitly.

Dry run creates a server source operation whose persisted intent chains discovery to header-only planning.
The window retrieves the linked run and pages the complete plan; API-69 owns commands and recovery.
Back edits/re-estimates the existing operation; a changed destination starts a new context. A stale fence refetches state without replaying the command.
Only the operation ID and minimized preference persist in `rw.converter`; server state uses TanStack Query. Reconnect restores only that selected ID. It does not automatically choose other server operations; a stale cached pending entry cannot reopen the window after Close or automatic viewer entry.
The host restores active/recent operations and provides explicit selection/new conversion without replacing running work.
Source pickers use server file/directory kinds and permit extensionless files for content validation.
The source folder tree is collapsible; a directory named `.dcm` is still navigated as a directory.
Outside clicks do nothing; ×/Escape minimize during work, and the compact chip restores the window.
Cancellation keeps polling until authoritative stopping/terminal state; cleanup uncertainty never becomes a success result.
Resume pending targets the same operation/run/destination with current fences or its persisted pending command.
Discovery shows a progress bar of files against the pre-counted total with percent and an ETA range (none while its basis is unknown), an indeterminate counting state during the pre-count, and a non-blocking notice when the inventory is projected near its cap (DCM-20/21); counts stay provisional only while no total exists. One shared formatter renders every ETA range, conversion included. Server operations show their elapsed time too; a stage whose counter has reached its total but is still current shows the indeterminate bar, never a full one. Conversion ETA remains Unknown until compatible history is implemented.
Batch conversion (ADR-0040, DCM-22..24): on the settings step a dataset output offers Convert in batches with Patients per batch (default 40). Enabling it creates a batch plan and previews its batches (name, patients, files; files show Counting files… with the shared indeterminate bar until the background count is done); changing the size or any setting marks the preview stale until Update batches replaces it. Review batches opens the board, which replaces the step flow in the window and is restored from the persisted `batchPlanId` (the plan ID is the only thing stored). The plan chip reads Ready: convert this batch while a running plan waits for that click. The board has one row per batch with a status chip (Not started, Scanning, Ready, Converting, Completed, Failed, Cancelled), the batch's own discovery or conversion progress and ETA range, its error text when it needs attention, and for a finished batch a manual Create project button that opens the project dialog on the batch dataset with the batch name prefilled. Plan controls follow the plan state: Start (not started), Convert this batch (current batch ready), Resume plan (paused), Convert remaining automatically / Stop automatic conversion, Cancel, and Add new folders (a 409 shows No new folders found). A batch that needs attention offers Resume and Retry failed on its own operation, then Resume plan resumes the plan. Cross-batch duplicate patients show as an inline warning with counts only; folder names and patient IDs are never shown. The plan is polled every second while it runs or counts and every few seconds while it waits. The size warning and the inventory limit error add a Convert in batches action that stops the running scan and previews the plan for the same source. The advanced `patient_folders` task setting, which batch plans set, is hidden from the schema-driven task form.
DCM-16 overall/stage progress is labeled separately. A memory wait shows its estimate/budget or an unknown-geometry remedy, while Cancel remains available.
Background refusals retain UI-18 actions, including Open/import for detected NIfTI and choosing another source.
Remaining UI/browser acceptance is tracked in DICOM_JOB_PLAN.md; this checkpoint is not production certification.

Implementation (UI-23, UI-26): New project asks for a name and the default modality (CT · MR · Mixed). The settings tab (`/p/{pid}/settings`, Project › Project settings, Welcome) saves only the changed fields with the ETag of the version the form was loaded from; a 412 shows "Reload and reapply" (the same changes on the fresh version) and "Discard my changes". Labels import `.ctbl` / ITK-SNAP / `dataset.json` in the browser (`settings/labelFiles.ts`) and merge by value. View-only (`/v/{token}` redirects to `/p/view-{token}`): contributions flagged `writes` are hidden (views Curation, Tasks, Radiomics, Dashboards, Variables, Labels, Plugin Library; the curation inspector section; editors task, radiomics, table (and its former name run), queue, settings; every data-changing command and shortcut); Project, Image, History, the viewer tools and the panels stay.

Implementation (tasks): the Tasks view (activity bar) lists every task by kind with runner status and the recent runs; a task tab (`/p/{pid}/tasks/{task_id}`) has Selection (all active / current Explorer filter / item list; a segmentation set when the task reads masks; a folder or file for source tasks), Settings (the schema form), Preflight (counts, reasons, suggested tasks, the derived-folder prompt of UI-19), Estimate, Run, and the task's runs with their outputs (annotation runs can be activated per field). The Inspector's Info section shows DICOM tags on demand. Open mode has Save as NIfTI… and Add to project…; the import wizard runs `dicom.convert` for DICOM sources.

Implementation (Open mode, import): "Open file or folder…" is on the workspace home and in the palette (File menu) and leads to `/open/{sid}` (the path never enters the URL, SOURCES §Open mode). `lib/ProblemCard` shows `detail` and `actions[]` as buttons where the screen has a handler (labels `problemAction.*`; e.g. `configure:…` stays a hint). A failed load also offers Try again (`onRetry`), and an unreachable server reads "Cannot reach the server" instead of the browser's fetch error; a project that cannot load shows that card with Workspace home, never an endless Loading…, and a viewer volume that failed to load can be tried again. The import wizard's detect step lists the API-19 candidates in plain words with the reason on its own line (internal adapter names in the tooltip, AUD-A1-15), preselects the best available one, and shows the `nifti-files` options next to it; a NIfTI file can be picked in the folder browser (SRC-05). The folder browser (API-10) has an editable path bar (a pasted folder opens; a pasted file the browser may pick opens its folder with the file selected; Escape restores), a filter box for folders over 12 entries and type-to-select in the list; at a shared root there is no Parent row, only "All shared folders" when there are several (AUD-A1-16). Error cards of a case tab offer next steps: an unknown case → Go to case… · Close tab; a missing image → Relink source folder… · Show in QC warnings (AUD-A3-03, AUD-A2-07).

## Commands, menus and navigation

Menus stay within the available viewport and scroll when their commands do not fit.

| Topic | Rule |
|---|---|
| Menus (AUD-A1-09) | File · Edit · View · Go · Tasks · Help, derived from command categories (`shell/menus.ts`): File = `cat.file`, `cat.project`; Edit = curation, phase, edits; View = shell toggles, viewer, **Views ›** and **Panels ›** (every activity-bar view and panel tab); Go = next / previous / next unreviewed case, next problem, queue, latest dashboard; Tasks = every task (`Task: Run …`, TSK-01) incl. radiomics and DICOM; Help = Welcome, Keyboard shortcuts, design reference, About. No menu is named after a plugin; `menu: false` keeps a command palette-only |
| Scope (AUD-A1-01) | A command's `scope` (`home`, `open`, `project`; default project) decides where the palette, menus and keys offer it. Home: New project, Open file or folder, Convert DICOM, Import project bundle, Open recent project (`Ctrl/Cmd+P`), theme, Keyboard shortcuts, About. Open mode: the viewer commands too |
| Coverage (AUD-A1-06) | Every view and panel tab has `view.show.*` / `panel.show.*`, every listed task `task.run.*` (registry test); share links, phase set, fit, next segmentation set, latest dashboard, dataset exports and New label table are commands |
| Navigation context (AUD-A1-04) | A case opened from Outliers, the correction queue, QC warnings or a label table remembers that list: `Alt+↓/↑` follow it and the case header shows e.g. "Outliers 3/22 ›" with × (back to Explorer order). An Explorer or quick-open open drops it. "Next unreviewed" = next case in Explorer order whose CUR-08 `review_state` is not `reviewed`, wrapping |
| Explorer (AUD-A1-03) | The Explorer (the case list; `project` view id) follows the active case: cursor and scroll move to its row (its item row when the case is expanded); it does not expand cases by itself |
| Sharing (AUD-A1-11) | The title-bar share button is a menu: Copy edit link · Copy view-only link (created on first use, PRJ-17); both keep the current tab's deep link (`/v/{token}/case/…` opens that case read-only). A view-only workbench shows only its own link |
| Help (AUD-A4-05) | About: version (API-01), "Research use only · not a medical device" (NFR-16), main open-source licences; the status-bar project item's tooltip repeats the version and the notice. Keyboard shortcuts lists every bound command, one group per menu name, named as actions ("Mark accepted"; the status stays "Accepted"), with a filter by title or keys (shared with Settings › Keybindings); its list scrolls by keyboard |
| Archive (AUD-A4-03) | File › Archive project… and the home card's archive button ask first (PRJ-06); the home's **Archived** toggle lists archived projects with Restore |

## Default keybindings

| Keys | Command | Keys | Command |
|---|---|---|---|
| `Ctrl/Cmd+Shift+P` | Command palette | `Ctrl/Cmd+P` | Quick open case (home, Open mode: open recent project) |
| `Ctrl/Cmd+B` | Toggle left pane | `Ctrl/Cmd+J` | Toggle panel |
| `Ctrl/Cmd+Alt+B` | Toggle inspector | `Alt+W` | Close tab (browsers reserve `Ctrl/Cmd+W`; Electron uses `Ctrl/Cmd+W`) |
| `Alt+↓` / `Alt+↑` | Next / previous case (navigation list, else filtered Explorer order) | `F8` | Next QC warning |
| `Alt+Shift+↓` | Next unreviewed case (AUD-A1-04) | `Ctrl/Cmd+\` | Split editor |
| `A` | Mark accepted* | `Shift+1` / `Shift+2` | Mark needs minor / major correction* |
| `X` | Mark rejected* | `Q` | Add to correction queue* |
| `1`–`9` | Toggle label visibility* | `L` | Cycle viewer layout* |
| `M` / `W` / `C` / `Z` | Tools: move/pan, window-level, crosshair, zoom* | `R` | Reset all views* (VW-10) |
| `F` | Fit the view under the pointer* (VW-26) | `Esc` | Restore a maximized view* |
| `Ctrl/Cmd+,` | Settings | `Ctrl/Cmd+Shift+E` | Explorer view |
| `F6` / `Shift+F6` | Focus next / previous region (UI-01) | `H` | Read the value under the cursor aloud* (FE-08) |
| `=` / `-` | Zoom in / out*† (VW-06) | `.` / `,` | Next / previous slice*† (VW-03) |
| `Shift`+arrows | Move the image*† (VW-06) | `Ctrl/Cmd+Shift`+arrows | Rotate the 3D view* (VW-09) |
| `Shift+C` | Center the crosshair* (VW-04) | `P` | Measurement point at the crosshair*† (VW-17) |

\* Only while a viewer is shown (a case tab, or Open mode) and focus is not in a text field or menu; DOM focus inside the viewer is not needed, so `A → Alt+↓ → A` records both cases (AUD-A2-02). Curation keys wait until the new case's item has loaded and target it with the default target `seg`; their decision toast offers Undo (CURATION implementation notes). No shortcut fires while a dialog is open (AUD-A2-09).

† On the target view: the view under the pointer, else the view holding focus, else the maximized one, else the first one shown (VW-06). Arrow chords leave a focused tree, grid or tab list alone. Keyboard shortcuts also lists the viewer's mouse gestures, each with the keys that do the same, first while a viewer is shown. Defaults never clash on one route; Settings asks before a rebinding takes a key in use (UI-12).

## Brand (UI-21)

| Rule | Detail |
|---|---|
| Master | `docs/brand/logo-master.png` (1254 px, transparent); derivatives in `frontend/public/brand/` (`logo-32/64/128/180.png`), generated from the master with `sips -z` |
| Placements | Favicon 32/64 + Apple touch icon 180 (`index.html`); title bar 18 px next to the project name; home header 48 px next to the app name; Open-mode home button 18 px. Nowhere else (no viewer, dialogs, loaders or watermarks) |
| Use | `theme/BrandMark` (`<img>`, 1×/2× source by size); decorative, so `alt=""` next to the visible app or project name |
| Integrity | Shown as is: no recolouring, filters, shadows, cropping, rotation or stretching; square aspect kept |
| Minimum size | 16 px; below 24 px the detail is lost, so use it only with the text name beside it |
| Clear space | At least `--sp-2` around it; never overlapping other content |
| Themes | The same artwork on Dark and Light (transparent background); no light/dark variants |
| Later | Electron (P8) app icons are derived from the master |

## Theme tokens: GitHub Dark (Primer)

Values follow the GitHub Dark Default VS Code theme; check them against the pinned theme version when implementing.

| Token | Value | Token | Value |
|---|---|---|---|
| `--bg-canvas` (title, tool and activity bars, gutters) | `#010409` | `--fg` | `#E6EDF3` |
| `--bg-editor`, `--bg-sidebar`, `--bg-panel` (islands) | `#0D1117` | `--fg-muted` | `#9BA3AC` |
| `--bg-inset` (table heads, sub-navigation inside an island) | `#010409` | `--border` | `#30363D` |
| `--border-muted` (island edge, dividers inside an island) | `#21262D` | | |
| `--bg-overlay` (menus, popovers) | `#161B22` | `--focus` | `#1F6FEB` |
| `--bg-tab-active` (the active tab's raised chip) | `#21262D` | `--accent` (text; fills use `--focus`) | `#58A6FF` |
| `--bg-statusbar` | `#0D1117` | `--bg-viewport` | `#000000` |
| `--ok` | `#3FB950` | `--warn` | `#D29922` |
| `--error` | `#FF7B72` | `--done` | `#BC8CFF` |
| `--btn-primary` | `#238636` | `--bg-hover` | `#1F2428` |
| `--bg-pressed` (active icon toggle) | `#6E7681` (Light `#7D8590`) | `--bg-viewport-overlay` | `#000000A6` |
| `--border-control` (inputs, selects, secondary buttons, segmented controls) | `#7D8590` | `--bg-selected` (selected rows, pressed chips) | `#1F6FEB1F` (Light opaque `#EBF3FC`) |
| `--bg-drop` (dockview drop target) | `#1F6FEB26` (Light `#0969DA1A`) | | |
| `--btn-danger` (destructive confirm; white text ≥ 4.5:1) | `#B62324` (Light `#CF222E`) | `--btn-danger-hover` | `#A40E26` |

- **Typography:** Inter, then the system stack (`-apple-system, "Segoe UI", "Noto Sans", …`); numbers and code in JetBrains Mono. Both are variable woff2 files bundled with the app (`@fontsource-variable/*`), never loaded from a CDN (ADR-0078, R5). Sizes (UI-27, Default · Compact): UI 14 · 13 px, panels 13 · 12, badges 12 · 11, chips `--fs-chip` 13 · 11, headings 17 · 16, titles 22 · 20, home title `--fs-hero` 30 · 28; no px font size outside `tokens.css`. The mono face for numbers, except the viewer's slice index (VW-03, ADR-0023).
- **Shape:** radius scale `--radius-sm` 4 px (menu items, list-row insets, small chips), `--radius` 6 px (buttons, inputs, cards, tabs), `--radius-region` 10 px (islands, activity-bar tiles); 1 px borders; no shadows except overlays. Focus is a 2 px `--focus` outline inside the control; on a filled control (primary, danger, recycle, pressed toggle) the outline is `--fg-on-emphasis`. Text on a fill is `--fg-on-emphasis` over `--btn-primary`, `--btn-danger`, `--focus` or `--warn-emphasis`, never over a status text colour.
- **Contrast by construction (UI-11):** every text colour (`--fg`, `--fg-muted`, `--accent`, status colours) is ≥ 4.5:1 on every surface, on `--bg-hover`, on secondary buttons (`kbd` hints) and on a selected row; controls are bounded by `--border-control` (≥ 3:1 on every surface; dividers and cards keep `--border`); `--bg-pressed` is ≥ 3:1 against the bars and `--bg-hover`. `theme/tokens.test.ts` computes every pair, so a token change that breaks one fails the unit tests. To get there the Dark muted and accent text and the Light status text are a few percent off GitHub's values.
- **Danger:** the filled `.btn-danger` only confirms a destructive action. An irreversible action (delete, revoke, reindex, cancel) asks inline first (`lib/ui` `ConfirmInline`) and says what is kept; a reversible one (archive) is a secondary button in its confirm dialog.
- **Badges:** Primer "Label" pills (outline in the status color, `--fs-chip`), used for phase chips and QC status; a pressed chip is `--fg` on `--bg-selected` (AUD-A3-19). Segmented controls (`.seg`, `theme/base.css`) are as wide as their options (AUD-A3-08).
- **Icons:** the own set for navigation, viewer tools and CT views; codicons for generic controls (UI-15, ADR-0079). Octicons are not mixed in. Activity-bar icons scale to `--icon-activity`, so their 1 px line draws at 1.5 px there.
- **Recycle scan (CUR-16):** the case-header trash button has an opaque vivid red fill and a white icon; hover and pressed states remain red, with the white focus outline of filled controls.
- Viewport accent colors (per-plane borders and crosshairs) are owned by VW-04.
- Light values and the categorical palette (`--cat-1..8`, DB-07) are in `theme/tokens.css`; viewports stay black in both themes.
- The Design reference tab (Help → Open design reference) shows all tokens, type, badges and icons.
- **Identity signals decoupled from literal VS Code/GitHub chrome (ADR-0023), structure and density unchanged:** section/sidebar/panel-tab labels are sentence case, no `letter-spacing`, no `text-transform: uppercase` (was tracked uppercase, identical to VS Code's "EXPLORER"/"OUTLINE"); a pressed `.icon-btn[aria-pressed='true']` uses the flat `--bg-pressed` fill (AUD-A3-02), not `--bg-selected` + a `--focus` inset outline (was identical to the search bar's "Match Case" toggle); `--focus`/`--accent` blue stays reserved for live interaction, never a resting toggle state. Viewport panel borders and plane colors follow VW-04.
- **Islands (ADR-0078), sizes unchanged:** the active activity-bar view is a `--bg-selected` tile inside its 48 px item; editor, dashboard, panel, side-bar view and page tabs are pills (`.pill-tab`, and the dockview tabs in `theme/dockview.css`) whose active tab is a `--bg-tab-active` chip with a `--border` edge; the status bar floats inset by the gutter; a sash shows a neutral `--border-control` line on hover and `--focus` only while dragging or focused; menu and palette selection is `--bg-selected`, not solid blue; list rows hover and select as a rounded inset.

## Implementation notes

- The Explorer has a "Columns and colour" menu: extra columns and a colour stripe + legend from any visible case-level variable (VAR-10). The share link is the current deep link.
- The Explorer (UI-08) has a quick phase selector and a collapsible Filters panel beside the text search. Text matches case and patient IDs within the loaded cohort, immediately updating rows, counts and navigation without another cohort request; other conditions still use the shared API filters. The Filters panel holds the case-level review status, warnings, VOI and variable controls (VAR-10); conditions combine with text and item-id filters. The phase selector here, in Cohort, in the dashboard filters and in the radiomics selection lists the project's phase vocabulary in its order (custom phases included), or the default codes when the vocabulary is empty. Active conditions appear as individually removable chips, with Clear filters to reset all. A phase filter uses PHS-03 and also hides nonmatching scan/item rows in expanded cases; the dashboard item-id filter still intersects those rows. Filtering changes only the view.
- The Explorer shows a clearable "N items" chip while an item-id filter is active (set by the dashboard's "Send to Explorer", DB-04).
- Bundles (PRJ-08/09): "Export bundle" on each home project card, on Welcome and in the palette (`project.exportBundle`); "Import project bundle…" on the home opens a report dialog (id change, per-alias resolve) with Relink when needed. "Compute full hashes" / "Recompute all" (IMP-09) on Welcome and in the palette; progress in the Jobs panel.
- Mock mode (TESTING §Mock API) shows one demo project, changes nothing on writes and has no server events. Its Settings › Prototype section (reset tabs and layout) exists only with `VITE_API_MODE=mock`.
- Radiomics settings tab: left nav (Selection + schema groups with error badges), the form, and a side panel (validation list, summary, estimate, Run). The Radiomics view lists runs (progress, cancel, resume, failures, exports) and profiles.
- **Numbers (AUD-A3-04, owner 2026-09-25):** English format everywhere (`lib/format.ts`): a point as the decimal separator; counts keep the English thousands separator, measured values never get one. Number fields are `NumberInput` (`lib/ui.tsx`): a text field with `inputmode="decimal"` and spin-button semantics that accepts `,` or `.`; ↑/↓ step. Feature values (`fmtValue` / `fmtColumn`): 3 significant digits (whole numbers keep their integer digits), scientific above 1e5 or below 1e-3, for a whole column once one cell needs it; tabular figures; the unit from the feature class (`featureUnit`: shape → mm/mm²/mm³, original first-order intensities → HU on CT) (AUD-A3-15).
- **Run and job states (UI-15, TSK-06; AUD-A3-10):** one sentence-case vocabulary (`runStatus.*`, `RunStatusBadge` in `lib/badges.tsx`) in the Tasks, Radiomics, Dashboard and Jobs views; a job's `succeeded` reads "Completed".
- **Page title:** the browser tab names the location, most specific first: the active tab (a case tab names its item, e.g. "case_00042 · NP · Full scan — Dataset820 — Radiology Workbench"), then the project, then the app (`app/useDocumentTitle.ts`). Open mode reads "Open — Radiology Workbench" and never names a file or folder (NFR-17).
- **Writes vs. view toggles (case header):** segmented controls only change the view (Full scan / VOI, side); data writes use chips, buttons with a verb or a labelled drop-down (Set phase, PHS-01) and their toast offers Undo.
- **Truncation (UI-08, AUD-A3-13):** `.truncate` (one line, ellipsis) always carries the full value in `title`; paths use a middle ellipsis (`midEllipsis`).
- **Panel per editor type (UI-13, AUD-A1-18):** the bottom panel's visibility is remembered per editor type; it starts closed on full-height editors (radiomics settings, dashboards, tasks, project settings) and open elsewhere.
- **Form editors (UI-20, AUD-A3-06):** content at most `--form-max-width` (1200 px), centred; the radiomics settings side panel moves under the form when the editor is narrower than 1040 px (about a 1366 px window with the side bar), and segmented controls wrap.
- **Two-line list rows (AUD-A3-21):** `.list-row-2` (title, meta lines, labelled trailing actions) for the Dashboards and Radiomics views; empty states use `.empty`.
- **One icon per meaning (UI-15, AUD-A3-11/12):** a missing thumbnail is a muted `slice-stack` on `--bg-inset` with a tooltip (real slices stay on black); "No segmentation" `label-outline`; analyzer tasks `symbol-property`; each radiomics settings group its own codicon; `circle-slash` only means Rejected.
- **Task outputs (TSK-09, AUD-A3-09):** a run's outputs are named links (segmentation set → shown in the viewer, features → its dashboard, import → Explorer); API paths and ids only in the tooltip. User-facing strings never cite requirement or ADR IDs (`i18n/keys.test.ts`, AUD-A1-14).

DICOM acceptance evidence and remaining gates live in DICOM_JOB_PLAN.md §Implementation evidence.
Resource waits, cancellation and unknown cleanup remain active until the server confirms completion.
The converter shows phase analysis as a separate status/progress panel with its own retry/cancel controls.
An active phase keeps polling and minimizing after conversion completes; converted dataset actions remain available.

## Open questions

- Should view-only links show dashboards (UI-26)? They stay hidden today (`writes`), although reading charts writes nothing, because opening them changes what a link exposes. Owner decision.
