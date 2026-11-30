"""Review discussion and several observers: comments with anchors and threads, case
assignments, blind review and agreement. Comments and assignments are append-only records beside
the decisions, which they never change."""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Sequence
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.errors import NotFound, ValidationProblem
from app.core.fsio import iter_jsonl
from app.core.ids import new_ulid, utc_now
from app.core.locks import ProjectLocks
from app.events.bus import EventBus
from app.eventstore.store import EventStore, namespace_path
from app.projects.service import Workspace
from app.review.curation import state as st
from app.review.curation.models import CurationEvent
from app.review.curation.reducer import Key, Reduced

Plane = Literal["axial", "sagittal", "coronal"]


class Anchor(BaseModel):
    """A place in the image: the plane and slice it was pinned on, and its patient position."""

    model_config = ConfigDict(extra="forbid")

    plane: Plane
    slice: int = Field(ge=0)
    mm: tuple[float, float, float]


class CommentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    case_id: str = Field(min_length=1)
    item_id: str | None = None
    target: str | None = Field(default=None, max_length=200)
    seg_id: str | None = None
    text: str = Field(min_length=1, max_length=10_000)
    anchor: Anchor | None = None
    reply_to: str | None = Field(default=None, description="The thread's first comment")


class Comment(BaseModel):
    comment_id: str
    at: str
    reviewer: str
    actor: str
    case_id: str
    item_id: str | None = None
    target: str | None = None
    seg_id: str | None = None
    text: str
    anchor: Anchor | None = None
    reply_to: str | None = None


class Thread(BaseModel):
    root: Comment
    replies: list[Comment] = Field(default_factory=list)
    resolved: bool = False
    resolved_by: str | None = None
    resolved_at: str | None = None


class ThreadStateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["resolve", "reopen"]


class AssignmentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reviewer: str = Field(min_length=1, max_length=200)
    case_ids: list[str] = Field(min_length=1, max_length=10_000)
    kind: Literal["assign", "unassign"] = "assign"


class Assignments(BaseModel):
    """Reviewer → assigned cases, and per reviewer how many of them they decided."""

    cases: dict[str, list[str]]
    decided: dict[str, int]


class Agreement(BaseModel):
    """Agreement on the targets every compared reviewer decided (latest decision each)."""

    target: str
    n: int
    observed: float | None
    kappa: float | None


class AgreementReport(BaseModel):
    reviewers: list[str]
    method: Literal["cohen", "fleiss"] | None
    overall: Agreement
    by_target: list[Agreement]


def _key(e: CurationEvent) -> Key:
    return (e.case_id, e.item_id or e.scan_idx, e.target, e.seg_key)


def visible_events(events: Sequence[CurationEvent], viewer: str | None) -> list[CurationEvent]:
    """Blind review: a viewer sees others' decisions only on targets they decided themselves."""
    decided = {_key(e) for e in events if e.reviewer == viewer}
    return [e for e in events if e.reviewer == viewer or _key(e) in decided]


def blind_reduced(events: Sequence[CurationEvent], viewer: str | None) -> Reduced:
    out = Reduced()
    shown = {id(e) for e in visible_events(events, viewer)}
    for pos, e in enumerate(events):
        if id(e) in shown:
            out.add(pos, e)
    return out


def kappa(ratings: list[list[str]]) -> tuple[float | None, float | None]:
    """(observed agreement, kappa) for subjects each rated by the same raters: Cohen's kappa for
    two raters, Fleiss' kappa for more. None when it is undefined (no subject, one category)."""
    if not ratings:
        return None, None
    raters = len(ratings[0])
    if raters == 2:
        observed = sum(a == b for a, b in ratings) / len(ratings)
        first = Counter(a for a, _ in ratings)
        second = Counter(b for _, b in ratings)
        expected = sum(first[c] * second[c] for c in first) / len(ratings) ** 2
    else:
        counts = [Counter(r) for r in ratings]
        pairs = raters * (raters - 1)
        observed = sum(sum(n * (n - 1) for n in c.values()) / pairs for c in counts) / len(ratings)
        total = Counter[str]()
        for c in counts:
            total.update(c)
        expected = sum((n / (len(ratings) * raters)) ** 2 for n in total.values())
    if expected >= 1:
        return observed, None
    return observed, (observed - expected) / (1 - expected)


