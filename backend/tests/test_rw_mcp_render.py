"""The montage renderer of the agent image tools (CTF-25), on synthetic volumes."""

from __future__ import annotations

import base64
import importlib.util
import io
import json
import re
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any

import nibabel as nib
import numpy as np
import pytest
from PIL import Image

from app.imaging import thumbnails

RENDERER = Path(__file__).parents[2] / "scripts/rw-mcp-render.py"
LPS = np.diag([-1.0, -1.0, 1.0, 1.0])

spec = importlib.util.spec_from_file_location("rw_mcp_render", RENDERER)
assert spec is not None and spec.loader is not None
renderer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(renderer)


def save(path: Path, data: np.ndarray, affine: np.ndarray) -> Path:
    nib.save(nib.Nifti1Image(data, affine), path)
    return path


def patch(path: Path, offset: int, fmt: str, *values: float) -> None:
    """Edit the stored header: nibabel would tidy these values when saving."""
    raw = bytearray(path.read_bytes())
    struct.pack_into(fmt, raw, offset, *values)
    path.write_bytes(raw)


def request(image: Path, mask: Path | None, *, qc: bool = False, **options: Any) -> dict[str, Any]:
    return {
        "project": "demo", "item": "case_1", "seg": "main", "image": str(image),
        "mask": str(mask) if mask else None, "qc": qc, "options": options,
    }  # fmt: skip


def render(image: Path, mask: Path | None, **options: Any) -> tuple[str, list[np.ndarray]]:
    return decode(renderer.render(request(image, mask, **options)))


def decode(content: list[dict[str, str]]) -> tuple[str, list[np.ndarray]]:
    info, *images = content
    sheets = [Image.open(io.BytesIO(base64.b64decode(block["data"]))) for block in images]
    return info["text"], [np.asarray(sheet.convert("RGB")).astype(int) for sheet in sheets]


def run(image: Path, mask: Path, **options: Any) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(RENDERER)],
        input=json.dumps(request(image, mask, **options)),
        text=True,
        capture_output=True,
        timeout=30,
        check=False,
    )


def tiles(sheet: np.ndarray, width: int, height: int) -> tuple[np.ndarray, np.ndarray]:
    """The CT and overlay tiles of a montage's first slice."""
    top = sheet[20 : 20 + height]
    return top[:, 4 : 4 + width], top[:, 8 + width : 8 + 2 * width]


def magenta(tile: np.ndarray) -> np.ndarray:
    return np.argwhere((tile[..., 0] > 180) & (tile[..., 1] < 80) & (tile[..., 2] > 180))


def test_every_plane_uses_the_app_layout_and_marks_the_label(tmp_path: Path) -> None:
    ras = np.zeros((48, 48, 48), dtype="int16")
    ras[32:42, 34:44, 36:46] = 300  # patient right, anterior, superior
    ras[4:8, 4:8, 4:8] = 120  # and a fainter block in the opposite corner
    stored = ras.transpose(2, 0, 1)[:, ::-1, ::-1]
    affine = np.array([[0, -1.0, 0, 47], [0, 0, -1, 47], [1, 0, 0, 0], [0, 0, 0, 1]])
    image = save(tmp_path / "image.nii", stored, affine)
    mask = save(tmp_path / "mask.nii", (stored == 300).astype("uint8"), affine)
    for plane, axis, start in (("axial", 2, 41), ("coronal", 1, 39), ("sagittal", 0, 37)):
        text, (sheet,) = render(image, mask, plane=plane, start=start, count=1)
        assert f"{plane.title()} images: {start}." in text
        ct, overlay = tiles(sheet, 192, 192)
        expected = thumbnails._display(np.take(ras, start - 1, axis)) == 300
        block = expected.repeat(4, axis=0).repeat(4, axis=1)
        rows, columns = np.nonzero(block)
        assert ct[block].mean() > 240 and ct[~block].mean() < 120
        assert np.ptp(ct[block], axis=1).max() < 20
        assert (overlay[block][:, 1] - overlay[block][:, 0]).mean() > 50
        assert np.abs(overlay[~block] - ct[~block]).mean() < 3
        left, right, top, bottom = re.findall(r"(?:left|right|top|bottom) ([RLAPSI])\b", text)
        assert (left if columns.mean() < 96 else right) in "RAS"
        assert (top if rows.mean() < 96 else bottom) in "RAS"
        _, (sheet,) = render(
            image, mask, plane=plane, start=start, count=1, region=[0, 0, 0.5, 0.5]
        )
        corner = expected[:24, :24].repeat(8, axis=0).repeat(8, axis=1)
        ct, _ = tiles(sheet, 192, 192)
        assert ct[corner].mean() > 240 and ct[~corner].mean() < 120


