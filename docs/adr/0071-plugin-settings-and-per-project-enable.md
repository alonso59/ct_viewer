# ADR-0071 Plugin settings from the manifest, extension details and a per-project switch
Status: Accepted (owner decision W4-SET "full", 2026-11-30) · Date: 2026-11-30
Extends: ADR-0067 §2 (core and extensions), PLG-10 (raised from C to M).

## Context

Plugin settings are bespoke today: the DICOM overlay re-implements a form its `task.json` already describes, radiomics redirects to its own editor, and the Plugin Library offers only *Open*. Every installed plugin is active in every project. VS Code and napari render plugin settings from a JSON-Schema block in the manifest. The owner chose the full option of the UX audit §4.6: a Settings editor with one section per plugin, an extension details page, and a per-project switch.

## Decision

1. **Manifest.** A plugin may declare `contributes.configuration`, a JSON-Schema subset: an object whose properties have `type` (`string`, `number`, `integer`, `boolean`), optional `enum`, `minimum`, `maximum`, `default`, `title` and `description`. Anything else in the block is refused when the plugin loads (PLG-12 reports it); the plugin stays available without settings.
2. **Scope and storage.** Plugin settings are project settings: `project.json` gains `plugin_settings: {plugin_id: {key: value}}`, validated against the loaded schema on write (`validation` problem otherwise) and read with the schema's defaults filled in. There are no workspace-scoped plugin settings in this decision.
3. **Per-project switch.** `project.json` gains `disabled_plugins: [plugin_id]`. Core plugins (curation, labeling; ADR-0067 §2, W2-G) cannot be disabled. For a disabled plugin in that project the backend refuses its tasks (`plugin-disabled`, 409) and its extension-owned routes answer 404 as when it is absent (PLG-13); the frontend hides the contributions it registered. Disabling deletes nothing: runs, tables and settings stay and come back when it is enabled again.
4. **Settings editor.** A full settings tab with a left navigation: Workspace (the current appearance, reviewer and keybinding settings), Project, and one section per plugin with a configuration block, rendered by the existing schema form. Search, a "modified" marker and reset to the default.
5. **Extension details.** The Plugin Library opens a details tab per plugin: description, version, contributions (tasks, views, editors, commands), status and requirements, the per-project switch, and its settings section.

## Consequences

- Both fields are additive and optional. A release before this one ignores them when it reads the project and drops them when it writes the project file; a rollback loses plugin settings and switches written since, never data. The format corpus check (TST-27) records this.
- The frontend registry records which plugin registered each contribution, so the switch can hide them; the P5 manifest test already compares them per plugin.
- No third-party plugin is introduced; the switch applies to first-party plugins only (ADR-0067 §5).
