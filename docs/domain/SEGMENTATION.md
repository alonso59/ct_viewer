# nnU-Net segmentation generation

Scope: generation of immutable segmentation sets with nnU-Net v2; model profiles, GPU partitioning, validation and indexing.
Read when: configuring or implementing `segment.nnunet`, running it on a GPU host, or consuming its outputs.
Depends: ADR-0015, ADR-0016, ADR-0032, TASKS.md, PROJECT_FORMAT.md, ops/DEPLOYMENT.md.

## Boundary

This phase generates masks and registers them as task-produced segmentation sets. It does not edit, correct, merge or overwrite masks. Training, model installation, VOI extraction and other segmentation pipelines are separate phases.

## Requirements

| ID | Requirement | Pri |
|---|---|---|
| SEG-01 | `segment.nnunet` is a first-party, project-scoped external task with item input and mask output. It runs in the existing host conda environment through TSK-11; nnU-Net, torch and CUDA stay outside the OCI image. | M |
| SEG-02 | An operator registers versioned model profiles under the trusted runner's `plugins/nnunet/profiles/`. The validated catalog supplies stable IDs, titles, availability/reasons and a generation fingerprint; an invalid profile cannot disable valid siblings. Browser requests supply IDs, never executable names, arbitrary arguments or host paths. | M |
| SEG-03 | A profile records the dataset name/ID, channels, normalized output labels, exactly one prediction configuration (trainer, plans, configuration, folds and checkpoint), optional upstream postprocessing, CPU worker limits and a fingerprint of every model artifact. Multi-configuration profiles are refused in this phase. Invalid or missing artifacts make the profile unavailable. | M |
| SEG-04 | Preflight accepts ready NIfTI items whose modality and channel count match the profile. This phase supports one image channel per item; unsupported formats, missing files and blocking geometry warnings are skipped through TSK-04. | M |
| SEG-05 | Pending items are staged as read-only symlinks in the queue job using opaque case tokens and nnU-Net channel suffixes (`_0000`). A mapping file relates tokens to `item_id`; source and existing masks are never renamed or written. | M |
| SEG-06 | The plugin invokes official nnU-Net v2 entry points for prediction, including fold ensembling, and postprocessing. It does not reimplement preprocessing, sliding-window prediction, fold ensembling, resampling or export. Profile validation resolves integer class labels or region labels with `regions_class_order` from nnU-Net v2 `dataset.json`, or fails closed. | M |
| SEG-07 | Prediction uses `P = min(pending items, visible GPUs, requested cap)` concurrent `nnUNetv2_predict` processes. Each gets one `CUDA_VISIBLE_DEVICES` value and the same input with `-num_parts P -part_id K`. The task requests 1–4 GPUs (default 2); optional physical IDs 0..6 are resolved to approved UUIDs using fresh inventory. Allocation authority depends on the deployment (ADR-0034). | M |
| SEG-08 | The runner uses `--concurrency 1` for `segment.nnunet`. Per-process preprocessing/export worker counts come from the profile so multiple GPUs cannot multiply CPU or RAM use without a declared bound. The UI may lower the GPU cap and choose only approved devices; local/server attempts share one conservative host allocation slot. | M |
| SEG-09 | Each part writes to its own scratch output. Successful parts are merged without overwriting, optional postprocessing consumes only complete case artifacts, and final masks are geometry-checked against their input before atomic publication inside the run's `output_dir`. | M |
| SEG-10 | Each valid final mask emits one TSK-07 `ok` item output with value-to-name labels. TSK-09 registers all successful masks under one new `seg_id`, appends provenance to the derived ledger and rebuilds the index; imported and earlier task sets remain unchanged. | M |
| SEG-11 | A part failure marks only its assigned items failed when the remaining pipeline can still finish. Cancel terminates every child process. Resume stages only non-`ok` items and uses upstream continue behavior without rewriting registered outputs. | M |
| SEG-12 | `run.json` records the task/profile/settings hashes, input fingerprints, nnU-Net/torch/CUDA versions, visible GPU identifiers, effective official commands without absolute patient paths, model fingerprints, part assignment and final output hashes. | M |
| SEG-13 | Runtime network access is unnecessary and forbidden by R5. Logs and errors use case tokens or item IDs, never absolute patient paths at info level. | M |
| SEG-14 | Each supervised run pins its task manifest, selected profile/model fingerprints, full input hashes and committed output hashes. Validate the identity before allocation, at launch and before resume. Refuse changed/missing inputs, profiles, model artifacts or committed outputs without launching inference or overwriting results; a changed model requires a new logical run. A resume that accepts a changed task manifest (TSK-18) pins the current manifest in its place; the model, inputs and committed outputs stay pinned. | M |
| SEG-15 | Dispatch bounded batches with at most one case per effective GPU. Every prediction and declared postprocessing step still uses the official nnU-Net pipeline. Publish and index complete geometry-validated cases after each batch; pause preserves committed cases and restarts incomplete ones on resume. An unregistered orphan output is retained without overwrite and receives a distinct replacement filename. This bounds in-flight work at the cost of reloading the model between batches. | M |

## Model profile

