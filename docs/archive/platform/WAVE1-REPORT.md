# Wave 1 report: artifact identity, review validity, provenance, recoverable execution

Frozen record of Wave 1 of the platform programme (ROADMAP phase PX, PLATFORM.md §Wave 1 plan and §Wave 1 status). Branch `wave1/integrity-recoverability`, stacked on `wave0/platform-hardening` (`c7cdeea`). Written 2026-11-29. Nothing was pushed, merged or deployed; production (`127.0.0.1:5180`) was not touched. All data used is synthetic.

## A. Summary

Seven implementation commits:

| Commit | Change | Finding |
|---|---|---|
| `8f85af1` | A killed pool worker no longer disables later jobs (the manager starts a new pool); a cancelled builtin run shows `cancelling` and stays exclusive until its entry returns; the runner signals the whole process group of an external task | RB5, S9, S6 (grandchildren) |
| `2d50da4` | New decisions stamp the decided set's fingerprint, its producing import or run (`bind.seg_artifact_id`), its mask's full digest and, when hashed, the image digest; client values for server keys are dropped; an advisory actor kind is recorded. The mock recorder and five other test-client tools were broken by the Wave 0 Host guard and now use `localhost` | RB6, S8 |
| `2c8fae5` | Read rule and dry-run report `GET /curation/binding`: `current`, `earlier-content`, `legacy-unverified`, counts by actor; writes nothing | RB6 (history), D9 prerequisite |
| `d791c95` | Per-run provenance sidecar `rw-provenance/1` (code digest, manifest hash, release and lock, host, settings hash, inputs digest); resume across a change refused (409) unless `accept_changes`, which is recorded. Imported dataset runs keep their conversion's settings hash and run id | S19, ADR-0068 §6–7, S20 |
| `46895ec` | Patient folder names removed from every source-operation and task-run response | S3 (R07-F13) |
| `55ffb08` | Format corpus written by v3.1.4, v3.5.2, v3.6.1 and v3.7.1; HEAD opens all four; v3.7.1 opens a project HEAD wrote | RB7 (part) |
| `83cdff6` | VOI catalog, profile, fingerprint and lesions table independent of worker completion order | R08-M05 (I3) |

New requirements: CUR-18, CUR-19, TSK-18, TST-27, API-86; amended NFR-17, TSK-10, API-46/50. ADR-0068's record formats are implemented and await owner review.

## B. Decisions taken inside the approved direction

- **Revision of a segmentation set** (plan step 1): Alternative B. The revision is the import or run that produced the set's current content (`artifact_id`, else `producer.run_id`, else the item's `import_id` for `imported`), computed at read time. No workflow change and no persisted change to `project.json`.
- **Actor kind** without accounts (R2): `human` only for a browser request (`Sec-Fetch-Site` present) that sends no `X-Client`; `agent` for `X-Client: agent`; otherwise `system`. Advisory, like the reviewer name; a script that forges browser headers is not stopped, and an agent driving a real browser looks human. Documented in CUR-18.
- **Image digests are not computed on decisions**: taken from the hash index only, so a decision never reads a whole CT volume. Mask digests are computed (small files) and cached by path, size, mtime and inode.
- **Resume baseline for older runs**: a run without a sidecar compares only the manifest hash it recorded in `run.json`; its next entry says `baseline: none`. Nothing is back-filled.
- **Redaction placement**: one route class on the two routers, not per route and not in the services (batch reassignment reads the folders from the service view).

## C. Verification