class Discussion:
    def __init__(self, workspace: Workspace, locks: ProjectLocks, bus: EventBus) -> None:
        self.workspace = workspace
        self.locks = locks
        self.store = EventStore(workspace, locks, bus)

    def _records(self, project_id: str, namespace: str) -> Iterable[dict[str, Any]]:
        return iter_jsonl(namespace_path(self.workspace.project_dir(project_id), namespace))

    def _blind(self, project_id: str) -> bool:
        return self.workspace.get(project_id).blind_review

    # Comments

    def threads(self, project_id: str, case_id: str, viewer: str | None) -> list[Thread]:
        """The case's threads, oldest first. Blind review hides others' comments on a case the
        viewer has not decided anything on."""
        records = list(self._records(project_id, "comments"))
        comments = [Comment.model_validate(r) for r in records if r.get("kind") == "comment"]
        comments = [c for c in comments if c.case_id == case_id]
        if self._blind(project_id):
            events = st.load_events(self.workspace.project_dir(project_id))
            decided = any(e.reviewer == viewer and e.case_id == case_id for e in events)
            comments = [c for c in comments if decided or c.reviewer == viewer]
        threads = {c.comment_id: Thread(root=c) for c in comments if c.reply_to is None}
        for c in comments:
            if c.reply_to in threads:
                threads[c.reply_to].replies.append(c)
        for r in records:
            if r.get("kind") in ("resolve", "reopen") and (t := threads.get(r["comment_id"])):
                t.resolved = r["kind"] == "resolve"
                t.resolved_by, t.resolved_at = (
                    (r["reviewer"], r["at"]) if t.resolved else (None, None)
                )
        return list(threads.values())

    async def comment(self, project_id: str, body: CommentIn, reviewer: str, actor: str) -> Comment:
        if body.reply_to is not None:
            roots = {
                r["comment_id"]: r
                for r in self._records(project_id, "comments")
                if r.get("kind") == "comment" and r.get("reply_to") is None
            }
            root = roots.get(body.reply_to)
            if root is None or root["case_id"] != body.case_id:
                raise ValidationProblem("A reply names the first comment of a thread of this case")
        c = Comment(
            comment_id=new_ulid(), at=utc_now(), reviewer=reviewer, actor=actor, **body.model_dump()
        )
        await self.store.append(
            project_id, "comments", [{"kind": "comment", **c.model_dump(mode="json")}]
        )
        return c

    async def set_state(
        self, project_id: str, comment_id: str, body: ThreadStateIn, reviewer: str
    ) -> None:
        roots = {
            r["comment_id"]
            for r in self._records(project_id, "comments")
            if r.get("kind") == "comment" and r.get("reply_to") is None
        }
        if comment_id not in roots:
            raise NotFound(f"Thread {comment_id!r} not found")
        record = {
            "kind": body.kind,
            "comment_id": comment_id,
            "at": utc_now(),
            "reviewer": reviewer,
        }
        await self.store.append(project_id, "comments", [record])

    # Assignments

    def assignments(self, project_id: str) -> Assignments:
        cases: dict[str, set[str]] = {}
        for r in self._records(project_id, "assignments"):
            mine = cases.setdefault(r["reviewer"], set())
            if r["kind"] == "assign":
                mine.update(r["case_ids"])
            else:
                mine.difference_update(r["case_ids"])
        events = st.load_events(self.workspace.project_dir(project_id))
        done = {(e.reviewer, e.case_id) for e in events}
        return Assignments(
            cases={who: sorted(cs) for who, cs in sorted(cases.items()) if cs},
            decided={who: sum((who, c) in done for c in cs) for who, cs in cases.items() if cs},
        )

    async def assign(self, project_id: str, body: AssignmentIn, by: str) -> Assignments:
        record = {"at": utc_now(), "by": by, **body.model_dump()}
        await self.store.append(project_id, "assignments", [record])
        return self.assignments(project_id)

    # Agreement

    def agreement(self, project_id: str, reviewers: list[str] | None) -> AgreementReport:
        events = st.load_events(self.workspace.project_dir(project_id))
        latest: dict[tuple[str, Key], str] = {}
        for e in events:
            latest[(e.reviewer, _key(e))] = e.status
        everyone = sorted({who for who, _ in latest})
        chosen = sorted(set(reviewers)) if reviewers else everyone
        if len(chosen) < 2:
            raise ValidationProblem("Agreement needs at least two reviewers with decisions")
        keys = {k for _, k in latest}
        common = sorted(k for k in keys if all((who, k) in latest for who in chosen))

        def measure(target: str, ks: list[Key]) -> Agreement:
            observed, k = kappa([[latest[(who, key)] for who in chosen] for key in ks])
            return Agreement(target=target, n=len(ks), observed=observed, kappa=k)

        targets = sorted({k[2] for k in common})
        return AgreementReport(
            reviewers=chosen,
            method="cohen" if len(chosen) == 2 else "fleiss",
            overall=measure("all", common),
            by_target=[measure(t, [k for k in common if k[2] == t]) for t in targets],
        )
