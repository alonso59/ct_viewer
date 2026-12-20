# Radiomics

Scope: extraction engine, configurable settings, profiles, runs, outputs, IBSI alignment.
Read when: building the radiomics engine, settings form, run jobs, or feature exports.
Depends: DATA_MODEL.md, ADR-0006. Dashboard: frontend/DASHBOARD.md.

## Principles

- Extraction starts **only** from the Run button. Nothing is computed automatically.
- **Every** engine option is configurable in the UI (checkboxes, numbers, text/lists), and the form opens pre-filled with engine defaults.
- IBSI is the reference standard. It is enforced in the engine metadata and in tests, but **IBSI names and codes are never shown in the GUI**. They appear only in exports and metadata.

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| RAD-01 | The settings form is generated from `GET /radiomics/schema` (API-30), which lists every option with type, default, constraints and group. No options are hard-coded in the frontend. | M |
| RAD-02 | Filters (image types) and feature classes are checkboxes, and each class expands to per-feature checkboxes. Parameters use number, text, list or select inputs. | M |
| RAD-03 | Profiles: save, load, rename, duplicate. `profile_hash` = SHA-256 of canonical JSON (sorted keys, normalized numbers) of settings + engine name + engine major version. | M |
| RAD-04 | Validation (§Rules) runs live in the UI and authoritatively on the server; the Run button is disabled while errors exist. | M |
| RAD-05 | Selection: items (all active / current Explorer filter on any variable (VAR-10) / explicit list), scope (`complete`, `voi`), labels (multi-select from label map, one extraction per label), segmentation set `seg_id` (default `default_seg`; ADR-0015). | M |
| RAD-06 | Run is a background job (BE-06): per-item progress, ETA, cancel. | M |
| RAD-07 | Per-item failures are logged to `errors.jsonl` and do not stop the run; the final status is `completed_with_errors`. Items the index already knows are not ready and labels found absent during extraction are skipped, never failed (TSK-04), in-app or through the scheduler; recovery does not duplicate those rows. Every row names its cause in plain words (UI-18). | M |
| RAD-08 | Interrupted runs can resume, skipping items that already have a part file; a unit whose image or mask changed since the run started fails as `input_changed` (NFR-15). Retried units replace their prior extraction-time skip rows, while planning skips remain. | S |
| RAD-09 | Reproducibility record in `run.json` (§Run record). | M |
| RAD-10 | Outputs: `features.parquet` (long) + `diagnostics.parquet`; CSV export in long or wide shape. | M |
| RAD-11 | Pre-run estimate: `n_items × n_labels` and time per item measured on a 3-item sample. | S |
| RAD-12 | Engine adapter interface allows replacing the engine without UI changes (ADR-0006). | S |
| RAD-13 | Radiomics runs as the builtin task `radiomics.pyradiomics` (TSK-*, ADR-0016): validate, estimate, runs, control and errors go through the task endpoints API-43..47, which carry the radiomics records (API.md); run records stay in `radiomics/runs/`. | M |
| RAD-14 | Voxel-based feature maps. | C |
| RAD-15 | Derived tumor regions (§Derived regions; ADR-0059): the task `regions.derive` writes a new segmentation set with the tumor core, rim and a peritumoral band, measured in millimetres on each item's own grid, for any radiomics run. | S |
| RAD-16 | Combined runs (ADR-0059, API-83): finished runs with the same `profile_hash`, engine and IBSI map version join into a new finished run whose `sources` name them, so the dashboard and the analysis read them as one run. An (item, label) may come from one source only; a source's failures for units another source extracted are dropped. A combined run cannot be resumed. | S |
| RAD-17 | Each radiomics attempt, resumes included, appends an entry to the run's `provenance.json` (TSK-18 format: task manifest and code digest of `backend/app/radiomics`, release and lock, settings hash, inputs digest). A resume across a code or environment change is refused (409 with the next step `accept_changes`) unless the changes are accepted, which the attempt's entry records; a run from before the record resumes as before. The engine-version refusal (RAD-09) stays. | M |

## Derived regions

