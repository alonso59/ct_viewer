# Input Metadata & Import

Scope: accepted input files, import wizard, normalization into items, QC warnings.
Read when: building import, indexing, phase resolution, or validation.
Depends: PROJECT_FORMAT.md, DATA_MODEL.md, SOURCES.md (adapters, formats, identity), ANALYZERS.md (phase annotations), ADR-0025 (reconstructed sidecars, dataset.jsonl).

"Upload" means registering **metadata plus a data root path**. Image bytes are never uploaded or copied (ADR-0005).
Contract v1 below is the only internal form: other sources (NIfTI files, DICOM via `dicom.convert`) are turned into v1 rows by adapters (SOURCES.md, ADR-0013).
The converter writes only core fields and DICOM facts (DCM-13, ADR-0020). Legacy files that also carry `phase_guess*`, `curated_*` or `group` are still accepted: phase resolution reads them, and `group` is an ordinary variable.

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| IMP-01 | The import wizard picks a data root through a server-side folder browser limited to `ALLOWED_DATA_ROOTS`. The root becomes alias `DATA`, which the user can rename. | M |
| IMP-02 | Auto-detect `metadata.jsonl`, `phase.json`, and `voi/voi_catalog.jsonl` under the root; alternatively upload them from the browser (multipart, metadata only). Other sources: adapter detection (SRC-01..05). | M |
| IMP-03 | Preview before commit: row counts, case count, and the first 50 parse/validation errors, plus a detected field mapping. One definition per count: a case counts when it has a row not excluded upstream; excluded rows and cases are counted only as "excluded upstream", in the preview, the import toast, the project summary (PRJ-02) and the index status alike, and each counter explains its gap on hover (AUD-A1-08 / A2-08). Unmatched files, orphan masks and ignored-extension counts (`nifti-files`) surface next to the step's counts, not only below a scrollable table, so a user who doesn't scroll still sees them. | M |
| IMP-04 | Commit snapshots the inputs to `sources/{import_id}/` with SHA-256 and appends to `imports.jsonl`. | M |
| IMP-05 | Indexing runs as a job (progress, cancel) and builds `index/items.jsonl`, `index/cases.jsonl`, and the quick fingerprints. | M |
| IMP-06 | Re-import creates a new snapshot and rebuilds the index. `item_id` is deterministic, so curation events stay attached. The index joins the latest snapshot of each source (SOURCES §Imports). | M |
| IMP-07 | Items that were skipped or excluded upstream are indexed as `excluded_upstream` and hidden by default, also in the Project view's case items (the "show excluded" filter lists them). | S |
| IMP-08 | Validation writes `index/qc_warnings.jsonl` (codes below); warnings show in the QC warnings panel (UI-09). | M |
| IMP-09 | Optional "Compute full hashes" job adds SHA-256 per file, stored in `index/hashes.json` keyed by ref + quick fingerprint (a changed file loses its hash); `force` rehashes all. | C |
| IMP-10 | Legacy `.npy` VOIs are accepted; they are converted to NIfTI in `cache/` on first view, using catalog spacing and axis order (SOURCES §NumPy). | S |
| IMP-11 | Metadata-only mode: a project may be indexed without a seg or VOI catalog; the viewer adapts (VW-12). | M |
| IMP-12 | Thumbnail job (after indexing, in workers): a 128 px mid-axial slice at the default W/L for each `complete` item, with a mask outline if one exists; stored in `cache/thumbs/{key}.webp`, the key covering the image, its mask, the CT window and the label colours, so a change to any of them renders it again (a project change to the window or the colours schedules the pass) (UI-08). | S |
| IMP-13 | The import wizard's Data root step offers "Skip for now", which closes the wizard without importing. The project already exists (PRJ-14, created before the wizard opens) and shows its empty state with an Import data entry point; nothing is lost. | S |
| IMP-14 | The alias field (IMP-01) validates inline — format and collision with an existing alias of the project — instead of surfacing only as a preview/commit failure. | S |
| IMP-15 | `metadata-v1` import offers, opt-in, reconstructed per-row DICOM sidecars from converter-extra fields already in the row (ADR-0025); never generated when a row's `dicom_sidecar` ref already resolves, never on by default. | S |
| IMP-16 | Normalize legacy VOI path fields to contract v1 at import and reindex using §VOI path compatibility. Preserve source files and original snapshots; reject ambiguous or unsafe legacy paths in preview. | M |
| IMP-17 | Every successful index starts the full-hash job (IMP-09) in the background for the files not hashed yet; it never delays or fails the index, and it is skipped while a hash job of the project runs. Measured on PanTS (17,802 files, 318 GB): minutes (PLATFORM.md §Decision register, W1-P). | M |

## Implementation notes (IMP-15, ADR-0025 §2)

