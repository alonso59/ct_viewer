# ADR-0073 Content Security Policy and framing
Status: Accepted (owner decisions D16 and W5-CSP "enforce", 2026-11-30) · Date: 2026-11-30
Extends: ADR-0070 (browser request guard), which left framing and CSP for later.

## Context

The app already refuses forged hosts and cross-origin writes (NFR-19). A page that frames it could still trick a user into clicking (clickjacking), and nothing limits what the page itself may load if a dependency were ever compromised. R5 forbids CDNs and remote calls, so everything the app needs is its own.

A characterization of the production build found no inline scripts, workers, `eval` or remote fonts. Three things need explicit room: the compression decoders compile WebAssembly embedded as `data:` URLs, the viewer and dashboards create `data:` and `blob:` images, and downloads use `blob:` URLs.

## Decision

1. Every response carries `Content-Security-Policy`:
   - `default-src 'self'`;
   - `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self'`;
   - `img-src 'self' data: blob:`, `font-src 'self' data:`, `connect-src 'self' data: blob:`, `worker-src 'self' blob:`;
   - `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`;
   - `frame-ancestors 'none'`.
2. The policy is enforced, not report-only.
3. The browser suite can run on the production build served by the API (`E2E_BUILD=1`), which CI uses. A spec records every `securitypolicyviolation` and fails on any.

## Consequences

- No other site can show the app in a frame. VS Code's Simple Browser panel does show it (checked by the owner on 2026-11-30), as does a browser tab opened from VS Code's forwarded-port link (R7).
- A new dependency that needs another source fails the browser suite until this policy names it.
- The development server serves no policy, since its hot reload uses inline scripts. Only the build is checked.
