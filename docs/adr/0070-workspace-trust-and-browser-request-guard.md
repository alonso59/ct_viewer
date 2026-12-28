# ADR-0070 Workspace trust profiles and a browser request guard

Status: Accepted (direction and the Wave 0 controls, owner 2026-11-29; §6 amended by ADR-0081 and ADR-0084) · Date: 2026-11-29
Amends: ADR-0004 (its accepted risk did not cover browser attacks; R2 unchanged). Reconciles assessment candidate C5.

**Context.** Verified in the assessment: any Host header was accepted, and a cross-origin page imported a project bundle through a simple POST (RB2); a native install started with unrestricted path access because the refusal ran only in container mode (RB3); a GPU-sandboxed process escaped through the user D-Bus and `systemd-run --user` (RB9); unsupervised tasks inherited the runner's full environment (S6). Loopback binding is not a boundary against other local users or against pages in the user's own browser.

**Decision.**
1. Trust is described per deployment profile (PLATFORM.md §Security profiles): local single user, collaborative laboratory server, HPC, imported project, future third-party extension. Each lists what is enforced and what is only advisory; documents never present advisory isolation as enforced.
2. A browser request guard (NFR-19) refuses a Host outside loopback, a non-wildcard `HOST`, the `PUBLIC_BASE_URL` host and `ALLOWED_HOSTS`, and refuses unsafe methods a browser marks as cross-origin (`Sec-Fetch-Site`, else `Origin`). Reads stay open so share and view links work. `nosniff` and a same-origin referrer policy are set. `frame-ancestors` and CSP wait for the VS Code Simple Browser check (owner decision D16).
3. The production entry point refuses an empty `ALLOWED_DATA_ROOTS` in every mode; only the development server may run unrestricted.
4. Access tokens (view links, a future instance secret) are not authorization. No accounts (R2) remain; a peer-UID check or instance secret needs its own decision before any non-loopback bind is supported.
5. The GPU sandbox is a guard against mistakes in trusted code, not containment of hostile code; first-party extensions only until M3 (ADR-0067 §5).
6. No patient-level images, metadata or identifiable records go to external AI services; agent payloads follow ADR-0048 §2.

**Consequences.** A server reached by a LAN name must list it in `PUBLIC_BASE_URL` or `ALLOWED_HOSTS`. Remaining items (root containing its own workspace, dot-directory rule, D-Bus reachability, the runner's environment passed to unsupervised tasks, view-link sensitive exports, peer-UID checks) are tracked in PLATFORM.md §Security profiles and §Traceability with their blocking status.

**Rejected alternatives.** Per-route CSRF checks (38 routes, easy to miss one). Accounts or passwords (R2). A default-on root gate that refuses production's current configuration without the owner's root list (D6).
