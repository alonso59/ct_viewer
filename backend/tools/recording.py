"""What the mock recorders share: the recorder, redaction, disposable apps and the merge into
`frontend/src/api/mock/recorded.json`."""

from __future__ import annotations

import json
import re
import tempfile
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, NamedTuple
from urllib.parse import parse_qsl, urlencode, urlsplit

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "frontend" / "src" / "api" / "mock" / "recorded.json"
DEMO_PID = "01JSYNTH900PROJECT00000000"
API = "/api/v1"
# Paging parameters are not part of a recording's key (the replay drops them as well)
PAGING = {"limit", "cursor"}


class Recorder:
    def __init__(self, client: Any, *, preserve_paging: bool = False) -> None:
        self.c = client
        self.log: dict[str, dict[str, Any]] = {}
        self.preserve_paging = preserve_paging

    def call(
        self,
        method: str,
        url: str,
        body: Any = None,
        headers: dict[str, str] | None = None,
        *,
        ok: tuple[int, ...] = (200, 201, 202, 204),
    ) -> Any:
        r = self.c.request(method, url, json=body, headers=headers or {})
        if r.status_code not in ok:
            raise SystemExit(f"record-mock: {method} {url} → {r.status_code} {r.text[:400]}")
        data = r.json() if r.content and "json" in r.headers.get("content-type", "") else None
        parts = urlsplit(url)
        query = urlencode(
            sorted(
                (k, v) for k, v in parse_qsl(parts.query) if self.preserve_paging or k not in PAGING
            )
        )
        key_body = body if method != "GET" else None
        key = f"{method} {parts.path}?{query}#{json.dumps(key_body, sort_keys=True)}"
        # a later call of the same request wins: GETs keep the final state of the scenario
        self.log.pop(key, None)
        self.log[key] = {
            "method": method,
            "path": parts.path,
            "query": query,
            "body": key_body,
            "status": r.status_code,
            "response": data,
        }
        return data

    def get(self, url: str, **k: Any) -> Any:
        sep = "&" if "?" in url else "?"
        return self.call("GET", f"{url}{sep}limit=2000" if k.pop("paged", False) else url, **k)


def wait_jobs(c: Any, pid: str | None = None, timeout: float = 240) -> None:
    deadline = time.monotonic() + timeout
    q = f"?project={pid}" if pid else ""
    idle = 0
    while time.monotonic() < deadline:
        jobs = c.get(f"{API}/jobs{q}").json()
        # twice idle in a row: an index starts its hash and thumbnail jobs as it ends
        idle = idle + 1 if all(j["status"] not in ("queued", "running") for j in jobs) else 0
        if idle == 2:
            return
        time.sleep(0.3)
    raise SystemExit("record-mock: jobs did not finish in time")


def wait_source_operation(c: Any, operation: str) -> dict[str, Any]:
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        state: dict[str, Any] = c.get(f"{API}/source-operations/{operation}").json()
        if state["status"] not in ("queued", "running", "cancelling"):
            return state
        time.sleep(0.05)
    raise SystemExit("record-mock: source operation did not finish")


class Scratch(NamedTuple):
    data: Path
    workspace: Path
    derived: Path
    plugins: Path


@contextmanager
def scratch(prefix: str) -> Iterator[Scratch]:
    """Disposable folders; `derived` and `plugins` exist, `data` is left to the caller."""
    with tempfile.TemporaryDirectory(prefix=prefix) as folder:
        s = Scratch(*(Path(folder) / name for name in Scratch._fields))
        s.derived.mkdir()
        s.plugins.mkdir()
        yield s


def app_client(s: Scratch, **overrides: Any) -> TestClient:
    settings: dict[str, Any] = {
        "workspace_root": s.workspace,
        "allowed_data_roots": str(s.data),
        "allowed_derived_roots": str(s.derived),
        "plugins_root": s.plugins,
        "_env_file": None,
    }
    return TestClient(
        create_app(Settings(**{**settings, **overrides}), inline_jobs=True),
        base_url="http://localhost",
    )


def dump(v: Any) -> str:
    return json.dumps(v, separators=(",", ":"), ensure_ascii=False, sort_keys=True)


def redact(
    text: str,
    pid: str,
    data: Path,
    workspace: Path,
    derived: Path,
    plugins: Path,
    *,
    data_alias: str = "/data",
) -> str:
    builtin = REPO / "plugins"
    pairs = (
        (derived, "/derived"),
        (workspace, "/workspace"),
        (plugins, "/plugins"),
        (builtin, "/app/plugins"),
        (data, data_alias),
    )
    for real, alias in pairs:
        for form in sorted({str(real), str(real.resolve())}, key=len, reverse=True):
            text = text.replace(form, alias)
    text = text.replace(pid, DEMO_PID).replace("http://testserver", "http://localhost")
    left = re.findall(
        r"(?:/Users/|/Volumes/|/home/|/private/|/tmp/|/var/folders/)[^\"]{0,60}", text
    )
    if left:
        raise SystemExit(f"record-mock: absolute host paths left after redaction: {left[:3]}")
    return text


def write(head: dict[str, Any], exchanges: list[dict[str, Any]]) -> None:
    # one exchange per line keeps re-recordings reviewable in a diff
    rows = ",\n".join(dump(e) for e in exchanges)
    OUT.write_text(f'{dump(head)[:-1]},"exchanges":[\n{rows}\n]}}\n', encoding="utf-8")


def merge(additions: list[dict[str, Any]]) -> None:
    """Replace the recorded exchanges that `additions` record again and append the rest."""
    recording = json.loads(OUT.read_text())

    def key(e: dict[str, Any]) -> tuple[str, str, str, str]:
        return e["method"], e["path"], e["query"], dump(e["body"])

    keys = {key(e) for e in additions}
    exchanges = recording.pop("exchanges")
    write(recording, [e for e in exchanges if key(e) not in keys] + additions)