`regions.derive` (plugin `regions`, builtin) reads the selected set of each item and writes `{output_dir}/{case}/{item}_regions.nii.gz` on the mask's grid, with the mask's affine and header, uint8, gzip without a timestamp (the same inputs give the same bytes).

| Region | Value · label | Definition (distances in mm between voxel centres, from the affine's voxel sizes) |
|---|---|---|
| core | 1 · `tumor_core` | tumor voxels farther than `core_mm` (default 3) from the nearest non-tumor voxel |
| rim | 2 · `tumor_rim` | tumor minus core |
| peri | 3 · `peritumoral` | voxels outside the tumor at a distance in (`peri_inner_mm`, `peri_outer_mm`] (default 2–5), kept to `organ_label` (default `kidney`; empty keeps every voxel) |

- All lesions of `tumor_label` in an item form one tumor (owner, 2026-11-18). Nothing is resampled: complete items use their native grid, VOI items their 1 mm crop.
- Skipped with a reason: no mask in the set, a mask that is not one NIfTI file (`nifti_dir` sets without removed labels, npy), a tumor label the project lacks, no tumor voxels. Failed: a mask that is not 3D, a sheared or degenerate affine, or a shape or affine (atol 1e-3 mm) different from the image's.
- `{output_dir}/qc.jsonl`, one row per item: `spacing`, `voxels` and `volume_ml` of the tumor and each region, and `flags`: `empty_{region}`, `too_small_{region}` (fewer than `min_voxels`, still written), `coarse_spacing` (a voxel larger than `core_mm` or the band width), `no_organ`. Flags also go to the run log.
- `result.json` versions name `region_definition`; a change of a definition bumps it. A band that ends before it starts fails the run.


```python
class RadiomicsEngine(Protocol):
    name: str; version: str
    def schema(self) -> SettingsSchema: ...           # options, defaults, constraints, ibsi metadata
    def validate(self, settings: dict) -> list[Issue]: ...
    def extract(self, image_path: str, mask_path: str, label: int,
                settings: dict) -> ExtractionResult: ...   # features + diagnostics
    def dependency_versions(self) -> dict[str, str]: ...
```

Default engine: **PyRadiomics** (+ SimpleITK, PyWavelets). The inputs are the original files, read directly by the engine; there is no reorientation copy.

## Settings groups (defaults = engine defaults, shown on open)

| Group | Options (PyRadiomics names) | Defaults |
|---|---|---|
| Filters / image types | `Original`, `LoG`(`sigma` list mm), `Wavelet`(`wavelet`, `start_level`, `level`), `Square`, `SquareRoot`, `Logarithm`, `Exponential`, `Gradient`(`gradientUseSpacing`), `LBP2D`(`lbp2DRadius`, `lbp2DSamples`, `lbp2DMethod`), `LBP3D`(`lbp3DLevels`, `lbp3DIcosphereRadius`, `lbp3DIcosphereSubdivision`) | Only `Original` on; `wavelet=coif1`, `level=1` |
| Feature classes | `firstorder`, `shape`, `shape2D`, `glcm`, `glrlm`, `glszm`, `gldm`, `ngtdm`, each with per-feature checkboxes | All classes except `shape2D`; all non-deprecated features |
| Discretization | `binWidth` **xor** `binCount` | `binWidth=25` |
| Resampling | `resampledPixelSpacing` [x,y,z] mm, `interpolator`, `padDistance`, `preCrop` | none, `sitkBSpline`, `5`, `false` |
| Intensity | `normalize`, `normalizeScale`, `removeOutliers`, `voxelArrayShift` | `false`, `1`, none, `0` |
| Re-segmentation | `resegmentRange` [min,max], `resegmentMode`, `resegmentShape` | none, `absolute`, `false` |
| Mask handling | `minimumROIDimensions`, `minimumROISize`, `geometryTolerance`, `correctMask` | `2`, none, none, `false` |
| 2D | `force2D`, `force2Ddimension` | `false`, `0` |
| Texture | `distances` list, `symmetricalGLCM`, `weightingNorm`, `gldm_a` | `[1]`, `true`, none, `0` |
| Output | `additionalInfo` | `true` (feeds diagnostics) |

The exact list and defaults come from `schema()` at runtime; this table is the design intent and must be checked against the pinned engine version.

## Validation rules

| Rule | Message (UI) |
|---|---|
| `binWidth` and `binCount` are mutually exclusive, and one is required | "Choose bin width or bin count" |
| `LoG` enabled ⇒ `sigma` has ≥1 value > 0 | "LoG needs at least one sigma" |
| `shape2D` or `LBP2D` ⇒ `force2D=true` | "Enable 2D mode for this option" |
| `resampledPixelSpacing` values > 0, or 0 to keep that axis | "Spacing must be positive" |
| `resegmentRange` min < max; `resegmentMode=sigma` ⇒ single positive value | per field |
| ≥1 feature selected, ≥1 filter enabled, ≥1 label, ≥1 item | "Nothing to extract" |
| `normalize=true` with `resegmentMode=absolute` in HU | Warning only: "HU range will be applied after normalization" |

## IBSI alignment (not shown in GUI)

- Each feature in the schema has `ibsi: {code, status}`, where status ∈ `compliant | deviates | not_defined`, from a pinned map at `backend/app/radiomics/ibsi_map.json`.
- Exports include `ibsi_code` and `ibsi_status` columns; `run.json` includes the map version.
- Compliance tests: IBSI digital phantom and the IBSI CT phantom configurations; tolerances are in ops/TESTING.md (TST-06).

## Run lifecycle

`queued → running → completed | completed_with_errors | failed | cancelled | interrupted`
(`interrupted` is set on server restart; resumable per RAD-08).

In-app workers write `parts/{item_id}__{label}.parquet`, compacted into `features.parquet` when the run finishes. Scheduler workers stage those parts in the queue job until the API imports them after cleanup.

When a valid CPU compute profile is selected on SLURM, estimate still runs in the app; only Run is
submitted as one scheduler job. The worker writes parts under `queue/{job_id}/radiomics/parts/`.
After the scheduler reports terminal cleanup, the API validates each part's unit identity and
schema, then imports it into the run's canonical `parts/` folder before normal finalization. A
pending job spec is recorded with the run's job ID before publication; restart recovery publishes
or follows that same queue job. The run records the profile and the scheduler's latest execution
status; the compute profile is not part of the radiomics settings/profile hash.

## Run record (`run.json`)

```jsonc
{ "run_id": "01J…", "name": "NP tumor baseline", "status": "completed",
  "created_at": "…", "started_at": "…", "finished_at": "…", "reviewer": "Dr. AP",
  "engine": { "name": "pyradiomics", "version": "x.y.z",
              "deps": { "SimpleITK": "…", "numpy": "…", "PyWavelets": "…" } },
  "ibsi_map_version": "1",
  "profile_hash": "sha256:…", "settings": { /* full normalized snapshot */ },
  "selection": { "scope": "complete", "seg_id": "imported", "labels": [2], "filter": "phase=NP", "item_ids": ["…"] },
  "inputs": [ { "item_id": "…", "image_fp": "…", "seg_id": "imported", "mask_fp": "…" } ],
  "counts": { "items": 320, "ok": 318, "failed": 2, "features": 107 },
  "sources": [] }   // a combined run (RAD-16): the runs it joins; selection.seg_id joins their sets with "+"
```

## Output schema

`features.parquet`: `run_id, item_id, case_id, scan_idx, scope, side, phase, label, image_type, feature_class, feature, value(float64), ibsi_code, ibsi_status`. `phase` is the value at run time; exports (API-36), dashboards and analyses join the effective phase at read time (PHS-03) and add the run's value as `phase_at_run` (AUD-A5-04).
Study variables are **not** copied into features; they are joined at analysis time from `index/variables.parquet` (ANA-03).
`diagnostics.parquet`: `run_id, item_id, label, voxel_count, bbox, spacing, image_hash, mask_hash, …` (engine diagnostics, flattened).

## Decisions

- No built-in presets beyond engine defaults; users save their own profiles.
- Engine defaults assume CT (HU; `binWidth=25`). When the selection contains non-CT modality, the form warns and the analysis raises REC-MODALITY.

## Implementation notes

- Profiles stored as `profiles/{hex}.json`; saving identical settings returns the existing profile (200); DELETE returns the remaining list.
- Labels absent from a mask → `kind: "skipped"` rows in `errors.jsonl` and `counts.skipped` (not an error). `run.json` also has `job_id`, `error`, `counts.skipped`; `units.jsonl` is the per-run plan used by resume.
- Causes (FB5, AUD-A2-05; `radiomics/causes.py`): each `errors.jsonl` row has `code`, `error` (one plain sentence) and, for engine failures, `detail` (the engine's own text). Planning skips an item without image (`no_image`) or mask (`missing_seg`, `no_mask` for a task set) and, for the `imported` set, one with a blocking IMP-08 code (`missing_path`, `unreadable_file`, `outside_root`, `missing_seg`, `affine_mismatch`, `shape_mismatch`); labels give `label_absent` / `label_not_in_set`. Engine texts map to `shape_mismatch`, `affine_mismatch`, `label_absent`, `roi_too_small`, `input_missing` or `engine`. A geometry defect is never answered with "raise `geometryTolerance`" (a shifted mask gives features of the wrong voxels). The estimate adds `skipped_by` (code → count); the errors dialog and the dashboard overview list failures first, then skips, and a row opens the item (DB-03).
- Resume (RAD-08, AUD-A5-14) compares each remaining unit's image and mask quick fingerprint with the one recorded at creation; a changed input fails that unit with `input_changed` (start a new run for new inputs).
- One radiomics run per project at a time (409 `job-conflict`); an engine major-version change → 409 `format-version-unsupported`.
- Engine schema differs from the design table: `sigma` has no default; extra `label_channel` (mask handling); 107 default features. LBP3D is unavailable unless `trimesh` is added to `[radiomics]`.
- TST-06: IBSI digital phantom, 85 features compliant + 4 deviating within 0.6 %. **The IBSI codes and extended reference values were written by the implementing agent from memory and must be spot-checked against the IBSI manual**; the IBSI CT phantom (TST-06 part 2) has not been run.
- Without PyRadiomics installed, engine endpoints return 503 `server-busy` and its tests are skipped.
- The form opens on `schema.defaults`; "Engine defaults" restores them. Duplicate = load a profile's settings and pre-fill "<name> copy". Saving unchanged settings keeps the existing profile (same hash).
- At narrow editor widths, navigation, settings and validation share the body scroll; navigation retains its content height so settings cannot cover its buttons when the inspector is open.
- Default label = first visible label. Client rules only pre-flag; the server validation (API-43) is authoritative once it answers for the current form.
- Selection by variable sends level lists only; continuous variables must be binned into a derived variable first (VAR-06); API-44/45 take no ranges (owner decision 2026-11-11: keep binning).
- Draft settings live in memory; a reload reopens on the engine defaults (profiles persist).
- `seg_id` (RAD-05): every run uses exactly one set. A selection without `seg_id` falls back to `default_seg` (ADR-0015 §3, unchanged), so the API and the form may omit it; the console stops instead when several sets match (CTF-06). The set picker is always shown (default `default_seg`); masks come from that set; the selected labels are project label values, mapped to the set's own values through its `label_mapping` (ADR-0015); labels the set does not map are skipped (`label not in segmentation set`). `labels_present` checks apply to the `imported` set only. `run.json` records `selection.seg_id` and `inputs[].seg_id` + `mask_fp` of that set (NFR-15); older runs read as `imported`.
- "Use the current Explorer filter" (RAD-05) maps phase and variable levels to `filter`, or an Explorer item list to `item_ids` (API-44/45 take one or the other, so the list wins and sets the scope when all items share one). Not sent, and listed in the form: text search, curation status, warnings, has-VOI, show-excluded, continuous ranges. The Explorer's phase filter matches cases; the run selection's matches items.
