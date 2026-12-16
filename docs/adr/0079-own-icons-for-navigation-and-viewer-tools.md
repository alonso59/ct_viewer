# ADR-0079 Own icons for navigation and viewer tools
Status: Accepted (owner 2026-12-16) · Date: 2026-12-16
Amends: ADR-0008 and ADR-0010 (the icon choice) · Takes up: the icon redraw ADR-0023 deferred · Refines: ADR-0078

**Context.** After Islands (ADR-0078) the shell's shapes and type are its own, but the icons people look at most are still codicons: the activity bar, the side-bar view tabs, the viewer toolbar and the title bar. Codicons are the strongest remaining VS Code signal, and they show generic office metaphors (documents, a flask, a gear, a camera) where the workbench has radiology objects. The 13 CT icons (UI-15) already define a drawing grammar of their own. On 2026-12-16 the owner compared the codicons with an own set side by side and chose the own set.

**Decision.**
1. **One own set.** `theme/icons/CtIcon.tsx` holds the CT views and, from now on, the navigation and viewer-tool icons: 25 new drawings (UI-15 lists them).
2. **One grammar.** 16 px grid, `currentColor`, a 1 px stroke on half pixels, square caps, mitred joins, and a 40 % tint for what an action works on (the slice, the mask, the selected case, the filled data).
3. **Radiology objects.** Each icon draws the object the user acts on: a case row for the Explorer, box plots for Results, a dimension line for Distance, a slab for MIP, a tag sheet for the DICOM header.
4. **One icon per feature.** A feature keeps its icon wherever it appears: its view, editor tab, commands and welcome actions.
5. **Codicons stay for generic controls.** Close, chevrons, check, add, trash, warning, copy and similar keep their codicons, and so does an icon whose meaning there is a generic action (a filter box's search, an undo-style revert, a drag handle).

**Consequences.**
- \+ The views and tools read as a radiology instrument, not an editor. No size, keybinding, command or test locator changes.
- \+ New icons are plain SVG paths in one file, checked by the existing codicon-rules test.
- − The activity bar scales icons to `--icon-activity` (24 px), so the 1 px grid line draws at 1.5 px there.
- − Abstract actions (Plugin Library, Reset views, Settings) have less recognisable shapes than their codicons; they keep their tooltips and labels.

**Rejected.** Replacing every codicon (generic controls gain nothing and the set would grow by about 80 drawings). Rounded, filled or duotone styles (they would not match the 13 existing CT icons). An icon font (SVG paths tree-shake and follow `currentColor` without a build step).

**Doc updates:** `frontend/UI_SHELL.md` (UI-15, left-pane view table, Icons rule), `frontend/ARCHITECTURE.md` (stack table), `adr/README.md`, the ADR-0008 and ADR-0010 status lines.
