# nnU-Net segmentation: P7e implementation and acceptance (archive)

Scope: the P7e implementation waves, the GPU host inventory of 2026-10-21, the historical P7e runner invocation and the P7e acceptance record, moved verbatim from `domain/SEGMENTATION.md` on 2026-12-19.
Read when: never, unless a task says so (frozen history; requirements in SEGMENTATION.md, runner configuration in SEGMENTATION_RUNTIMES.md, TST-21 commands in ops/TESTING.md).
Depends: domain/SEGMENTATION.md.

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

## Host runner, P7e invocation (historical)

Activate `torch`, set `nnUNet_results=/home/alonso/nnUNet_models/nnUNet_results`, and configure the approved pool through SEGMENTATION_RUNTIMES.md; the P7e invocation below is historical and does not admit unconfigured GPU jobs. Previously, expose two to four operator-approved devices with `CUDA_VISIBLE_DEVICES`. Start only one segmentation runner:

```bash
python scripts/rw-runner.py --workspace <WORKSPACE_HOST> --plugins "$PWD/plugins" --tasks segment.nnunet --concurrency 1
```

## P7e acceptance record

TST-21 passed on `john-gpinedo` on 2026-10-21 with nnU-Net v2 2.8.1. The one-case run completed on GPU 0; the two-case run used upstream `num_parts=2` concurrently on GPUs 0 and 6. Both registered new segmentation sets after official postprocessing, and SHA-256 comparison reported no changes across all 191 synthetic source files. The repeatable command is `cd backend && PYTHONPATH=.. .venv/bin/python -m tools.nnunet_acceptance --results-root <nnUNet_results> --runner-python <nnU-Net env>/bin/python --items N --gpus 0,6` for `N=1` and `N=2`.