| Check | Result |
|---|---|
| Each new behaviour test against the previous code | Fails before, passes after: killed worker (later job failed), builtin exclusivity (no `cancelling`, second run accepted), grandchild (survived cancel), VOI order (catalog bytes differ) |
| Former strict xfails (Wave 0 evidence) | All four pass as ordinary tests; markers removed |
| Format corpus at HEAD | 4 releases opened: 95 items, 1 event (`legacy-unverified`, actor `unrecorded`), 1 completed run each |
| Previous release opens HEAD's files | v3.7.1 `format_corpus.py check` on a HEAD workspace (bound decision, `provenance.json`): no refused read; 95 items, 1 event, run `completed` |
| Dev environment (`:8020`, synthetic) | Browser decision `human`, forged `mask_fp` dropped, mask digest present; `X-Client: agent` decision `agent`; binding report 200; no `patient_folders` in `/source-operations` |
| Performance (step 11, synthetic) | Decision with mask hashing: 4.4 ms median, 31 ms worst (cold); binding report over 9,040 decisions: 119–188 ms; curation state 242 ms first read |
| Full local gate (`make -k check FULL_TESTS=1`, CI lock) | PASS (582 s) at the branch head before the report commit: backend 1615 passed and 1 xfailed (the zero-plugin import, Wave 2); frontend 157 files, 666 tests; dead code, API types, bundle 255.9 KiB of 400; requirements 0 errors, 0 warnings. Runner gate `make test-runner` 144 passed. The first run failed the type check (the generated type made `accept_changes` required; the client now sends `false`) and cited TST-27 before its row existed; both fixed. E2E Chromium: 69 passed and 3 failed with the default `backend/.venv`, which lacks the radiomics extra (503 "Radiomics engine not installed"); those 3 (`g4-radiomics` ×2, `network-allowlist`) passed when rerun with `E2E_PYTHON` set to the CI-lock venv. Firefox not run (local WebGL limit, Wave 0 F-W0-05). |
| CI | NOT RUN: the branch is not pushed (O-6) |

## D. Acceptance (PLATFORM.md §Wave 1 plan)

| Criterion | Status | Evidence |
|---|---|---|
| The four integrity strict xfails pass | PASS | `test_integrity_characterization.py` |
| A decision on a re-imported set reports `earlier-content` | PASS | `test_a_decision_on_a_reimported_set_reads_as_earlier_content`; state unchanged |
| A resume after a code change is refused unless excepted | PASS | `test_resume_after_a_task_code_change_is_refused_unless_accepted` |
| The previous release opens every new file | PASS | v3.7.1 check above (events with `bind`/`actor`, `provenance.json`, `run.json` with copied identity) |
| The H2 crash experiment leaves later jobs working | PASS | `test_a_killed_worker_fails_only_its_job` (real spawn pool, SIGKILL) |
| Full gate green in CI | BLOCKED | Local gate only; no push (O-6) |

## E. Not done, carried forward

| Item | Why | Where |
|---|---|---|
| Default-on full image hashing (step 2) | Needs the PanTS-scale budget; no owner-provided anonymized project was available | Wave 1 follow-up, owner data |
| I1 amendments journal (recycle, restore) | Touches the recycle transactions (CUR-16/17); its own change | next increment |
| I4 read-only verifier | Builds on I1 and the sidecar | next increment |
| H3 remainder: `limits.gpus > MAX_GPUS` refusal, one `start()` per poll, pause deadline | Supervisor files contested with the HPC branch (ADR-0069 §4) | with the HPC rebase plan (O-2) |
| Analyzer builtin entries polling cancel | Entry-by-entry change | next increment |
| Cancel HTTP returning before the worker stops | Changes the cancel contract the UI waits on | Wave 4 with the UI |
| UI for resuming with accepted changes | API and CTFlow have it; UI shows the 409 message | Wave 4 |
| Acting on `earlier-content` decisions | Owner decision D9 | owner |
| Provenance sidecar and resume refusal for radiomics runs (RAD-09) and workspace-scope runs (TSK-13) | They have their own submit paths; project task runs came first | next increment |

## F. Risks

- Actor kind is advisory: it keeps automated decisions out of human counts only for clients that do not imitate a browser.
- `earlier-content` for `imported` sets depends on the item's `import_id`; a source file replaced in place without a re-import is caught by the quick fingerprint, not by the revision.
- The reverse compatibility check needs an old checkout and is run by hand (TST-27).
- The binding report reads every latest decision; at PanTS scale it was not measured on real data.

## G. Owner decisions requested

1. Review and accept the record formats CUR-18, CUR-19, TSK-18 (ADR-0068 status line).
2. D9: what, if anything, to do with decisions read as `earlier-content`.
3. O-6 (unchanged): push both branches and open PRs so CI runs; protect `main`.
4. Provide an anonymized large project, or approve measuring full image hashing on PanTS-scale synthetic data, before step 2 is enabled by default.