- Opt-in in the wizard's Detect step for `metadata-v1` ("Reconstruct DICOM tags…"); stored in the snapshot's `source.json` options, so a re-index does the same. Needs the project's derived root (`derived-root-required` → choose one, then the preview runs again).
- The index job maps the row fields with a header home (`backend/app/ingest/sidecars.py` `TAGS`: dates, times, UIDs, kVp, window, rescale, series/study descriptions, manufacturer, kernel, MR timing…) to a DICOM JSON Model with `_provenance: {source: "metadata-v1-import", fidelity: "partial", generated_at}` and an `_omitted` note; patient fields are never mapped. One file per scan, `{DERIVED}/{project}/imports/{import_id}/sidecars/{image name}.dicom.json`, written by the job workers; every item of the scan gets that `DERIVED:` ref as `dicom_sidecar`. A row whose `dicom_sidecar` already resolves keeps it. A row with no mappable field gets none.
- The "DICOM tags" of the Inspector's Info section show a "Reconstructed … partial" notice for these.

## Input files (contract v1, from the v2 converter/preprocessor)

**Core** = the fields below marked ✓ plus `phase`, `seg_path`, `side`, `image_path`, `mask_path`, their legacy VOI aliases below, and `modality`. Only core fields have fixed meaning.
**Every other field** (including `group` if present) is a study variable, profiled and typed on import (VARIABLES.md, ADR-0011).

### `metadata.jsonl`: one line per converted scan

