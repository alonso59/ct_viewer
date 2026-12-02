"""Browser request guard: refuse a forged Host and writes sent by another origin.

A page on another site, or on another port of this host, can send simple cross-origin POSTs
without the browser asking first; loopback binding does not stop it. A Host outside the allowlist
is how DNS rebinding reaches a loopback server. Clients that are not browsers send neither
`Sec-Fetch-Site` nor `Origin`, so local scripts keep working.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from urllib.parse import urlsplit

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import PROBLEM_MEDIA_TYPE, SLUGS

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
# Everything the app loads is its own: no inline or remote scripts. Inline styles are allowed:
# menus and dialogs add a style element to lock page scrolling, and a style cannot run code.
# Decoders compile WebAssembly embedded as data: URLs; viewer snapshots and downloads are data:
# and blob: URLs; no site frames the app (clickjacking).
CONTENT_SECURITY_POLICY = "; ".join([
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
])  # fmt: skip
LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
WILDCARD_BINDS = {"", "0.0.0.0", "::"}


def hostname(netloc: str) -> str:
    """`[::1]:5180` → `::1`; port-agnostic so forwarded ports keep working."""
    try:
        return (urlsplit(f"//{netloc}").hostname or "").lower()
    except ValueError:
        return ""


def _configured_name(value: str) -> str:
    """`http://lab:5180/x`, `lab:5180` and `lab` all name `lab`; a bare IPv6 bind stays whole."""
    value = value.strip()
    if "://" in value:
        return hostname(urlsplit(value).netloc)
    if value.count(":") > 1 and not value.startswith("["):
        return value.lower()
    return hostname(value)


def allowed_hosts(bind: str, public_base_url: str, extra: Iterable[str]) -> frozenset[str]:
    names = set(LOOPBACK_HOSTS)
    if bind not in WILDCARD_BINDS:
        names.add(_configured_name(bind))
    names.update(_configured_name(value) for value in [public_base_url, *extra])
    names.discard("")
    return frozenset(names)


def _cross_origin(headers: Headers) -> bool:
    site = headers.get("sec-fetch-site")
    if site is not None:
        return site not in {"same-origin", "none"}
    origin = headers.get("origin")
    return origin is not None and urlsplit(origin).netloc.lower() != headers.get("host", "").lower()


async def _problem(send: Send, slug: str, detail: str) -> None:
    status, title = SLUGS[slug]
    body = json.dumps(
        {"type": f"/problems/{slug}", "title": title, "status": status, "detail": detail}
    ).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", PROBLEM_MEDIA_TYPE.encode()),
                (b"content-length", str(len(body)).encode()),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


class SameOriginGuard:
    def __init__(self, app: ASGIApp, hosts: frozenset[str]) -> None:
        self.app = app
        self.hosts = hosts

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        if hostname(headers.get("host", "")) not in self.hosts:
            await _problem(
                send,
                "host-not-allowed",
                "Open the app through a configured address (PUBLIC_BASE_URL or ALLOWED_HOSTS)",
            )
            return
        if scope["method"] not in SAFE_METHODS and _cross_origin(headers):
            await _problem(
                send,
                "cross-origin-request",
                "Changes are accepted only from pages served by this app",
            )
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                response = MutableHeaders(scope=message)
                response.setdefault("X-Content-Type-Options", "nosniff")
                response.setdefault("Referrer-Policy", "same-origin")
                response.setdefault("Content-Security-Policy", CONTENT_SECURITY_POLICY)
            await send(message)

        await self.app(scope, receive, send_with_headers)
