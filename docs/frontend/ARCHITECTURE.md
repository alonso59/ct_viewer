# Frontend Architecture

Scope: stack, folder layout, state, routing, boundaries.
Read when: changing folder layout, state, routing, boundaries or the API layer (start frontend tasks at `frontend/AGENTS.md`). UI look: UI_SHELL.md. Viewer: VIEWER.md.
Depends: backend/API.md, ADR-0001, ADR-0003, ADR-0008, ADR-0018.

## Stack

| Concern | Choice |
|---|---|
| Core | React 19, TypeScript (strict), Vite |
| Server state | TanStack Query; SSE events patch or invalidate caches; when the stream first goes live, project data fetched before that moment is refetched (it may have missed an event published while the stream connected), and a reopen after an error refetches the project |
| UI state | Zustand (small stores per concern) |
| Routing | React Router v7 (library mode) |
| Docking layout | dockview (VS Code-like tabs, splits, drag-to-dock) |
| Primitives | Radix UI (menu, dialog, select, tooltip, tabs), styled by our tokens; **no MUI** (ADR-0008) |
| Icons | Own SVG set in `theme/icons/CtIcon.tsx`; `@vscode/codicons` (bundled font) for generic controls (UI-15) |
| Fonts | `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono` (bundled woff2, OFL-1.1; ADR-0078) |
| Command palette | cmdk |
| i18n | i18next + react-i18next; English only in v3 |
| Tables / trees | TanStack Table + TanStack Virtual |
| Viewer | `@niivue/niivue` (ADR-0003) |
| Charts | Apache ECharts (canvas; large-scatter mode) |
| API client | `openapi-typescript` + `openapi-fetch` (generated types) |
| Tests | Vitest + Testing Library; Playwright E2E |

## Folder layout (feature-sliced)

```text
frontend/src/
├── app/          # providers, router, bootstrap, error boundary
├── shell/        # TitleBar, ActivityBar, SideBar, EditorArea (dockview), Panel, Inspector, StatusBar, CommandPalette, menus, keybindings, registry
├── features/
│   ├── projects/   # workspace home, new project, settings tab (UI-23), relink, bundles, archive, share
│   ├── import/     # import wizard: adapter detect, NIfTI pattern preview, identity (IMP-*, SRC-*)
│   ├── open/       # Open mode: file/folder → viewer without a project; NumPy axis dialog (SRC-09..12)
│   ├── tasks/      # Tasks view + task tab: schema form, selection, preflight, estimate, runs, annotations (TSK-*, ANZ-*)
│   ├── explorer/   # case tree, filters, quick open, navigation context
│   ├── viewer/     # NiiVue wrapper, layouts, tools, overlays, 3D (VW-*)
│   ├── phase/      # native phase buttons, history, export (PHS-*, ADR-0026)
│   ├── variables/  # Variables view: catalog, overrides, derived + external variables (VAR-*)
│   ├── library/    # Plugin Library view (UI-22, PLG-05)
│   ├── cohort/     # cohort dashboard: metadata, clinical and labels columns, panels (COH-*)
│   ├── console/    # CTFlow console (CTF-*)
│   ├── jobs/       # Jobs panel, Output panel, shared log view (UI-29)
│   └── setup/      # Storage locations and compute profiles dialogs (ADR-0063, ADR-0064)
├── plugins/        # host.ts (FrontendPlugin, activatePlugins, openerOf) + index.ts (FIRST_PARTY)
│   ├── curation/   # inspector form, history, queue (CUR-*)
│   ├── labeling/   # Labeling view + one tab per table (LBL-*)
│   ├── radiomics/  # schema-driven settings form, profiles, runs (RAD-*)
│   ├── dashboard/  # views (DB-*)
│   ├── dicom/      # converter command and overlay (DCM-*)
│   ├── nnunet/     # nnU-Net segmentation task tab
│   ├── voi/        # VOI extractor review and crop (VOI-*)
│   ├── analyzers/  # opens the analyzer task tabs
│   └── packs/      # study packs: Library entry → Project settings › Plugins (PRJ-16)
├── api/          # generated schema.d.ts, client, query keys, useProjectEvents (SSE)
├── state/        # cross-feature stores: settings, reviewer, layout, viewerSync, navContext
├── i18n/         # en.json (all UI strings); other locales later
├── theme/        # tokens.css (dark/light, interface sizes), codicons, CT icon set, label palette
└── lib/          # shared UI pieces (ProblemCard, NumberInput, SliceThumb), number format, item names
```

