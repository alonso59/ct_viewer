"""A synthetic CT and its mask for first use, written once into the application state.

Generated, so it carries no patient and needs no licence: a body outline, two kidneys and a
lesion in one of them, at 1 x 1 x 2.5 mm. Labels: 1 kidney, 2 lesion.
"""

from __future__ import annotations

import os
from pathlib import Path

import nibabel as nib
import numpy as np

SHAPE = (128, 128, 48)
SPACING = (1.0, 1.0, 2.5)
IMAGE = "image/sample_ct.nii.gz"
MASK = "mask/sample_ct_mask.nii.gz"


Grid = tuple[np.ndarray, ...]


def _ellipsoid(grid: Grid, centre: tuple[float, ...], radii: tuple[float, ...]) -> np.ndarray:
    inside = np.zeros(grid[0].shape, dtype=np.float32)
    for g, c, r in zip(grid, centre, radii, strict=True):
        inside += ((g - c) / r) ** 2
    return inside <= 1.0


def _volumes() -> tuple[np.ndarray, np.ndarray]:
    grid = np.meshgrid(*(np.arange(n, dtype=np.float32) for n in SHAPE), indexing="ij")
    rng = np.random.default_rng(20261130)
    ct = np.full(SHAPE, -1000, dtype=np.float32)
    body = _ellipsoid(grid, (64, 64, 24), (56, 44, 40))
    ct[body] = 40 + rng.normal(0, 12, int(body.sum()))
    mask = np.zeros(SHAPE, dtype=np.uint8)
    for x in (40, 88):
        kidney = _ellipsoid(grid, (x, 72, 24), (11, 16, 12))
        ct[kidney] = 150 + rng.normal(0, 15, int(kidney.sum()))
        mask[kidney] = 1
    lesion = _ellipsoid(grid, (88, 66, 26), (6, 6, 4))
    ct[lesion] = 70 + rng.normal(0, 10, int(lesion.sum()))
    mask[lesion] = 2
    return ct.astype(np.int16), mask


def _save(img: nib.Nifti1Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp.nii.gz")
    nib.save(img, tmp)
    tmp.replace(path)


def ensure(folder: Path) -> tuple[Path, Path]:
    """The sample's image and mask under `folder`, written on first use."""
    image, mask = folder / IMAGE, folder / MASK
    if not (image.is_file() and mask.is_file()):
        ct, labels = _volumes()
        affine = np.diag([*SPACING, 1.0])
        _save(nib.Nifti1Image(ct, affine), image)
        _save(nib.Nifti1Image(labels, affine), mask)
    return image, mask