def test_grids_must_match_within_the_app_tolerance(tmp_path: Path) -> None:
    shape = (512, 6, 6)
    spacing = np.diag([-0.703125, -0.703125, 1, 1])
    spacing[0, 3] = 360  # the reoriented origin is near 0, where a relative tolerance is no help
    image = save(tmp_path / "image.nii", np.zeros(shape, "int16"), spacing)
    rounded, shifted = spacing.copy(), spacing.copy()
    rounded[[0, 1], [0, 1]] = -0.70312
    shifted[2, 3] = 1
    labels = np.ones(shape, "uint8")
    render(image, save(tmp_path / "rounded.nii", labels, rounded))
    flipped = nib.as_closest_canonical(nib.Nifti1Image(labels, spacing))
    nib.save(flipped, tmp_path / "flipped.nii")
    render(image, tmp_path / "flipped.nii")
    refused = run(image, save(tmp_path / "shifted.nii", labels, shifted))
    assert refused.returncode == 1 and "grids differ" in refused.stdout


def test_a_header_without_orientation_is_drawn_as_stored_with_a_warning(tmp_path: Path) -> None:
    data = np.zeros((40, 40, 4), dtype="int16")
    data[2:6] = 300
    image = save(tmp_path / "image.nii", data, np.eye(4))
    mask = save(tmp_path / "mask.nii", (data > 0).astype("uint8"), LPS)  # only the shapes compare
    patch(image, 252, "<2h", 0, 0)  # qform_code, sform_code
    text, (sheet,) = render(image, mask, plane="axial", start=1, count=1)
    assert "left/right is not reliable" in text
    ct, overlay = tiles(sheet, 192, 192)
    assert ct[:, 100:].mean() > ct[:, :92].mean() + 20
    tint = np.abs(overlay - ct)
    assert tint[:, 100:].mean() > tint[:, :92].mean() + 5


def test_a_tiny_island_is_outlined_on_both_tiles(tmp_path: Path) -> None:
    labels = np.zeros((512, 512, 6), dtype="uint8")
    labels[100:102, 380:382, 2] = 1
    image = save(tmp_path / "image.nii", np.zeros_like(labels, "int16"), np.eye(4))
    mask = save(tmp_path / "mask.nii", labels, np.eye(4))
    text, (axial, *_) = render(image, mask, qc=True)
    assert "Axial images: 3." in text
    for tile in tiles(axial, 192, 192):
        found = magenta(tile)
        assert len(found) and np.ptp(found, axis=0).max() < 10
        assert found.mean(axis=0) == pytest.approx([131 * 192 / 512, 411 * 192 / 512], abs=2)


