# ADR-0078 Islands identity
Status: Accepted (owner 2026-12-12; §2 amended by ADR-0083) · Date: 2026-12-14
Supersedes: ADR-0028 §2–3 (the active indicator and the frozen tab and activity-bar geometry); ADR-0023's scope clause, for the shell surfaces, tabs, activity bar and type face only
Refines: ADR-0010

**Context.** ADR-0023 and ADR-0028 removed the literal VS Code signals that did not change any measurement. The workbench still reads as a VS Code copy, because the remaining tells are geometry: flush regions split by 1 px lines, rectangular tabs with dividers and a top bar, a 2 px edge bar on the active activity-bar item, a full-width status bar, a delayed blue sash and solid blue menu selection. Every colour is already a token, so a recolour alone cannot change this. On 2026-12-12 the owner picked the "Islands" direction from an identity picker, unmodified.

**Decision.**
1. **Canvas and islands.** The workbench draws on a canvas (`--bg-canvas`: `#010409` Dark, `#F6F8FA` Light). The side bar, each editor group, the bottom panel and the inspector are islands: the pane colour (`#0D1117` Dark, `#FFFFFF` Light), a `--radius-region` (10 px) corner and a 1 px `--border-muted` edge drawn as a shadow, so no outer size changes. A `--gap-region` (6 px) gutter separates them, and a sash is that gutter. The title bar, the tool bar and the activity bar sit on the canvas without dividers.
2. **Activity bar.** The active view is a rounded tile tinted `--bg-selected` inside the unchanged 48 × 48 item; no edge bar. The badge stays.
3. **Tabs.** Editor, dashboard and panel tabs are pills in the unchanged tab row: no dividers, no indicator bar; the active tab is a raised `--bg-tab-active` chip with a `--border` edge. `--tab-active-indicator` is retired.
4. **Status bar.** A floating rounded strip inset by the gutter, at the unchanged `--h-statusbar` height.
5. **Remaining tells.** The sash hover is neutral (`--border-control`); dragging and keyboard focus stay `--focus`. Menu and palette selection is the tinted `--bg-selected`, not solid blue. Selected list rows get a rounded inset. Firefox scrollbars follow the tokens.
6. **Type.** Inter (UI) and JetBrains Mono (numbers and code), bundled with the app as local variable woff2 files (R5); the `--fs-*` sizes do not change.
7. **Kept.** GitHub Dark and Light colours (ADR-0010), every `--h-*` / `--w-*` size, sentence case, the flat pressed toggle and blue only for live interaction (ADR-0023), the Layout menu (ADR-0028 §1), codicons and the CT icon set.

**Consequences.**
- \+ The shell has its own look while every control, row and bar keeps its size, so no hit area, keybinding or test locator changes.
- \+ One radius scale (`--radius-sm` 4 px, `--radius` 6 px, `--radius-region` 10 px) replaces scattered literals.
- − The gutters take 12–18 px from the editor area at the default size.
- − Two font packages join the build (about 100 KB of woff2 per weight-axis subset, loaded only for the scripts a page uses); they do not count toward the initial JS budget.
- − The contrast test grows: the canvas, status bar and tab surfaces join the text-contrast list.

**Rejected.** A token-only recolour (keeps the VS Code geometry). Coloured tab or rail indicators (ADR-0028 rejected an accent indicator; a tinted tile carries no new colour). Fonts from a CDN (R5). Islands for the title and tool bars (adds height for no reading gain).

**Doc updates:** `frontend/UI_SHELL.md` (Concept, Theme tokens, identity paragraph), `adr/README.md`, ADR-0028 and ADR-0023 status lines, the README and AGENTS product line.
