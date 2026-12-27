# ADR-0082 The case header navigates; phase is a review task in the Inspector
Status: Accepted (owner request 2026-12-26, choices 2026-12-27) · Date: 2026-12-27
Supersedes: ADR-0026 §1 and ADR-0055 only for where the phase control sits (the case/scan header); retires PHS-10
Amends: ADR-0057 §6 ("no API changes"): the server lists a case's scans in the order of its §2

**Context.** The case header mixed two jobs. Its scan button carried the phase, a "Set phase" drop-down with its history sat next to it, and the case itself had no previous / next unless it came from a list. A case also opened on the scan the project's `phase_priority` ranked first. That made moving between scans depend on the phase. Phase is one thing a reviewer decides about a scan, like its QC status. `Alt+↓/↑` also did nothing until the Explorer had been shown, because the order was a by-product of its view.

**Decision.**
1. **The case header navigates and shows status.** It has a case navigator (previous, next, then the case id with its position) and a scan navigator of the same shape. The arrows stand together, so stepping never moves them. The scan button names the scan, never its phase; the scan list shows the phase last, as a read-only badge. Both are compact: no visible "Case" and "Scan" labels, positions as "2/49"; tooltips say them in words.
2. **The phase control moves to the Inspector's Curation section**, above the decision controls, for the scan on screen. The control (ADR-0055), its single write, Undo, "Accept guess", "was …" and history are unchanged. Phase and Decision are a checklist: each heading carries a mark that says whether that task is done for the item on screen (PHS-01, CUR-08).
3. **Phase stays native** (ADR-0026 §1–2): its own events and API, not a curation decision, and still set by the palette commands. The curation form only shows the control.
4. **A case opens on the scan last viewed in it**, else on its first active full scan. The memory is per browser, so the tab writes the scan into its link at once: a link copied from an open case names its scan and does not depend on what its reader viewed before. (A link or tab from 3.10.0 or earlier may name none; it then follows this same rule, so it can open on another scan than it did.) The case thumbnail shows that same scan. The server names the first scan when it loads the index, so existing projects need no new import; `phase_priority` is left with the analysis unit only.
   It also lists a case's scans in reading order (ADR-0057 §2), so the browser only adds the exam and series headings, and the Explorer, the case header, the data browser, the keys and the first scan agree. (The Cohort grid keeps its scan-number order.)
5. **One case order.** The header, the keys and "Next unreviewed" share the Explorer's filtered list, derived from the cohort and not from a mounted view.

**Consequences.**
- \+ Navigation looks and works the same for cases and scans, with mouse and keys, from any entry point.
- \+ Every review write is in one place.
- − Setting the phase needs the Inspector open on Curation, or the palette.
- − A view-only link reads the phase in Info, not in the header.

**Rejected.** The order computed in the browser and again in the server for the first scan (the two disagreed for named scans and for scans left out at conversion). Arrows on both sides of the name (the right one moves with the width of the name). A thumbnail by phase priority (it showed another scan than the one that opens). A Phase section of its own in the rail (one drop-down behind one more icon). A phase chip kept in the header (still reads as part of the scan's name). Every scan of the case with its own drop-down (long for cases with many scans). Opening on the same scan number as the previous case (scan numbers do not match across cases).

**Doc updates:** `domain/PHASE.md` (PHS-01, PHS-10, §Implementation), `domain/CURATION.md` (CUR-08), `backend/API.md` (API-21), `frontend/VIEWER.md` (VW-11, VW-15), `frontend/UI_SHELL.md`, the ADR-0026, ADR-0055 and ADR-0057 status lines, `adr/README.md`.
