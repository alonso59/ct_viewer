# ADR-0074 Collaborative laboratory server profile
Status: Accepted (owner decision O-5 reversed to "server", 2026-11-30) · Date: 2026-12-01
Amends: ADR-0070 §4 (a non-loopback bind needed its own decision first).

## Context

ADR-0070 kept the app on loopback: there are no accounts (R2, ADR-0004), so anyone who reaches the port can read and write, and a view link is not authorization. The owner decided that one shared server on a trusted network (a laboratory workstation that colleagues open by name) is a supported M2 mode. Before this, nothing stopped a native release from binding beyond loopback by accident: a non-loopback `HOST` simply served everyone who could reach it.

## Decision

1. A deployment profile, `DEPLOYMENT_PROFILE`: `local` (default) or `lab-server`.
2. Without `lab-server`, the app refuses to start with a non-loopback `HOST`. Two existing protections are exempt: the image binds inside its own container network (CI and local development only, ADR-0051), and a scheduler job serves behind its session code (ADR-0065).
3. `lab-server` requires `PUBLIC_BASE_URL`, the address colleagues open. The browser request guard (NFR-19) accepts that name, loopback and `ALLOWED_HOSTS`, and refuses every other Host name, so DNS rebinding and unexpected names are still refused.
4. Nothing else changes: no accounts, no passwords, reviewer names stay stamps (R2), and data roots are required as in every production start.

## Consequences

- A server that colleagues reach needs two deliberate settings, the profile and its name. A wrong bind fails at start with a message instead of serving.
- Anyone on the network who reaches the port can read and write every project; the profile is for a network whose users are trusted with the data. No TLS is provided.
- A peer-UID check or instance secret is still not built (deferred); the profile does not change that.
- `rw-native.py run --bind node` outside a scheduler job now needs the profile too.
