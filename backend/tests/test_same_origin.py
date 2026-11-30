"""NFR-19: a forged Host and cross-origin writes are refused; reads, share links and local
scripts keep working (assessment finding RB2, a verified cross-origin bundle import)."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.core.same_origin import allowed_hosts, hostname
from app.main import create_app


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    settings = Settings(
        workspace_root=tmp_path / "workspace",
        public_base_url="http://lab-server.example:5180",
        allowed_hosts="testserver",
        _env_file=None,
    )  # type: ignore[call-arg]
    with TestClient(create_app(settings, inline_jobs=True)) as c:
        yield c


def test_hostname_is_port_agnostic() -> None:
    assert hostname("localhost:5180") == "localhost"
    assert hostname("[::1]:5180") == "::1"
    assert hostname("Example.ORG") == "example.org"
    assert hostname("[bad") == ""


def test_allowlist_has_loopback_bind_and_public_url_but_never_a_wildcard() -> None:
    hosts = allowed_hosts("0.0.0.0", "https://ws.example:8443/app", ["  extra.example ", ""])
    assert hosts == {"localhost", "127.0.0.1", "::1", "ws.example", "extra.example"}
    assert "node17" in allowed_hosts("node17", "", [])
    # Entries with a scheme, port or path still name their host; a bare IPv6 bind stays whole.
    assert allowed_hosts("2001:db8::5", "lab:8000", ["http://ws2:5180/x", "ws3:5180"]) >= {
        "2001:db8::5",
        "lab",
        "ws2",
        "ws3",
    }


@pytest.mark.parametrize(
    "host", ["attacker.example", "attacker.example:5180", "127.0.0.1.attacker.example", ""]
)
def test_forged_host_is_refused_before_any_route(client: TestClient, host: str) -> None:
    response = client.get("/api/v1/health", headers={"host": host})
    assert response.status_code == 400
    assert response.json()["type"] == "/problems/host-not-allowed"


@pytest.mark.parametrize(
    "host", ["localhost:5180", "127.0.0.1:41234", "[::1]:5180", "lab-server.example"]
)
def test_configured_hosts_are_served_with_safety_headers(client: TestClient, host: str) -> None:
    response = client.get("/api/v1/health", headers={"host": host})
    assert response.status_code == 200
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["referrer-policy"] == "same-origin"
    policy = response.headers["content-security-policy"]
    assert "frame-ancestors 'none'" in policy and "script-src 'self' 'wasm-unsafe-eval'" in policy


@pytest.mark.parametrize(
    "headers",
    [
        {"sec-fetch-site": "cross-site"},
        # Another port of the same host is "same-site", not "same-origin".
        {"sec-fetch-site": "same-site", "origin": "http://localhost:3000"},
        {"origin": "http://attacker.example"},
        {"origin": "http://testserver:9999"},
        {"origin": "null"},
    ],
)
def test_cross_origin_writes_are_refused(client: TestClient, headers: dict[str, str]) -> None:
    response = client.post("/api/v1/projects", json={"name": "csrf"}, headers=headers)
    assert response.status_code == 403
    assert response.json()["type"] == "/problems/cross-origin-request"
    assert client.get("/api/v1/projects").json() == []


@pytest.mark.parametrize(
    "headers",
    [
        {"sec-fetch-site": "same-origin", "origin": "http://testserver"},
        {"origin": "http://testserver"},
        {"origin": "http://TestServer"},
        {},  # local scripts and the agent client send no browser headers
    ],
)
def test_same_origin_and_non_browser_writes_pass(
    client: TestClient, headers: dict[str, str]
) -> None:
    response = client.post("/api/v1/projects", json={"name": "ok"}, headers=headers)
    assert response.status_code == 201, response.text


def test_cross_site_reads_stay_open(client: TestClient) -> None:
    """Share and view links are opened from other sites; reads pass the guard."""
    response = client.get("/api/v1/health", headers={"sec-fetch-site": "cross-site"})
    assert response.status_code == 200
