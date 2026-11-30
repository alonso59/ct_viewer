# ADR-0072 Anchored comments, threads and several observers in review
Status: Accepted (owner decisions W4-CMT "full" and W4-OBS "full", 2026-11-30) · Date: 2026-11-30
Extends: ADR-0068 (review validity), CUR-02 (append-only events), CUR-14 (history).

## Context

A decision and its discussion share one record today: a free-text comment ("What is wrong, and where (slices)?") on a curation event. Reviewers cannot point at a place in the image, reply or resolve, and every reviewer sees the others' decisions while deciding. A multi-reader study needs blind review, assignments, per-observer progress and an agreement measure. The owner chose the full options of the UX audit §4.4.

## Decision

1. **Comments are their own records**, in `curation/comments.jsonl`, append-only like decisions (CUR-02): `{comment_id, at, reviewer, actor, case_id, item_id?, target?, seg_id?, text, anchor?, reply_to?}` and state changes `{comment_id, at, reviewer, kind: resolve | reopen}`. The text field of a decision stays and keeps its meaning; new comments do not use it.
2. **Anchors.** An anchor is `{plane, slice, mm: [x, y, z]}` in patient coordinates of the item's image. The viewer shows a pin on that slice and a mark on the slice bar; "Go to" moves the views there.
3. **Threads.** A reply names its root (`reply_to`); a thread is open until its latest state change is `resolve`. The Comments panel filters by open or resolved, reviewer, target and human, agent or system.
4. **Observers.** A project may switch on **blind review** (`blind_review` in `project.json`): until a reviewer has submitted a decision on a target, the events and state APIs omit other reviewers' decisions on it for that reviewer, and the threads API omits others' comments on a case until the reviewer decided anything in it. Case rollups in lists (status badges, progress) stay shared. The reviewer name is advisory (R2), so blindness is a working agreement, not a security boundary, and the UI says so.
5. **Assignments.** `curation/assignments.jsonl` (append-only) assigns cases to reviewers; a reviewer's queue and progress follow their assignments.
6. **Agreement.** A read-only view computes per target and status the observed agreement and Cohen's κ for two reviewers, or Fleiss' κ for more, over the targets every compared reviewer decided, with the counts behind each value.

## Consequences

- New files only; existing events, their reducer and the curation state are unchanged, and older releases ignore the new files.
- Blind review changes what the events API returns per reviewer; exports and the history of a reviewer's own decisions are unchanged.
- Agreement is computed at read time and stored nowhere.
