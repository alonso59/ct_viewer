# Plugins

Scope: the first-party plugin model, manifest, contribution points, Plugin Library, catalog.
Read when: adding or changing any plugin, or the Library view.
Depends: ADR-0016, ADR-0018..0022, ADR-0026, TASKS.md (run protocol), UI_SHELL.md (registry UI-02).

Not every core-adjacent feature is a plugin: phase selection (PHASE.md, ADR-0026) is native precisely because its vocabulary (`phase_vocabulary`) is already core project config — only the phase *guess* stays a plugin (`analyzers`).

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| PLG-01 | v3 ships first-party plugins only, in `plugins/<id>/` (backend + `plugin.json`) and `frontend/src/plugins/<id>/` (lazy UI). No third-party loading or marketplace. | M |
| PLG-02 | `plugin.json` declares id, version, title, description, icon, `contributes` (§Contribution points), `requires` (core version, other plugins, capabilities) and `scope` (`workspace` \| `project`). | M |
| PLG-03 | Plugins register through the shell registry (UI-02) when activated; heavy UI lives in lazy chunks so NFR-07 holds. | M |
| PLG-04 | Every shipped plugin is installed per workspace and enabled by default. | M |
| PLG-05 | Plugin Library view (activity bar): each plugin with version, what it adds, status (`ready`, `needs runner`, `needs an output folder`, `needs segmentation`, `pending`) and an **Open** action to its main surface. | M |
| PLG-06 | Status is computed from `requires` (e.g. a runner heartbeat, `ALLOWED_DERIVED_ROOTS`, a segmentation set) and explains how to satisfy it (UI-18). | M |
| PLG-07 | Plugin state is namespaced: `{project}/plugins/{id}/` and `{WORKSPACE_ROOT}/plugins/{id}/`; human decisions go to the event store namespace `{id}` (ADR-0022). | M |
| PLG-08 | New plugin HTTP routes mount under `/api/v1/plugins/{id}/`; existing first-party routes (radiomics, curation, analytics) keep their paths. | M |
| PLG-09 | A plugin that is `pending` is listed in the Library with its description and requirements, but cannot be opened. | S |
| PLG-10 | Per-project enable/disable of non-core plugins, settings declared in `plugin.json` and an extension details page (ADR-0071); updates stay out of scope. | M |
| PLG-11 | Plugin code never imports the core (`app`), and `rw_dicom` imports neither the core nor other plugins. The core imports plugin code only from the core libraries `rw_dicom`, `plugins.protocol` and `plugins.runner`; it reaches every extension through its manifest (task entries; the VOI engine and profile from the `voi.extract` entry's package) and imports no extension module (`backend/tests/test_plugin_boundary.py`). | M |
| PLG-12 | Study packs are read only through the plugin registry from `BUILTIN_PLUGINS_ROOT`; the core reads no pack at import time and names none (the format 2 migration's ccRCC meaning excepted). An invalid `pack.json` is listed as an invalid plugin entry. A pack applied to a project but not loaded is reported, never replaced by a default: a task whose settings schema has `target_profile` and whose run sets none is refused, and a format 2 file that needs the pack is not migrated. Project data copied from the pack (labels, phase rules) keeps working. | M |
| PLG-13 | Routers owned by an extension plugin (radiomics, dashboards, VOI: `OWNERS` in `backend/app/api/v1/__init__.py`) answer every route with a 404 problem while that plugin is not loaded; their paths stay as PLG-08 states. Core routers (curation and labeling included) are never gated. | M |
| PLG-14 | The event store writes only namespaces the event stream announces (`{namespace}.appended`: `curation`, `labeling`, `phase`); any other namespace is refused before a file is created. | M |
| PLG-15 | A plugin's `contributes` is the truth about it: each first-party frontend plugin registers exactly the views, editors, panels, commands and overlays its `plugin.json` lists (`frontend/src/plugins/manifest.test.ts`), every loaded task has an owning loaded plugin, and every task a plugin lists is loaded (`backend/tests/test_plugin_boundary.py`). | M |
| PLG-16 | The frontend core imports no plugin: it type-checks, tests included, with every `src/plugins/<id>/` folder removed and an empty plugin list (`frontend/scripts/zero-plugin-check.mjs`, required in `make typecheck`). A saved tab whose plugin is missing is kept and says the plugin is not available; a core view whose plugin-lent component is missing shows a notice. | M |

## Contribution points

| Point | What it adds | Example |
|---|---|---|
| `tasks` | Jobs with the TSK protocol (builtin or external runtime) | `dicom.convert`, `radiomics.pyradiomics` |
| `views` | Activity-bar view | Curation, Radiomics, Labeling |
| `editors` | Editor tab type | Dashboard, queue editor, labeling table |
| `overlays` | Modal work window launched by a button | DICOM converter |
| `panels` | Bottom-panel tab | Measurements |
| `commands` | Palette commands + menu entries | "Convert DICOM…" |
| `columns` | Metadata layers (ADR-0020) | phase, organ match, labeling columns |
| `packs` | Study pack: label map, phases, organ profile, radiomics profile (ADR-0019) | `ccrcc` |

## Manifest (`plugin.json`)

```jsonc
{ "plugin": 1, "id": "dicom",            // = folder name, [a-z][a-z0-9_-]*
  "version": "1.0.0", "title": "DICOM converter", "description": "…", "icon": "file-binary",   // codicon
  "scope": "workspace",                   // workspace | project
  "contributes": { "tasks": ["dicom.convert"], "commands": ["tasks.convertDicom"] },   // ids per point
  "requires": { "core": ">=3.0", "plugins": [], "capabilities": ["derived_root"] },
  "pending": false,                       // PLG-09
  "hidden": false }                       // CI plugins: tasks load, the Library does not list it
```

- Loading: `app/plugins/registry.py` reads `{BUILTIN_PLUGINS_ROOT}/*/plugin.json`; unknown keys, an id that differs from its folder, an unknown capability or a missing required plugin make it invalid (listed in API-49 `invalid`). Backend-less plugins (curation, radiomics, dashboard) keep their code in `app/` and only declare themselves here.
- Capabilities → status (first unmet wins, PLG-06): `derived_root` → `needs_derived_root` (no `ALLOWED_DERIVED_ROOTS`); `runner` → `needs_runner` (an external task with no fresh runner); `segmentation` → `needs_segmentation` (API-49 `?project=` given and no item has a mask); `event_store`, `analysis_table` are informative. API status values are snake_case (`needs_runner`, …).
- Settings (PLG-10, ADR-0071): `contributes.configuration` is a JSON-Schema subset, `{type: "object", properties: {key: {type: string | number | integer | boolean, title, description, default, enum, minimum, maximum}}}`; any other key makes the plugin invalid. Values are project settings in `project.json` `plugin_settings[plugin_id]`, checked against the schema on PATCH (API-03); a key that names a setting of one of the plugin's tasks is that task form's starting value in the project. `disabled_plugins` switches an extension off in one project (a plugin with tasks or its own routes; never curation, labeling or a study pack): its tasks answer `plugin-disabled` (409), its project routes 404, and the frontend hides what it registered. Nothing is deleted.
- Task ownership (TSK-01): every task id is contributed by one plugin (`TaskInfo.plugin`); a `PLUGINS_ROOT` manifest whose id no `plugin.json` contributes is invalid.
- Frontend: `frontend/src/plugins/host.ts` (`FrontendPlugin {id, activate(ctx), open?}`); `plugins/index.ts` lists the shipped ones and bootstrap activates them all (PLG-04). `open` is the Library's Open; a plugin without one (pending) cannot be opened.

## Catalog (v3)

| Plugin | Contributes | Scope | Requires | Status |
|---|---|---|---|---|
| DICOM converter (`dicom`) | overlay, task `dicom.convert` | workspace | derived root | shipped |
| Metadata analyzers (`analyzers`): phase, organ target, readiness | tasks, `columns` | project (phase chained by the converter) | metadata rows | shipped |
| Curation & QC (`curation`) | view, inspector, queue editor, commands | project | event store | shipped |
| Labeling table (`labeling`) | view, editor, columns | project | event store | shipped |
| Radiomics (`radiomics`) | view, editor, task | project | segmentation set | shipped |
| Dashboard & analysis (`dashboard`) | editor, panels | project | a features run | shipped |
| Study packs `ccrcc`, `generic-ct`, `ct-phases` | pack | project | — | shipped |
| `segment.threshold` (`threshold`, `hidden`) | task (test only, hidden from the Library) | project | runner | done (CI) |
| nnU-Net segmentation (`nnunet`) | task (external) | project | derived root, runner, GPU | **shipped** (P7e; ADR-0032) |
| Tumor regions (`regions`) | task `regions.derive` in the generic task tab (RAD-15) | project | derived root, segmentation set | shipped (ADR-0059) |
| VOI extractor (`voi`) | task `voi.extract` with its settings form, review step and run results in the task tab (VOI.md) | project | derived root, segmentation set | shipped (v3.2.0, ADR-0050) |
