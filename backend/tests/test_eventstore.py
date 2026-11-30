"""Event store namespaces (PLG-14): only a namespace the event stream announces can be written; an
unknown one is refused before any file exists."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.errors import ValidationProblem
from app.eventstore.store import NAMESPACES, EventStore, namespace_path
from tests.test_api_ingest import ctx_of


def test_known_namespaces_are_the_announced_ones() -> None:
    assert {"curation", "comments", "assignments", "labeling", "phase"} == NAMESPACES


def test_an_unknown_namespace_is_refused_before_any_write(client: TestClient) -> None:
    ctx = ctx_of(client)
    pid = str(client.portal.call(ctx.workspace.create, "ns", "", "CT", []).project_id)  # type: ignore[union-attr]
    store = EventStore(ctx.workspace, ctx.locks, ctx.bus)
    pdir: Path = ctx.workspace.project_dir(pid)
    with pytest.raises(ValidationProblem, match="Unknown event namespace"):
        client.portal.call(store.append, pid, "votes", [{"x": 1}])  # type: ignore[union-attr]
    assert not namespace_path(pdir, "votes").exists()
    assert not (pdir / "events").exists()
    client.portal.call(store.append, pid, "phase", [{"x": 1}])  # type: ignore[union-attr]
    assert namespace_path(pdir, "phase").is_file()