**Boundaries:** a feature or plugin exposes only its `index.ts` (plugins export `plugin: FrontendPlugin`). Features and plugins never import another one's internals; plugins may use feature `index.ts` exports; a feature reaches a plugin through a registry command (`runCommand(id, arg)`, e.g. `tasks.convertDicom` with a source folder), never through its modules. Slices depend on each other one way only and there is no import cycle; `app/boundaries.test.ts` checks all three (AUD-A6-10/11). No core module imports a plugin (PLG-16): a generic component lives in `lib/` (`CellEditor`); a plugin lends a component to a core view through a named slot (`registry.widget`, e.g. the cohort's charts in `lib/cohortWidgets.ts`, with a notice when no plugin fills it); per-project behaviour mounts through `registry.runtime` (the curation "updated by" listener). `scripts/zero-plugin-check.mjs`, part of `make typecheck`, type-checks `src` and its tests with every plugin folder removed.
`shell/` holds no domain logic; features register views and commands through a registry (UI-02); every registry list is an upsert by id, so bootstrap and plugin activation may run again (Vite HMR re-executes them with fresh guards) without duplicates (`shell/registry.idempotent.test.ts`). Error text comes from one helper, `lib/problem.ts` (`problemMessage`, `problemToastText`; `toastProblem` in the shell shows the problem's next steps, UI-18).

## Routes

Editor tabs contribute `path()` / `match()` to the registry (`registry.editor`); the app router mounts `/`, `/open[/:sid]`, `/v/:token/*` and `/p/:pid/*` (`app/App.tsx`).

| Path | Opens |
|---|---|
| `/` | Workspace home (projects) |
| `/p/:pid` | Workbench shell for the project |
| `/p/:pid/case/:cid?item=&layout=` | Workbench + case editor tab |
| `/p/:pid/run/:rid` | Workbench + dashboard tab |
| `/p/:pid/radiomics` | Workbench + radiomics settings tab |
| `/p/:pid/tasks/:tid` | Workbench + task tab (UI-17) |
| `/p/:pid/queue` | Workbench + correction queue tab (CUR-09) |
| `/p/:pid/settings` | Workbench + project settings tab (UI-23) |
| `/p/:pid/labeling/:tid` | Workbench + label table tab (LBL-03) |
| `/v/:token/*` | View-only workbench (UI-26, API-60); a deep path opens that tab |
| `/open/:sid` | Open mode viewer (no project); `/open` with a path in the history state opens it and replaces itself with `/open/{sid}` (`lib/openNavigate.ts`, SOURCES §Open mode) |

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| FE-01 | TypeScript `strict`; no `any` in `features/`. | M |
| FE-02 | Server data only via TanStack Query; query keys centralized in `api/keys.ts`. | M |
| FE-03 | API types generated from OpenAPI (`npm run gen:api`); CI checks they are up to date. | M |
| FE-04 | The URL encodes project, case, item and layout; open editor tabs persist per project in `localStorage` (with the other per-project state of UI-13; Open mode keeps none). A new tab, case or item pushes a history entry, so browser Back returns to the previous one inside the project; a layout or other query change replaces the entry. History reconciliation takes precedence over an older active-panel snapshot during a layout refresh and works when the preceding router transition has not committed. | M |
| FE-05 | Lazy-load the viewer, radiomics and dashboard chunks; initial JS ≤ 400 KiB gzip (NFR-07), gated by `make bundle-size`, which also warns above +25 KiB over the committed baseline. | S |
| FE-06 | No runtime network calls outside the app origin; fonts and icons are bundled. | M |
| FE-07 | Electron readiness: no Node or DOM-global hacks; the API base URL is configurable. | M |
| FE-08 | Keyboard- and screen-reader-friendly tree, tabs and dialogs (ARIA roles, focus rings; closing a dialog gives focus back to the control that opened it, and its controls are translated); every page has one `main` landmark and the workbench regions are reachable by keyboard (UI-01). Composites follow the WAI-ARIA patterns: the Explorer tree is one Tab stop (`aria-activedescendant`); folder, file and project pickers are listboxes of options (`useRowKeys`: one Tab stop, arrows); the panel's tablist holds only tabs (arrows select); the QC warnings tree reports its real expansion; editor tabs hold no focusable child (Alt+W closes, Keep tab open pins a preview); an icon-only status carries its text for screen readers. Screen readers hear milestones through one shared polite region (`lib/announce`: started, stage changed, finished, failed, result counts, volume loaded), at most one every 3 s, a newer message replacing one still waiting; progress counters, the HU probe and the converter panels are not live regions (`H` reads the probe on request). Every progress bar has a name (`Progress` / `IndeterminateProgress` require `label`; an indeterminate bar is busy and has no value), and a control's accessible name contains its visible text. | S |
| FE-09 | Every async surface has loading, empty and error states (problem+json `title`/`detail`). A render or effect failure stays inside its region (side bar, editor area, panel, inspector; the routes as a last resort) and shows Try again · Reload the app (`lib/ErrorBoundary`); effects use block bodies so a callee's value is never taken as a cleanup (lint rule). | M |
| FE-10 | The reviewer name comes from `state/reviewer` and is sent as `X-Reviewer` on writes. | M |
| FE-11 | No hard-coded UI strings: all text goes through `t()` with keys in `i18n/en.json`. Dates and numbers use `Intl`. A lint rule flags literal JSX text. | M |

## API layer (P2)

- `src/api/surface.ts` defines the `Api` interface; `http.ts` implements it against the backend (adapting wire shapes such as the variables `Catalog`) as `createHttpApi(fetch)`. `httpApi` uses `globalThis.fetch` per call (tests stub it); the mock (`mock/server.ts`) is the same binding over a replay of responses recorded from the backend (TESTING §Mock API, AUD-A6-03), with no logic of its own. Exception: the viewer streams volume and mesh bytes with a plain `fetch` (`viewer/engine/fetchVolume.ts`, `viewer/meshes.ts`) from URLs the API layer builds, because NiiVue needs the raw body and progress. Every other feature goes through it, radiomics included (API-30/32/36 and the task routes API-43..47 for `radiomics.pyradiomics`, RAD-13; types from `schema.d.ts`; validation key `keys.validation`). Query keys, prefixes for invalidation included (`keys.scope(pid, part)`, `keys.allJobs()`), come only from `api/keys.ts` (FE-02; `api/keys.test.ts`).
- Env: `VITE_API_MODE` (`http` | `mock`), `VITE_API_BASE` (FE-07), `VITE_PORT`, `VITE_API_PROXY` (dev proxy target; it flushes SSE headers so the stream opens immediately).
- Initial JS = gzip -9 of the entry script in `dist/index.html` plus its `modulepreload` set, in KiB (FE-05); `make bundle-size` is part of `make check` (REL-04), and `make bundle-baseline` rewrites `frontend/bundle-baseline.json` after an intended growth (commit it). The editor area (dockview) loads with the first project workbench (`shell/Workbench.tsx`), not with the home; a tab asked for while it loads opens once it is ready; `dockview.css` and its app overrides (`theme/dockview.css`) load with it. New eager dependencies need a lazy boundary. The shell mounts views, view actions, panel tabs and inspector sections inside their own `Suspense` (no fallback) editors inside the editor area's and task extension parts inside the task tab's, so a contribution registers a bare `lazy()` component, or `lib` `lazyWithStrings` when it needs `en.lazy.json`; only a lazy component rendered elsewhere (overlays, routes, cross-slice widgets such as `ValueSummary` or `CellEditor`) brings its own boundary.
- `CaseFilter.itemIds` (DB-04) is applied client-side on API-20 results (the case id is the `item_id` prefix); `features/explorer` exports a read-only `useExplorerFilter()` and `showItemsInExplorer(ids)`.
- i18n is split: `i18n/en.json` (eager) and `i18n/en.lazy.json`, loaded by `i18n/lazy.ts` from lazy chunks (dashboard, analysis, curation, queue, radiomics settings). Put strings used only in a lazy chunk into `en.lazy.json` (NFR-07). The key-coverage tests merge both files.
- The import wizard is its own chunk (`features/import/LazyImportWizard.tsx`; rules in `model.ts`, one component per step in `steps/`); its store, `NewProjectDialog` and `FolderBrowser` stay eager. Brand images are static files (`public/brand/`, UI-21), never imported into JS.