| Field | Req | Use |
|---|---|---|
| `case_id` | ✓ | URL-safe slug (SRC-08); `case_\d{5}` is the default identity template |
| `scan_idx` | ✓ | Scan index within case (string, e.g. `01`) |
| `filename` or `relative_path` or `nifti_file` | ✓ | Identity: first non-empty of the three. Image location: `relative_path` → `nifti_file` (absolute legacy) → `nifti/{filename}` |
| `patient_id`, `dataset_id`, `modality` | | Display; `modality` gates CT-only defaults (VW-05, RAD); parsed into `Item.modality` as a DICOM code and also kept in `extra` |
| `mri_image_component` | | MR complex image component written by the converter; parsed into `Item.image_component` (DATA_MODEL §Item) and also kept in `extra` |
| `study_uid`, `series_uid` | | Provenance (advanced) |
| `phase`, `curated_phase`, `canonical_phase`, `phase_guess`, `phase_guess_confidence` | | Phase resolution (below) |
| `seg_path` | | Explicit SEG; else convention `seg/{filename minus _0000}`. With `seg_labels`, a folder: a mask set (ADR-0036) |
| `seg_labels` *(v1.2)* | | Mask set only: `{member name: label value}` for the binary NIfTI files in the `seg_path` folder; set by `nifti-files` (SOURCES §NIfTI files) |
| `status`, `planned_conversion`, `curated_keep` | | Upstream skip/exclude (IMP-07) |
| `dicom_sidecar` *(v1.1)* | | Ref to the DICOM JSON sidecar (DCM-04); a path relative to the import root (a workspace dataset's `sidecars/…`) becomes a ref under the import's alias, like `relative_path` (AUD-A2-04) |
| `source_kind` *(v1.1)* | | `dicom` \| `nifti` \| `npy`; set by adapters and the converter |

### `phase.json`: optional phase overrides

```jsonc
{ "schema_version": 1, "updated_at": "…",
  "phases": [ { "case_id": "case_00001", "scan_idx": "01", "phase": "NP" } ] }
// legacy form also accepted: { "phase_by_filename": { "01_case_00001_0000.nii.gz": "NP" } }
```

### `voi/voi_catalog.jsonl`: one line per VOI crop

| Field | Req | Use |
|---|---|---|
| `voi_id` | | Stable VOI ID if present |
| `case_id`, `scan_idx` | ✓ | Link to parent scan |
| `side` | ✓ | `L` / `R` (also accepts `sideL`/`sideR`, `_L`/`_R`); `-` for an unpaired organ (VOI-17) |
| `image_path`, `mask_path` | ✓ / | VOI image / mask, relative to data root |
| `phase` | | Informational; phase is **never** inferred from folders. `{group}` path segments are ignored |
| any metrics | | Kept in `extra` |

### VOI path compatibility (IMP-16)

New catalogs use `image_path` and `mask_path`, with POSIX paths relative to **DatasetID**, including `voi/` when needed. Example:

```json
{"case_id":"case_00001","scan_idx":"01","side":"L","image_path":"voi/images/case_00001/crop.npy","mask_path":"voi/mask/case_00001/crop.npy","axis_order":"xyz","spacing":[0.8,0.8,1.5]}
```

- Accept old `voi_image_path` / `voi_mask_path` when the corresponding canonical field is empty. Canonical fields take precedence and always resolve from DatasetID.
- A row without canonical paths that lists both `voi_image_nii_path` and `voi_mask_nii_path` (NIfTI copies of `.npy` crops) uses that pair instead of the `.npy` fields: NIfTI carries its own geometry, and tasks that read masks need NIfTI. Half a pair falls back to the `.npy` fields.
- For each legacy field, check exactly two locations: DatasetID + path, and DatasetID/voi + path. One existing file selects that location; two different existing files reject the row with an explicit-path action. No recursive filename search, parent-directory search, or pairing based on filenames. An absolute legacy path must already belong to DatasetID; a path already prefixed `voi/` is resolved once.
- Both candidates pass the same alias-root, allowed-root and symlink guards as all source reads. Missing files keep their reference for indexing QC; paths that escape the root are rejected. Backslashes in legacy paths are accepted as separators.
- Preview counts accepted rows; rows with parse errors or missing required fields are omitted, not indexed. Reindex repeats the normalization on the original snapshot. No source metadata or image bytes are rewritten.
- Path detection does not infer NumPy geometry: new `.npy` catalogs must provide `axis_order` and `spacing` (SRC-12). Identity fields must match the parent scan exactly, including zero padding in `scan_idx`.

## Phase resolution

Resolution order: `phase.json` override → `curated_phase` → `canonical_phase` → `phase` → active `analyzer.phase` run (ANZ-04) → `phase_guess` → `UNK`.
The chosen value is kept as `raw_phase` and normalized with the project's `phase_vocabulary` + `phase_mapping` (PRJ-16 packs). Table below = **ccRCC preset**: **NC · CMP · NP · EP · UNK** (NC = non-contrast, CMP = corticomedullary, NP = nephrographic, EP = excretory, UNK = unknown):

| Raw (case-insensitive) | Canonical |
|---|---|
| `NC`, `NONCONTRAST`, `NON-CONTRAST` | `NC` |
| `ART`, `ARTERIAL`, `CMP`, `CORTICOMEDULLARY` | `CMP` |
| `VEN`, `VENOUS`, `NP`, `NEPHROGRAPHIC`, `PORTAL` | `NP` |
| `EP`, `DELAY`, `DELAYED`, `EXC`, `EXCRETORY` | `EP` |
| empty, `UNDEFINED`, `UNKNOWN`, `N/A`, `NONE` | `UNK` |

Mapping ART→CMP and VEN→NP was clinically confirmed by the project owner (2026-09-23).

`phase_source` records which field won. This resolution runs at index time only; a native phase selection (PHASE.md, PHS-03) never changes the index either — it joins on top at read time and wins when present.

## QC warning codes

The live warning list and badges follow the effective item state. A known phase selected in the
project resolves the import's phase ambiguity. An indexed mask resolves the missing imported
segmentation warning. The underlying import warnings stay in the index snapshot.

| Code | Severity | Meaning |
|---|---|---|
| `missing_path` | error | Referenced file does not exist |
| `unreadable_file` | error | Exists but cannot be opened or has an invalid header |
| `outside_root` | error | Resolves outside its alias root or `ALLOWED_DATA_ROOTS` |
| `missing_seg` | warning | Scan has no SEG |
| `missing_voi_image` / `missing_voi_mask` | warning | VOI part missing |
| `missing_affine` | warning | No usable affine |
| `affine_mismatch` / `shape_mismatch` | error | Mask geometry ≠ image geometry |
| `ambiguous_phase` | warning | Resolved to `UNK`, or conflicting sources; not for `nifti-files` rows without a phase (UNK by design, SRC-04) |
| `ambiguous_side` | warning | Side unparseable, or both sides map to the same file |
| `duplicate_row_identity` | error | Two rows produce the same `item_id` |
| `fingerprint_changed` | warning | File changed since indexing |
| `unsupported_format` | info | File ignored: a row names a file that is not NIfTI or NumPy (e.g. `.mha`); the image or mask counts as absent (SRC-02) |
| `ambiguous_axis_order` | error | NumPy array without a decisive axis order: a catalog `axis_order` other than `xyz`/`zyx` (SRC-12) |
| `conversion_failed` | warning | A converter row with `status: failed` in an incomplete dataset: the item is `excluded_upstream`; the message keeps the converter's reason (DCM-34) |
| `conversion_pending` | warning | A converter row with `status: pending` or `waiting_for_resources`: not converted yet; the item is `excluded_upstream` until a complete dataset is imported (DCM-34) |

Warning record: `{code, severity, item_id?, case_id?, seg_id?, field?, path_ref?, message, detected_at}`. Mask warnings (`missing_seg`, `shape_mismatch`, `affine_mismatch`, …) carry the segmentation set (ADR-0015).
