"""Shared fixtures. Synthetic data: `make fixtures` → .fixtures/synthetic (TST-11)."""

from __future__ import annotations

import asyncio
import builtins
import io
import os
import pathlib
import shutil
import socket
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
import uvicorn
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tools.make_fixtures import DATASET, generate

REPO = Path(__file__).resolve().parents[2]
SYNTHETIC = REPO / ".fixtures" / "synthetic"
pytest_plugins = ["tools.pytest_gate"]
# TestClient sends `Host: testserver`; production accepts only configured names.
os.environ["ALLOWED_HOSTS"] = ",".join(filter(None, [os.getenv("ALLOWED_HOSTS"), "testserver"]))


@pytest.fixture(scope="session")
def fixtures_src(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Pristine generated fixtures (session-scoped; never mutate: copy with `fixtures_copy`)."""
    out = tmp_path_factory.mktemp("fx") / "synthetic"
    generate(out)
    return out


@pytest.fixture
def fixtures_copy(fixtures_src: Path, tmp_path: Path) -> Path:
    """A per-test mutable copy of the synthetic fixtures; data root is `<copy>/Dataset900`."""
    dst = tmp_path / "synthetic"
    shutil.copytree(fixtures_src, dst)
    return dst


@pytest.fixture
def data_root(fixtures_copy: Path) -> Path:
    return fixtures_copy / DATASET


def make_settings(
    tmp_path: Path,
    allowed: list[Path] | None = None,
    derived: Path | None = None,
    **overrides: Any,
) -> Settings:
    return Settings(
        workspace_root=tmp_path / "workspace",
        allowed_data_roots=":".join(str(p.resolve()) for p in (allowed or [])),
        allowed_derived_roots=str(derived.resolve()) if derived else "",
        job_workers=2,
        _env_file=None,  # type: ignore[call-arg]
        **overrides,
    )


_WRITE_FLAGS = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND


def forbid_source_writes(
    monkeypatch: pytest.MonkeyPatch, root: Path, violations: list[str] | None = None
) -> list[str]:
    """Fail any write-mode open of a path under `root` (BE-03, R1); returns seen read paths.

    With `violations`, writes are appended there instead of raising, for code (workers) that
    would swallow the AssertionError.
    """
    real_root = Path(os.path.realpath(root))
    seen: list[str] = []

    def under(p: Any) -> bool:
        if isinstance(p, int):
            return False
        rp = Path(os.path.realpath(os.fspath(p)))
        return rp == real_root or real_root in rp.parents

    def violation(msg: str) -> None:
        if violations is None:
            raise AssertionError(msg)
        violations.append(msg)

    def check_mode(p: Any, mode: str) -> None:
        if under(p):
            if any(c in mode for c in "wax+"):
                violation(f"write-mode open of source file: {p} ({mode})")
            seen.append(os.fspath(p))

    orig_open = builtins.open
    orig_path_open = pathlib.Path.open
    orig_os_open = os.open

    def g_open(file: Any, mode: str = "r", *a: Any, **k: Any) -> Any:
        check_mode(file, mode)
        return orig_open(file, mode, *a, **k)

    def g_path_open(self: Path, mode: str = "r", *a: Any, **k: Any) -> Any:
        check_mode(self, mode)
        return orig_path_open(self, mode, *a, **k)

    def g_os_open(path: Any, flags: int, *a: Any, **k: Any) -> int:
        if under(path) and flags & _WRITE_FLAGS:
            violation(f"write-mode os.open of source file: {path}")
        return orig_os_open(path, flags, *a, **k)

    monkeypatch.setattr(builtins, "open", g_open)
    monkeypatch.setattr(io, "open", g_open)
    monkeypatch.setattr(pathlib.Path, "open", g_path_open)
    monkeypatch.setattr(os, "open", g_os_open)
    return seen


def poll(pred: Any, timeout: float = 30.0) -> None:
    end = time.monotonic() + timeout
    while not pred():
        assert time.monotonic() < end, "timed out"
        time.sleep(0.05)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


@contextmanager
def serve_app(
    app: Any, **config: Any
) -> Iterator[tuple[uvicorn.Server, int, asyncio.AbstractEventLoop]]:
    """Serve `app` with uvicorn on a free local port in a thread; stop it on exit."""
    port = free_port()
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", **config)
    )
    box: dict[str, asyncio.AbstractEventLoop] = {}

    async def serve() -> None:
        box["loop"] = asyncio.get_running_loop()
        await server.serve()

    thread = threading.Thread(target=lambda: asyncio.run(serve()), daemon=True)
    thread.start()
    try:
        deadline = time.monotonic() + 10
        while not server.started:
            assert time.monotonic() < deadline and thread.is_alive(), "server did not start"
            time.sleep(0.02)
        yield server, port, box["loop"]
    finally:
        server.should_exit = True
        thread.join(15)
    assert not thread.is_alive(), "server did not shut down"


@pytest.fixture
def settings(tmp_path: Path, fixtures_copy: Path) -> Settings:
    """Workspace in tmp; ALLOWED_DATA_ROOTS = the fixture data root only (so `outside/` is out)."""
    return make_settings(tmp_path, [fixtures_copy / DATASET])


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings, inline_jobs=True)
    with TestClient(app) as c:
        yield c
