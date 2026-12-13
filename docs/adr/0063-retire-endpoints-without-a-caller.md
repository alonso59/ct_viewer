# ADR-0063 Retire endpoints without a caller
Status: Accepted · Date: 2026-12-13 (owner decision, same date)
Partially supersedes: ADR-0035 §8, for `POST /sources/detect` only (the other synchronous adapters stay); ADR-0060 §5, for the radiomics-run dashboard view paths only.

**Context.** A dead-code audit checked every OpenAPI path against the frontend, the
end-to-end tests, `scripts/` and the plugins. Six read or control routes had no caller
there; only their own tests and the mock recorder used them. ADR-0035 §8 kept
`POST /sources/detect` as a compatibility adapter, and API-69 recorded that its response
contract is retained. ADR-0060 §5 kept the radiomics-run view paths for one minor
release; 3.8.0 and 3.8.1 shipped since then.

**Decision.** Remove these routes, with their handlers, unused models and tests:
1. `POST /sources/detect` (API-19). Detection is read from a completed discovery operation
   (API-69 `GET …/detection`), which returns the same `DetectResult` with the same adapter
   policy. API-19 now names only that result shape.
2. `GET /projects/{pid}/annotations` and `GET /projects/{pid}/annotation-sources` (API-48).
   The project detail already carries `annotation_sources`; the activation `PUT` stays.
3. `GET /plugins/{id}` (API-49). `GET /plugins?project=` returns the same status rows.
4. `POST /task-estimates/{eid}/cancel` (API-62). `GET /task-estimates/{eid}` stays.
5. `GET /source-operations/{id}/series` (API-69). The operation summary counts series and
   files; the plan pages list them for conversion.
6. The unlisted `POST /projects/{pid}/radiomics/runs/{rid}/views/{view}` paths (API-38).
   The table paths answer for a radiomics run under its run ID.

`POST /projects/{pid}/curation/import-converter` (CUR-15) has no frontend caller either,
but stays: it is a documented project operation.

**Consequences.** A client that still calls a removed route gets 404 or 405. The OpenAPI
snapshot, the frontend types and the mock recording no longer contain these routes.
Nothing on disk changes, so no migration is needed.

**Rejected alternatives.** Marking the routes as script-only (no script uses them, and
each costs tests, docs and a mock exchange); keeping the run-view paths one more release
(their stated deadline has passed).
