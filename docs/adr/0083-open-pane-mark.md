# ADR-0083 An accent mark on the open pane
Status: Accepted (owner request 2026-12-26, weight 2026-12-27) · Date: 2026-12-27
Amends: ADR-0078 §2 ("no edge bar") and its rejection of coloured rail indicators; ADR-0023's "blue only for live interaction", for this mark only

**Context.** A tinted tile (ADR-0078 §2) marks the active icon of the activity bar and of the Inspector rail. Both bars are dark and the tint is faint, so it is hard to see at a glance which pane is open. The owner asked for an accent detail such as a brace.

**Decision.** The active icon of a bar whose pane is open is drawn in `--accent` and carries a brace in the same colour on the edge that faces the pane, as tall as the tile and drawn bold (3.5 px), on both bars, mirrored on the right. Icon and brace read as one mark. The tile stays. With the pane closed (side bar hidden, Inspector rail-only) there is neither, so it says "open", not "last used". It is decoration: `aria-current` and `aria-selected` carry the state.

**Consequences.**
- \+ The open pane reads at a glance and is tied to its icon by shape, not by colour alone.
- − One more accent on a neutral shell; nothing else gets one without a new decision.

**Rejected.** A brace beside a neutral icon (the two read as separate things). A solid arrow. A straight edge bar (the VS Code signal ADR-0078 removed). A stronger tile tint (competes with the hover and selected rows).

**Doc updates:** `frontend/UI_SHELL.md` (§Implementation notes "Islands"), the ADR-0078 status line, `adr/README.md`.
