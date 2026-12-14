# ADR-0075 Inline styles under the Content Security Policy
Status: Accepted (owner decision, 2026-12-02) · Date: 2026-12-02
Amends: ADR-0073 §1 (`style-src`).

## Context

ADR-0073 set `style-src 'self'`. Its characterization loaded pages but opened no menu or dialog. The menu and dialog components lock page scrolling by adding a `<style>` element, and the policy blocked it: every menu or dialog logged a violation. Nothing visible broke, because the lock only stops the page behind from scrolling. The browser spec did not catch it, since it opened neither.

The options were inline styles allowed, a nonce sent with every page and handed to the components, or leaving the violations in place.

## Decision

1. `style-src 'self' 'unsafe-inline'`. Every other directive of ADR-0073 stays.
2. The browser spec of ADR-0073 §3 opens a menu and a dialog, so a blocked style fails it.

## Consequences

- An injected style can change how the page looks. It cannot run code. It cannot load anything either: images, fonts and requests are still limited to the app's own origin.
- Scripts stay strict: no inline script and no remote source.
- A nonce would keep styles strict, but the server would have to rewrite the page on every request and pass the nonce to each component. If that is ever needed, a new ADR replaces this one.
