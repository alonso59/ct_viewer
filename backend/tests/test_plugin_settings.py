"""PLG-10 (ADR-0071): plugin settings fit the manifest's schema; extensions switch off per project."""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from tests.test_contract import assert_problem
from tests.test_projects_api import patch_project

API = "/api/v1"
RESULTS = API + "/plugins/voi/projects/{}/runs/01JNOTARUN0000000000000000/results"


def project(client: TestClient) -> str:
    return str(client.post(f"{API}/projects", json={"name": "Plugins"}).json()["project_id"])


def test_settings_are_checked_against_the_plugin_schema(client: TestClient) -> None:
    pid = project(client)
    settings = {"voi": {"region": "liver", "resample_mm": 0.5}}
    ok = patch_project(client, pid, {"plugin_settings": settings})
    assert ok.status_code == 200, ok.text
    assert ok.json()["plugin_settings"] == settings
    bad: list[dict[str, Any]] = [
        {"voi": {"region": "elbow"}},
        {"voi": {"resample_mm": 20}},
        {"voi": {"resample_mm": "1"}},
        {"voi": {"skip_existing": 1}},
        {"voi": {"unknown": 1}},
        {"curation": {"x": 1}},
    ]
    for wrong in bad:
        assert_problem(patch_project(client, pid, {"plugin_settings": wrong}), "validation")


def test_an_extension_switched_off_refuses_its_tasks_and_routes_here_only(
    client: TestClient,
) -> None:
    pid, other = project(client), project(client)
    for core in (["curation"], ["labeling"], ["ccrcc"]):
        assert_problem(patch_project(client, pid, {"disabled_plugins": core}), "validation")
    assert patch_project(client, pid, {"disabled_plugins": ["voi"]}).status_code == 200
    started = client.post(f"{API}/projects/{pid}/task-runs", json={"task_id": "voi.extract"})
    assert_problem(started, "plugin-disabled")
    off = client.get(RESULTS.format(pid))
    assert off.status_code == 404 and "switched off" in off.json()["detail"]
    assert "switched off" not in client.get(RESULTS.format(other)).json().get("detail", "")
    assert patch_project(client, pid, {"disabled_plugins": []}).status_code == 200
    assert "switched off" not in client.get(RESULTS.format(pid)).json().get("detail", "")
