"""CUR-23..26 (ADR-0072): comment threads, blind review, assignments and agreement."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.curation.discussion import kappa
from tests.test_api_ingest import API
from tests.test_contract import assert_problem
from tests.test_curation_api import active_with_mask, post, proj  # noqa: F401 (fixture)
from tests.test_projects_api import patch_project

Proj = tuple[str, list[dict[str, Any]]]


def by(name: str) -> dict[str, str]:
    return {"X-Reviewer": name}


def decide(client: TestClient, pid: str, item: str, who: str, status: str = "accepted") -> None:
    r = post(client, pid, {"item_id": item, "target": "seg", "status": status}, by(who))
    assert r.status_code == 201, r.text


def test_threads_reply_resolve_and_reopen(client: TestClient, proj: Proj) -> None:  # noqa: F811
    pid, items = proj
    it = active_with_mask(items)[0]
    url = f"{API}/projects/{pid}/curation"
    anchor = {"plane": "axial", "slice": 12, "mm": [1.0, -2.5, 30.0]}
    body = {
        "case_id": it["case_id"],
        "item_id": it["item_id"],
        "text": "Leak here",
        "anchor": anchor,
    }
    assert_problem(client.post(f"{url}/comments", json=body), "reviewer-required")
    root = client.post(f"{url}/comments", json=body, headers=by("A")).json()
    reply = {"case_id": it["case_id"], "text": "Agreed", "reply_to": root["comment_id"]}
    assert client.post(f"{url}/comments", json=reply, headers=by("B")).status_code == 201
    stray = {**reply, "reply_to": "01JNOTACOMMENT000000000000"}
    assert_problem(client.post(f"{url}/comments", json=stray, headers=by("B")), "validation")
    state = f"{url}/threads/{root['comment_id']}/state"
    assert client.post(state, json={"kind": "resolve"}, headers=by("A")).status_code == 204
    [thread] = client.get(f"{url}/threads", params={"case_id": it["case_id"]}).json()
    assert thread["root"]["anchor"] == anchor and thread["resolved_by"] == "A"
    assert [r["text"] for r in thread["replies"]] == ["Agreed"]
    assert client.post(state, json={"kind": "reopen"}, headers=by("B")).status_code == 204
    assert not client.get(f"{url}/threads", params={"case_id": it["case_id"]}).json()[0]["resolved"]


def test_blind_review_hides_others_until_you_decide(client: TestClient, proj: Proj) -> None:  # noqa: F811
    pid, items = proj
    it = active_with_mask(items)[0]
    url = f"{API}/projects/{pid}/curation"
    assert patch_project(client, pid, {"blind_review": True}).status_code == 200
    decide(client, pid, it["item_id"], "A", "rejected")
    note = {"case_id": it["case_id"], "text": "I rejected it"}
    client.post(f"{url}/comments", json=note, headers=by("A"))

    def seen(who: str) -> tuple[list[str], list[str], list[str]]:
        q = {"case_id": it["case_id"]}
        events = client.get(f"{url}/events", params=q, headers=by(who)).json()["items"]
        rows = client.get(f"{url}/state", params=q, headers=by(who)).json()["items"]
        threads = client.get(f"{url}/threads", params=q, headers=by(who)).json()
        return (
            [e["reviewer"] for e in events],
            [r["reviewer"] for r in rows],
            [t["root"]["reviewer"] for t in threads],
        )

    assert seen("B") == ([], [], [])
    assert seen("A") == (["A"], ["A"], ["A"])
    decide(client, pid, it["item_id"], "B")
    events, rows, threads = seen("B")
    assert sorted(events) == ["A", "B"] and threads == ["A"] and rows == ["B"]


def test_assignments_and_progress(client: TestClient, proj: Proj) -> None:  # noqa: F811
    pid, items = proj
    it = active_with_mask(items)[0]
    cases = sorted({i["case_id"] for i in items})[:2]
    url = f"{API}/projects/{pid}/curation/assignments"
    body = {"reviewer": "A", "case_ids": cases}
    assert_problem(client.post(url, json=body), "reviewer-required")
    assert client.post(url, json=body, headers=by("lead")).json()["cases"] == {"A": cases}
    decide(client, pid, it["item_id"], "A")
    got = client.get(url).json()
    assert got["decided"]["A"] == int(it["case_id"] in cases)
    off = {"reviewer": "A", "case_ids": cases, "kind": "unassign"}
    assert client.post(url, json=off, headers=by("lead")).json()["cases"] == {}


def test_agreement_between_reviewers(client: TestClient, proj: Proj) -> None:  # noqa: F811
    pid, items = proj
    its = [i["item_id"] for i in active_with_mask(items)[:4]]
    url = f"{API}/projects/{pid}/curation/agreement"
    for n, item in enumerate(its):
        decide(client, pid, item, "A")
        decide(client, pid, item, "B", "accepted" if n < 3 else "rejected")
    report = client.get(url).json()
    assert report["reviewers"] == ["A", "B"] and report["method"] == "cohen"
    assert report["overall"]["n"] == len(its) and report["overall"]["observed"] == 0.75
    assert_problem(client.get(url, params={"reviewers": ["A"]}), "validation")


@pytest.mark.parametrize(
    ("ratings", "observed", "value"),
    [
        ([["a", "a"], ["a", "b"], ["b", "b"], ["b", "b"]], 0.75, 0.5),  # Cohen
        ([["x", "x", "x"], ["y", "y", "y"]], 1.0, 1.0),  # Fleiss, full agreement
        ([["a", "a"], ["a", "a"]], 1.0, None),  # one category: undefined
    ],
)
def test_kappa(ratings: list[list[str]], observed: float, value: float | None) -> None:
    got_observed, got = kappa(ratings)
    assert got_observed == pytest.approx(observed)
    assert got == (pytest.approx(value) if value is not None else None)
