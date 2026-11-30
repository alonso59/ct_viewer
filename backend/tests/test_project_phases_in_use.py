"""PHS-09: a project lists the phases its index uses, for pickers without a phase vocabulary."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from tests.test_api_ingest import do_import

API = "/api/v1"


def test_the_project_lists_the_phases_its_index_uses(client: TestClient, data_root: Path) -> None:
    pid = client.post(f"{API}/projects", json={"name": "Open"}).json()["project_id"]
    assert client.get(f"{API}/projects/{pid}").json()["phases_in_use"] == []
    do_import(client, pid, data_root)
    items = client.get(f"{API}/projects/{pid}/items", params={"limit": 500}).json()["items"]
    used = sorted({i["phase"]["canonical"] for i in items})
    assert used and client.get(f"{API}/projects/{pid}").json()["phases_in_use"] == used