def test_mask_qc_locates_an_island_cavity_and_volume_edge(tmp_path: Path) -> None:
    labels = np.zeros((20, 20, 20), dtype="uint8")
    labels[2:12, 2:12, :10] = 1
    labels[5:7, 5:7, 3:5] = 0
    labels[15, 15, 15] = 1
    thick = np.diag([1.0, 1.0, 2.0, 1.0])
    image = save(tmp_path / "image.nii", np.zeros_like(labels, "int16"), thick)
    mask = save(tmp_path / "mask.nii", labels, thick)
    result = run(image, mask, qc=True, small_component_ml=0.01)
    assert result.returncode == 0, result.stdout + result.stderr
    text, sheets = decode(json.loads(result.stdout))
    assert text.startswith("Project demo. Series case_1. Mask set: main.")
    assert "Label 1: 1.986 mL" in text
    assert "Components: 2. Below 0.01 mL: 1." in text
    assert "0.002 mL at axial 16-16 coronal 16-16 sagittal 16-16." in text
    assert "Enclosed background cavities (foreground union): 1, 0.016 mL" in text
    assert "0.016 mL at axial 4-5 coronal 6-7 sagittal 6-7." in text
    assert "I at 1 (100 voxels)" in text
    assert "Axial images: 1, 4, 5, 16." in text
    assert len(sheets) == 3


def test_mask_qc_shows_equal_islands_and_counts_those_left_out(tmp_path: Path) -> None:
    labels = np.zeros((12, 12, 40), dtype="uint8")
    labels[1:4, 1:11, 15:25] = labels[8:11, 1:11, 15:25] = 1
    for z in (2, 6, 33, 37):
        labels[6, 6, z] = 1
    image = save(tmp_path / "image.nii", np.zeros_like(labels, "int16"), LPS)
    mask = save(tmp_path / "mask.nii", labels, LPS)
    text, _ = render(image, mask, qc=True, small_component_ml=0.01)
    assert "Components: 6. Below 0.01 mL: 4." in text
    assert "Axial images: 3, 7, 20, 34, 38." in text
    labels[6, 6, 10] = 1
    text, _ = render(
        image, save(tmp_path / "five.nii", labels, LPS), qc=True, small_component_ml=0.01
    )
    assert text.count("0.001 mL at axial") == 4 and "Not listed: 1 more." in text


def test_mask_qc_draws_twelve_positions_and_names_the_rest(tmp_path: Path) -> None:
    labels = np.zeros((8, 8, 64), dtype="uint8")
    for label in range(1, 15):
        labels[3, 3, 4 * label] = label
    labels[2:5, 2:5, 58:61] = 15
    labels[3, 3, 59] = 0  # an enclosed cavity comes before the components
    image = save(tmp_path / "image.nii", np.zeros_like(labels, "int16"), LPS)
    text, _ = render(image, save(tmp_path / "mask.nii", labels, LPS), qc=True)
    assert "Axial images: 5, 9, 13, 17, 21, 25, 29, 33, 37, 41, 45, 60." in text
    assert "Left out of the axial montage (limit 12): 49, 53, 57." in text


