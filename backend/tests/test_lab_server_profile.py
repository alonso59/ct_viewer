"""OPS-26: serving other machines is a chosen profile. A non-loopback bind starts only with
DEPLOYMENT_PROFILE=lab-server, which then serves by its PUBLIC_BASE_URL name and still refuses
names it does not know."""

from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.main import create_app

REPO = Path(__file__).resolve().parents[2]


def settings(tmp_path: Path, **values: Any) -> Settings:
    return Settings(workspace_root=tmp_path / "workspace", _env_file=None, **values)  # type: ignore[call-arg]


@pytest.mark.parametrize("host", ["0.0.0.0", "::", "192.0.2.10", "labserver"])
def test_a_shared_bind_without_the_profile_is_refused(tmp_path: Path, host: str) -> None:
    with pytest.raises(ValidationError, match="DEPLOYMENT_PROFILE=lab-server"):
        settings(tmp_path, host=host)


@pytest.mark.parametrize("host", ["127.0.0.1", "127.0.0.2", "::1", "localhost"])
def test_loopback_binds_need_no_profile(tmp_path: Path, host: str) -> None:
    assert settings(tmp_path, host=host).deployment_profile == "local"


def test_the_image_and_a_scheduler_job_keep_their_own_protection(tmp_path: Path) -> None:
    roots = str(tmp_path / "data")
    assert settings(tmp_path, host="0.0.0.0", container_mode=True, allowed_data_roots=roots)
    assert settings(tmp_path, host="0.0.0.0", session_credential_file=tmp_path / "code")


def test_the_profile_needs_the_name_people_open(tmp_path: Path) -> None:
    with pytest.raises(ValidationError, match="PUBLIC_BASE_URL"):
        settings(tmp_path, host="0.0.0.0", deployment_profile="lab-server")


@pytest.fixture
def lab(tmp_path: Path) -> Iterator[TestClient]:
    cfg = settings(
        tmp_path,
        host="0.0.0.0",
        deployment_profile="lab-server",
        public_base_url="http://labserver:5180",
    )
    with TestClient(create_app(cfg, inline_jobs=True)) as client:
        yield client


def test_the_profile_serves_by_the_server_name_and_refuses_others(lab: TestClient) -> None:
    assert lab.get("/api/v1/health", headers={"host": "labserver:5180"}).status_code == 200
    refused = lab.get("/api/v1/health", headers={"host": "otherserver:5180"})
    assert refused.status_code == 400
    assert refused.json()["type"] == "/problems/host-not-allowed"
    by_name = {"host": "labserver:5180", "origin": "http://labserver:5180"}
    created = lab.post("/api/v1/projects", json={"name": "shared"}, headers=by_name)
    assert created.status_code == 201, created.text  # no accounts: whoever reaches it can write


def test_the_production_entry_point_refuses_an_unprofiled_shared_bind(tmp_path: Path) -> None:
    data = tmp_path / "data"
    data.mkdir()
    env = {
        **os.environ,
        "PYTHONPATH": f"{REPO / 'backend'}:{REPO}",
        "WORKSPACE_ROOT": str(tmp_path / "workspace"),
        "ALLOWED_DATA_ROOTS": str(data),
        "CONTAINER_MODE": "0",
        "HOST": "0.0.0.0",
        "PORT": "65001",  # never bound: a missing refusal would serve until the timeout
    }
    env.pop("DEPLOYMENT_PROFILE", None)
    done = subprocess.run(
        [sys.executable, str(REPO / "scripts" / "container_app.py")],
        env=env,
        cwd=tmp_path,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert done.returncode != 0
    assert "refusing to start: non-loopback-bind" in done.stderr
