"""AP-13: HEAD opens projects written by earlier releases
(archive/platform/WAVE-PLANS.md §Wave 1 plan, step 9).

`tests/corpus/<tag>/` holds a workspace each release wrote with `tools/format_corpus.py write`
on the synthetic fixtures (an import, one mask decision, one builtin task run), images left out
and absolute paths replaced by placeholders. The reverse check, the previous release opening
what HEAD writes, runs that tool's `check` under the old release (WAVE1-REPORT.md).
"""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

API = "/api/v1"
CORPUS = Path(__file__).parent / "corpus"
UNBOUND = {"v3.1.4", "v3.5.2", "v3.6.1", "v3.7.1"}  # written before decisions were bound


def opened(tmp_path: Path, tag: str, data_root: Path) -> tuple[TestClient, str]:
    workspace, derived = tmp_path / "workspace", tmp_path / "derived"
    shutil.copytree(CORPUS / tag, workspace)
    derived.mkdir()
    subs = {
        "@DATA_ROOT@": str(data_root),
        "@DERIVED_ROOT@": str(derived),
        "@WORKSPACE@": str(workspace),
    }
    for path in workspace.rglob("*"):
        if path.is_file() and path.suffix in {".json", ".jsonl", ".bak"}:
            text = path.read_text()
            for key, value in subs.items():
                text = text.replace(key, value)
            path.write_text(text)
    settings = Settings(
        workspace_root=workspace,
        allowed_data_roots=str(data_root),
        allowed_derived_roots=str(derived),
        _env_file=None,
    )  # type: ignore[call-arg]
    client = TestClient(create_app(settings, inline_jobs=True))
    [pid] = [p.name for p in (workspace / "projects").iterdir()]
    return client, pid


@pytest.mark.parametrize("tag", sorted(p.name for p in CORPUS.iterdir()))
def test_head_opens_a_project_an_earlier_release_wrote(
    tmp_path: Path, data_root: Path, tag: str
) -> None:
    client, pid = opened(tmp_path, tag, data_root)
    with client:
        assert pid in {p["project_id"] for p in client.get(f"{API}/projects").json()}
        assert client.get(f"{API}/projects/{pid}").status_code == 200
        items = client.get(f"{API}/projects/{pid}/items?limit=2000").json()["items"]
        assert len(items) == 95
        assert client.get(f"{API}/projects/{pid}/curation/state").json()["n_events"] == 1
        report = client.get(f"{API}/projects/{pid}/curation/binding").json()
        if tag in UNBOUND:
            assert report["counts"]["legacy-unverified"] == 1  # no binding is invented for history
            assert report["by_actor"] == {"unrecorded": 1}
        else:
            assert report["counts"]["current"] == 1
            assert report["by_actor"] == {"system": 1}
        [run] = client.get(f"{API}/projects/{pid}/task-runs").json()
        detail = client.get(f"{API}/projects/{pid}/task-runs/{run['run_id']}")
        assert detail.status_code == 200 and detail.json()["status"] == "completed"