def test_an_oversized_mask_still_shows_the_ends_of_its_label(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(renderer, "MAX_QC_VOXELS", 100)
    labels = np.zeros((20, 20, 40), dtype="uint8")
    labels[4, 5, 6] = labels[12, 13, 30] = 1
    image = save(tmp_path / "image.nii", np.zeros_like(labels, "int16"), np.eye(4))
    mask = save(tmp_path / "mask.nii", labels, np.eye(4))
    text, _ = render(image, mask, qc=True)
    assert "Component analysis skipped" in text and "cavity check skipped" in text
    assert "Axial images: 7, 31." in text


def test_mask_qc_stops_analysing_at_the_total_limit_of_a_call(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    labels = np.zeros((10, 10, 40), dtype="uint8")
    for label in (1, 2):  # two boxes of 5 x 5 x 30 voxels
        labels[label, 1, 5 * label] = labels[label + 4, 5, 5 * label + 29] = label
    image = save(tmp_path / "image.nii", np.zeros_like(labels, "int16"), LPS)
    mask = save(tmp_path / "mask.nii", labels, LPS)
    monkeypatch.setattr(renderer, "MAX_QC_TOTAL", 1000)
    text, _ = render(image, mask, qc=True)
    assert text.count("Components: 2.") == 1 and text.count("Component analysis skipped") == 1
    assert "cavity check skipped" in text
    assert "Axial images: 6, 11, 35, 40." in text
    monkeypatch.setattr(renderer, "MAX_QC_TOTAL", 1500)
    assert render(image, mask, qc=True)[0].count("Components: 2.") == 2


def test_scaled_labels_are_read_and_one_label_of_many_can_be_checked(tmp_path: Path) -> None:
    labels = np.zeros((41, 4, 4), dtype="uint8")
    labels[:, 1, 1] = np.arange(41)
    image = save(tmp_path / "image.nii", np.zeros_like(labels, "int16"), np.eye(4))
    mask = save(tmp_path / "mask.nii", labels, np.eye(4))
    patch(mask, 112, "<2f", 0.99999, 0)  # scl_slope, scl_inter
    assert not np.array_equal(np.asanyarray(nib.load(mask).dataobj), labels)
    text, _ = render(image, mask, qc=True, label=6)
    assert "Label 6: 0.001 mL; axial 2-2 coronal 2-2 sagittal 7-7." in text
    text, _ = render(image, mask, plane="axial", start=2, count=1)
    colors = re.findall(r"\b\d+ RGB(\(.+?\))", text)
    assert len(colors) == 32 and len(set(colors[:12])) == 12
    with pytest.raises(ValueError, match="up to 32"):
        render(image, mask, qc=True)


@pytest.mark.parametrize("value", [np.nan, np.inf, 1.5, -1, 70000])
def test_masks_without_integer_labels_are_refused(tmp_path: Path, value: float) -> None:
    labels = np.zeros((6, 6, 6), dtype="float32")
    labels[2, 2, 2] = value
    image = save(tmp_path / "image.nii", np.zeros((6, 6, 6), "int16"), np.eye(4))
    mask = save(tmp_path / "mask.nii", labels, np.eye(4))
    for qc in (False, True):
        with pytest.raises(ValueError, match="finite integers in 0-65535"):
            render(image, mask, qc=qc)


def test_volume_forms_that_are_read_or_refused(tmp_path: Path) -> None:
    single = save(tmp_path / "single.nii", np.zeros((8, 8, 8, 1), "int16"), np.eye(4))
    patch(single, 80, "<3f", 1, 1, 9)  # pixdim that disagrees with the affine
    assert "Grid: [8, 8, 8]. Spacing (mm): [1.0, 1.0, 1.0]." in render(single, None)[0]
    series = save(tmp_path / "series.nii", np.zeros((8, 8, 8, 2), "int16"), np.eye(4))
    rgb = np.zeros((8, 8, 8), dtype=[("R", "u1"), ("G", "u1"), ("B", "u1")])
    color = save(tmp_path / "color.nii", rgb, np.eye(4))
    flat = save(tmp_path / "flat.nii", np.zeros((8, 8, 8), "int16"), np.eye(4))
    patch(flat, 280, "<4f", 0, 0, 0, 0)  # srow_x: a singular affine
    broken = save(tmp_path / "broken.nii", np.zeros((8, 8, 8), "int16"), np.eye(4))
    patch(broken, 280, "<f", np.nan)
    for path in (series, color, flat, broken):
        with pytest.raises(ValueError, match="Visual review requires"):
            render(path, None)


def test_slice_ranges_are_checked_from_one(tmp_path: Path) -> None:
    image = save(tmp_path / "image.nii", np.zeros((8, 8, 8), "int16"), np.eye(4))
    text, _ = render(image, None, plane="axial", start=8)
    assert "Axial images: 8." in text
    for options, message in (
        ({"start": 0}, "start must be an integer in 1-8"),
        ({"start": 7, "count": 3}, "valid slices 1-8"),
    ):
        with pytest.raises(ValueError, match=message):
            render(image, None, plane="axial", **options)
