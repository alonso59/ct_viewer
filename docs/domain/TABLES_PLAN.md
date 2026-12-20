# Analysis tables and VOI lesion profile: implementation plan (P7m)

Status: T0 accepted 2026-11-20 (ADR-0060, ADR-0061); T1 done 2026-11-20 (owner confirmed); T2 done 2026-11-20 (owner confirmed); T3 done 2026-11-20 (owner confirmed); T4 done 2026-11-20 (owner confirmed); T5.3 done; T5.2 3.7.0 deployed 2026-11-20 (`native-20261120-7fa7d6f`); T5.1 owner walkthrough pending.
Scope: ordered steps T1–T5 for analysis tables (ADR-0060) and VOI lesion measurement with the training contract (ADR-0061). Facts move to their owner docs at each step's exit; this file only sequences work. The pre-T1 state and the done steps T1–T4: `docs/archive/v3/TABLES_PLAN-done.md`.
Read when: starting or resuming P7m.
Depends: ADR-0060, ADR-0061, domain/VOI.md, domain/TASKS.md (§Outputs, §Protocol), domain/ANALYSIS.md, frontend/DASHBOARD.md, plugins/AGENTS.md, skill `rw-api-change`.

## How to work

- One step at a time; run its gate, report, and **stop for owner confirmation** before the next.
- Hard rules R1–R9 apply. Most relevant: R1 (task outputs only in derived roots; tables and profile variants in the project folder), R8 (code cites no IDs).
- Plugins never import `app`; the backend imports `plugins/voi/engine.py` and, from T3, `plugins/voi/profile.py` lazily (plugins/AGENTS.md §Boundaries).
- A refactor step (T1) changes no visible behavior: existing dashboard and analysis tests pass unchanged before new ones are added.
- Run tests quietly (`run_quiet`), narrowest first; `make check` at each step's exit.

## Step T5: release and research loader

| Task | Work | Done when |
|---|---|---|
| T5.1 | End-to-end on the dev server, Kidney_ukb project: extract, Results, a variant, the lesion table in the dashboard, an analysis; existing radiomics runs and saved analyses unchanged | Owner walkthrough |
| T5.2 | Release 3.7.0 (version files, `make gen-api record-mock`, native prepare); deploy only after owner confirmation, with supervised runs paused | Production on 3.7.0 |
| T5.3 | Research repository, only what the owner approved on 2026-11-20: `src/common/data/subject_factory.py` reads ct_viewer NIfTI crops (real affine; mask and `catalog_key` from `voi_catalog.jsonl`, the key `lesion_catalog.jsonl` uses) and `src/preprocessing/voi/splits.py` builds `splits.json` from a ct_viewer catalog. The research `fingerprint.py` bin bug is left as is (ct_viewer's profile is correct) | Verified 2026-11-20 on a fixture run: splits, subjects at 1 mm, profile schema 2, lesion-centric patches with tumor in every subject |

## Requirements added

The drafts of T0 now live in their owner docs: TSK-17 (T1), VOI-14 (T2), VOI-15 (T3), VOI-16 (T4).
