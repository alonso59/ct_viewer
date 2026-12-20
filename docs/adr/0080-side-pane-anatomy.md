# ADR-0080 Side pane anatomy and the Inspector section rail
Status: Accepted (owner 2026-12-17) · Date: 2026-12-17
Refines: ADR-0010 and ADR-0078 · Supersedes: ADR-0038 §5 (collapsible Inspector sections); the one Layout menu (ADR-0028 §1) stays and keeps its Inspector item and shortcut

**Context.** An audit of the side bar and the Inspector in the production app (1440 × 900 and 1280 × 720) found that the panes lose information and look different in every view. The Inspector stacks its six sections in one scroll that is 3913 px tall in a 788 px window; Curation alone is 2294 px, so Layers, W/L and Info sit three screens down. A change of editor type unmounts every section and drops Comments drafts. Switching side-bar views unmounts the old view, so the Explorer scroll, filter text and drafts are lost, and a group always reopens on its first tab. Sizes clamp to fixed limits, not to the window: at 1280 px the viewer gets 610 px. Sizes are stored per project, so each new project opens at the defaults. Inside the panes there are four hand-made collapse toggles, five header styles, three card styles, padding chosen per view and nested scroll areas. Loading shows blank Suspense fallbacks or "Loading…" text that shifts the layout when rows arrive. On 2026-12-17 the owner chose among the alternatives below.

**Decision.**
1. **Inspector section rail.** A vertical icon strip on the Inspector's outer (right) edge picks one section at a time. The active section is remembered per editor type per project. The Inspector is open or rail-only: `Ctrl/Cmd+Alt+B`, the Layout menu, a click on the active icon, a sash snap and the narrow-window collapse (3) go to rail-only. It is fully hidden only when no section applies to the active tab. Curation's comment history is truncated (UI-13).
2. **Sizes are global.** Side bar width, Inspector width and panel height are kept per browser. Visibility, the active view, the last tab per activity-bar group, the active Inspector section per editor type and open tabs stay per project.
3. **Narrow windows.** The editor area keeps at least 560 px (`MIN_EDITOR`). Below that the Inspector collapses to its rail first, then the side bar hides. This is transient and never saved: the user's saved choice is kept, the panes come back when the window widens, and one polite announcement says so. Sizes re-clamp whenever the window resizes.
4. **Sash as a WAI-ARIA window splitter**, with keyboard steps, default restore and snap-to-hidden/rail by drag (UI-13).
5. **Nothing is lost on a switch.** Side-bar views mount on first visit, then stay mounted with their effects paused, and their scroll position is restored. Inspector sections mount on first show and stay mounted across section switches, editor-type changes and rail-only, so drafts survive. Which view state persists and the tablist keys: UI-13.
6. **One pane anatomy.** The side bar, Inspector and panel share one set of pane parts instead of per-view headers, toggles, cards, padding and scroll areas (UI_SHELL §Implementation notes).
7. **Skeletons** replace blank fallbacks and "Loading…" text on a first load only, at real row heights, never over data during a refetch (UI-13).

**Consequences.**
- \+ Every Inspector section is one click away, and the Inspector is never taller than its one section.
- \+ Scroll, filters and drafts survive view, section and tab switches; a new project opens at the user's sizes.
- \+ The viewer keeps a usable width on small screens without the user's layout being rewritten.
- \+ One set of pane parts replaces per-view headers, toggles, cards and inline padding.
- − Rail-only still costs a rail width from the editor area, and two sections cannot be read side by side.
- − Kept-alive views and sections hold their DOM and memory.
- − The stored `inspectorCollapsed` is dropped (old collapsed sections are not carried over); per-project sizes migrate once from the current project.
- − E2E specs that open Inspector sections change to the rail.

**Rejected.** An accordion with sticky headers and summaries (still one long scroll, and a large section pushes the rest away). Pinned sections plus a stack (two modes to learn and store, and the height problem returns once several are pinned). Sizes per project (every new project opens at the defaults). Shrink-only on narrow windows (the viewer still falls below a usable width). An overlay Inspector when narrow (covers the image being read). Spinners instead of skeletons (the layout still jumps when rows arrive).

**Doc updates:** `frontend/UI_SHELL.md` (§Layout, §Left pane views Curation row, UI-01, UI-13, §Implementation notes "Pane anatomy"), `ops/TESTING.md` (`segmentation-lifecycle` row), the ADR-0038 status line, `adr/README.md`.