```jsonc
{
  "profile": 1,
  "id": "kidney-d820",
  "title": "Kidney model (Dataset820)",
  "dataset": "Dataset820_Name",
  "channels": {"0": "CT"},
  "labels": {"1": "kidney", "2": "tumor"},
  "predictors": [
    {"configuration": "3d_fullres", "trainer": "nnUNetTrainer",
     "plans": "nnUNetPlans", "folds": [0, 1, 2, 3, 4],
     "checkpoint": "checkpoint_final"}
  ],
  "postprocessing": null,
  "processes": {"preprocessing_per_gpu": 2, "export_per_gpu": 2},
  "artifacts_sha256": "..."
}
```

`configure.py` inspects `nnUNet_results`, `dataset.json` and, when present, `inference_instructions.txt` / `inference_information.json`; it writes structured fields, never a shell command. The checked-in example profile uses fake paths and model metadata only.

## Run sequence

1. The generic Tasks flow validates settings, selection, derived root and a fresh runner heartbeat.
2. The plugin validates the chosen profile and stages only pending items.
3. The predictor fans out with the official part flags across the visible GPU pool; nnU-Net performs the configured fold ensemble.
4. The plugin merges part artifacts, then runs the profile's official postprocessing stage when declared.
5. Final geometry checks publish per-item mask outputs; the existing task driver creates and indexes one segmentation set.

## Implementation plan

All five waves were completed in P7e on 2026-10-21.

| Wave | Deliverable | Verification |
|---|---|---|
| 1 | Profile schema/configurator, manifest and startup diagnostics | Invalid profile/artifact/label fixtures fail closed; no arbitrary argv/path from the API |
| 2 | Single-GPU staging and official prediction wrapper | Fake nnU-Net executable proves names, commands, cancellation, partial failures, resume and source immutability |
| 3 | Multi-GPU partition controller | Fake GPUs prove disjoint `part_id` assignment, bounded workers and deterministic merge |
| 4 | Output geometry/provenance and task registration | Backend test registers one new set, reindexes it and leaves imported masks byte-identical |
| 5 | Generic Tasks UI integration and GPU-host acceptance | One item then a batch; two or more GPUs when available; masks open in the viewer; TST-21 |

## GPU host inventory (observed 2026-10-21)

- Access: `ssh john-gpinedo`; hostname `john`.
- Environment: `conda activate torch`; nnU-Net v2 2.8.1, PyTorch 2.6.0, CUDA runtime 12.6.
- Capacity: eight NVIDIA A40 GPUs with 46,068 MiB each, 64 logical CPUs and 503 GiB RAM. The inventory records capacity, not permission to reserve every GPU.
- Training results root: `/home/alonso/Documents/radio-path-ccrcc/data/nnUNet_results` (retained unchanged).
- Runtime results root: `/home/alonso/nnUNet_models/nnUNet_results`. It contains a compact inference-only installation rather than cross-validation predictions.
- `Dataset220_KiTS2023`: selected first production profile; `nnUNetTrainer`, `nnUNetResEncUNetXLPlans`, `3d_fullres`, folds 0–4, plus official inference information and postprocessing. Its saved instructions contain an obsolete `radio-ccrcc` path; the profile resolves artifacts below the configured runtime results root.
- `Dataset320_TCGA_KIRC`: `nnUNetTrainer`, `nnUNetResEncUNetPlans`, `3d_fullres`, folds 0–4. Validation probabilities and summaries exist, but an official best-configuration/postprocessing record has not been generated.

## Approved P7d policy

- The first implementation exposed only `Dataset220_KiTS2023`; `Dataset320_TCGA_KIRC` (profile `tcga-kirc-dataset320`, no postprocessing step) is now selectable beside it. The task form lists every profile the runner validates.
- The operator's deployment file sets how many GPUs one run may use, up to every approved GPU of the server (ADR-0076). Without explicit GPUs a run takes up to that many ready devices; the effective count can be lower when fewer items are pending.
- Keep preprocessing and export workers at 2 per GPU unless GPU-host acceptance shows a lower bound is required.

## Host runner

P7g admission follows OPS-16..20 and ADR-0034; configured local/server backends require effective capability checks and production acceptance. The P7e commands/record below are historical inference evidence, not proof of P7g safety. Current progress: SEGMENTATION_JOB_PLAN.md.

Activate `torch`, set `nnUNet_results=/home/alonso/nnUNet_models/nnUNet_results`, and configure the approved pool through SEGMENTATION_RUNTIMES.md; the P7e invocation below is historical and does not admit unconfigured GPU jobs. Previously, expose two to four operator-approved devices with `CUDA_VISIBLE_DEVICES`. Start only one segmentation runner:

```bash
python scripts/rw-runner.py --workspace <WORKSPACE_HOST> --plugins "$PWD/plugins" --tasks segment.nnunet --concurrency 1
```

The runner executes `plugins/nnunet/check.py` before advertising the task. A missing command, model artifact/hash mismatch or invalid GPU pool leaves the plugin in `needs_runner` instead of accepting jobs.

## P7e acceptance record

TST-21 passed on `john-gpinedo` on 2026-10-21 with nnU-Net v2 2.8.1. The one-case run completed on GPU 0; the two-case run used upstream `num_parts=2` concurrently on GPUs 0 and 6. Both registered new segmentation sets after official postprocessing, and SHA-256 comparison reported no changes across all 191 synthetic source files. The repeatable command is `cd backend && .venv/bin/python -m tools.nnunet_acceptance --items N --gpus 0,6 --gpu-cap 2` for `N=1` and `N=2`.
