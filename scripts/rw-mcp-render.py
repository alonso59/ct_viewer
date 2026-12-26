"""Render visual QC in the Workbench imaging environment."""

from __future__ import annotations

import base64
import io
import json
import math
import sys
from typing import Any, cast

import nibabel as nib
import numpy as np
from nibabel.filebasedimages import ImageFileError
from nibabel.spatialimages import HeaderDataError
from PIL import Image, ImageDraw
from scipy import ndimage  # type: ignore[import-untyped]

# (axis across, horizontal axis, vertical axis); tiles show the in-plane axes reversed.
PLANES = {"axial": (2, 0, 1), "coronal": (1, 0, 2), "sagittal": (0, 1, 2)}
FACES = [("L", "R"), ("P", "A"), ("I", "S")]
COLORS = [
    (82, 226, 132), (255, 103, 91), (97, 195, 255), (247, 202, 77), (205, 141, 255), (255, 145, 30),
    (0, 200, 190), (170, 110, 40), (60, 90, 255), (255, 170, 205), (170, 220, 20), (150, 30, 80),
]  # fmt: skip
OUTLINE = (255, 0, 255)
TILE = 192
MAX_SLICES = 12
MAX_QC_VOXELS = 250_000_000  # in one bounding box, for memory
MAX_QC_TOTAL = 1_500_000_000  # in all boxes of a call, for time

Array = np.ndarray[Any, Any]
Box = tuple[slice, ...]


def load(path: str) -> tuple[nib.Nifti1Image, bool]:
    """The volume, and whether its header gives an orientation."""
    volume: Any = nib.load(path, mmap="r")
    if not isinstance(volume, nib.Nifti1Image) or volume.get_data_dtype().kind not in "iuf":  # type: ignore[no-untyped-call]
        raise ValueError("Visual review requires a NIfTI volume of plain numbers")
    if not np.isfinite(volume.affine).all() or abs(np.linalg.det(volume.affine[:3, :3])) <= 1e-12:
        raise ValueError("Visual review requires a finite, invertible affine")
    volume = nib.squeeze_image(volume)  # type: ignore[no-untyped-call]
    if len(volume.shape) != 3 or not all(volume.shape):
        raise ValueError("Visual review requires a 3D volume")
    if any(int(volume.header[code]) > 0 for code in ("sform_code", "qform_code")):
        return volume, True
    # nibabel's fallback affine flips x; the viewer's does not.
    affine = np.diag([*volume.header.get_zooms(), 1])
    return nib.Nifti1Image(volume.dataobj, affine, volume.header), False  # type: ignore[no-untyped-call]


def file_labels(volume: nib.Nifti1Image) -> Array:
    """Labels as integers; scaled storage may leave them a rounding error away."""
    labels = np.empty(volume.shape, dtype="uint16", order="F")
    for index in range(volume.shape[2]):
        values = np.asarray(volume.dataobj[..., index])
        with np.errstate(invalid="ignore"):
            whole = np.rint(values) if values.dtype.kind == "f" else values
            valid = (np.abs(values - whole) <= 1e-3) & (whole >= 0) & (whole <= 65535)
        if not valid.all():
            raise ValueError("Mask labels must be finite integers in 0-65535")
        labels[..., index] = whole
    return labels


def canonical(volume: nib.Nifti1Image) -> nib.Nifti1Image:
    return cast(nib.Nifti1Image, nib.as_closest_canonical(volume))  # type: ignore[no-untyped-call]


def same_grid(a: nib.Nifti1Image, b: nib.Nifti1Image) -> bool:
    return a.shape == b.shape and np.allclose(a.affine, b.affine, atol=1e-3)


def integer(value: Any, name: str, low: int, high: int) -> int:
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"{name} must be an integer in {low}-{high}")
    return value


def number(value: Any, name: str, low: float, high: float) -> float:
    if type(value) not in (int, float) or not low <= value <= high:
        raise ValueError(f"{name} must be a number in {low}-{high}")
    return float(value)


def region(value: Any) -> tuple[float, float, float, float]:
    if not isinstance(value, list) or len(value) != 4:
        raise ValueError("region needs four fractions: [left, top, right, bottom]")
    left, top, right, bottom = [number(x, "region fraction", 0, 1) for x in value]
    if left >= right or top >= bottom:
        raise ValueError("region must have positive width and height")
    return left, top, right, bottom


def layout(plane: str) -> str:
    _, horizontal, vertical = PLANES[plane]
    (right, left), (bottom, top) = FACES[horizontal], FACES[vertical]
    return f"left {left}, right {right}, top {top}, bottom {bottom}"


def plane_slice(volume: Any, axis: int, index: int) -> Array:
    return np.asarray(volume[(slice(None),) * axis + (index,)]).T[::-1, ::-1]


def color(label: int) -> tuple[int, int, int]:
    return COLORS[(label - 1) % len(COLORS)]


def sheet(
    ct: nib.Nifti1Image,
    mask: Array | None,
    plane: str,
    indices: list[int],
    options: dict[str, Any],
    findings: list[Box],
) -> tuple[dict[str, str], set[int]]:
    axis, horizontal, vertical = PLANES[plane]
    spacing = nib.affines.voxel_sizes(ct.affine)  # type: ignore[no-untyped-call]
    left, top, right, bottom = region(options.get("region", [0, 0, 1, 1]))
    width, height = ct.shape[horizontal], ct.shape[vertical]
    x0, y0 = math.floor(left * width), math.floor(top * height)
    x1, y1 = math.ceil(right * width), math.ceil(bottom * height)
    crop = np.s_[y0:y1, x0:x1]
    physical_w = (x1 - x0) * spacing[horizontal]
    physical_h = (y1 - y0) * spacing[vertical]
    scale = TILE / max(physical_w, physical_h)
    tile_w, tile_h = max(1, round(physical_w * scale)), max(1, round(physical_h * scale))
    zoom_x, zoom_y = tile_w / (x1 - x0), tile_h / (y1 - y0)
    level = number(options.get("window_center", 40), "window_center", -4000, 8000)
    win = number(options.get("window_width", 400), "window_width", 1, 16000)
    paired = mask is not None
    columns = min(len(indices), 2 if paired else 4)
    cell_w, cell_h = tile_w * (2 if paired else 1) + (4 if paired else 0) + 8, tile_h + 18
    canvas = Image.new("RGB", (max(300, columns * cell_w), 20 + math.ceil(len(indices) / columns) * cell_h), "#15181c")
    draw = ImageDraw.Draw(canvas)
    draw.text((4, 4), f"{plane.title()}: {layout(plane)}", fill="white")
    labels: set[int] = set()
    for slot, index in enumerate(indices):
        x, y = (slot % columns) * cell_w + 4, (slot // columns) * cell_h + 20
        data = plane_slice(ct.dataobj, axis, index)[crop]
        with np.errstate(invalid="ignore"):
            grey = np.nan_to_num(np.clip((data.astype("float32") - level) / win + 0.5, 0, 1)) * 255
        rgb = np.repeat(grey.astype("uint8")[..., None], 3, axis=2)
        tiles = {"CT": rgb}
        if mask is not None:
            raw = plane_slice(mask, axis, index)[crop]
            tiles["overlay"] = rgb.copy()
            for label in map(int, np.unique(raw[raw > 0])):
                labels.add(label)
                tiles["overlay"][raw == label] = 0.55 * rgb[raw == label] + 0.45 * np.asarray(color(label))
        for name, pixels in tiles.items():
            tile = Image.fromarray(pixels).resize((tile_w, tile_h), Image.Resampling.BILINEAR)
            pen = ImageDraw.Draw(tile)
            for box in findings:
                if box[axis].start <= index < box[axis].stop:
                    # Just outside the finding, so that a single voxel still shows.
                    pen.rectangle(
                        (
                            math.floor((width - box[horizontal].stop - x0) * zoom_x) - 3,
                            math.floor((height - box[vertical].stop - y0) * zoom_y) - 3,
                            math.ceil((width - box[horizontal].start - x0) * zoom_x) + 2,
                            math.ceil((height - box[vertical].start - y0) * zoom_y) + 2,
                        ),
                        outline=OUTLINE,
                        width=2,
                    )
            canvas.paste(tile, (x, y))
            draw.text((x, y + tile_h + 1), f"{index + 1} {name}", fill="white")
            x += tile_w + 4
    encoded = io.BytesIO()
    # Full colour resolution: chroma subsampling washes out small overlays.
    canvas.save(encoded, format="JPEG", quality=86, optimize=True, subsampling=0)
    return {"type": "image", "mimeType": "image/jpeg", "data": base64.b64encode(encoded.getvalue()).decode()}, labels


def label_boxes(mask: Array) -> dict[int, Box]:
    return {label: box for label, box in enumerate(ndimage.find_objects(mask), 1) if box is not None}


def union(boxes: dict[int, Box]) -> Box:
    return tuple(
        slice(min(box[a].start for box in boxes.values()), max(box[a].stop for box in boxes.values())) for a in range(3)
    )


def shift(box: Box, base: Box) -> Box:
    return tuple(slice(b.start + s.start, b.start + s.stop) for s, b in zip(box, base, strict=True))


def describe(box: Box) -> str:
    return " ".join(f"{plane} {box[axis].start + 1}-{box[axis].stop}" for plane, (axis, _, _) in PLANES.items())


def components(selected: Array, base: Box, *, enclosed: bool = False) -> list[tuple[int, Box]]:
    """6-connected parts as (voxels, box), largest first; `enclosed` drops those reaching a face."""
    # Transposed, NIfTI voxels are in memory order: labelling is several times faster.
    regions, count = ndimage.label(selected.T)
    sizes = sum((np.bincount(plane.ravel(), minlength=count + 1) for plane in regions), np.zeros(count + 1, int))
    sizes[0] = 0
    if enclosed:
        for axis in range(3):
            sizes[np.moveaxis(regions, axis, 0)[[0, -1]]] = 0
    boxes = ndimage.find_objects(regions)
    order = np.argsort(-sizes, kind="stable")[: np.count_nonzero(sizes)]
    return [(int(sizes[k]), shift(boxes[k - 1][::-1], base)) for k in order]


def inspect_mask(
    mask: Array,
    boxes: dict[int, Box],
    voxel_ml: float,
    options: dict[str, Any],
) -> tuple[list[str], list[Box]]:
    """Text lines, and the boxes they name with the most important first."""
    only = options.get("label")
    if only is not None:
        only = integer(only, "label", 1, 65535)
    elif len(boxes) > 32:
        raise ValueError("Mask QC supports up to 32 foreground labels; choose one with label")
    threshold = number(options.get("small_component_ml", 1), "small_component_ml", 0.000001, 1000)
    out = [
        (
            "QC uses 6-connected components. Small components, enclosed cavities and edge contact "
            "are findings to inspect on the CT."
        )
    ]
    if not boxes:
        return [*out, "The set has a mask file with no foreground voxels."], []
    if only is not None and only not in boxes:
        return [*out, f"Label {only} is absent."], []

    def report(parts: list[tuple[int, Box]], total: int) -> list[Box]:
        out.extend(f"  {voxels * voxel_ml:.3f} mL at {describe(box)}." for voxels, box in parts)
        if total > len(parts):
            out.append(f"  Not listed: {total - len(parts)} more.")
        return [box for _, box in parts]

    findings: list[Box] = []
    ends: list[Box] = []
    budget = MAX_QC_TOTAL
    for label in boxes if only is None else [only]:
        box = boxes[label]
        selected = mask[box] == label
        oversized = selected.size > min(MAX_QC_VOXELS, budget)
        touches = []
        for axis in range(3):
            for side, end, face in (
                (0, box[axis].start, 0),
                (1, box[axis].stop - 1, mask.shape[axis] - 1),
            ):
                if end == face or oversized:
                    slab = (*box[:axis], slice(end, end + 1), *box[axis + 1 :])
                    contact = (mask[slab] == label).astype("uint8")
                    ends.append(shift(ndimage.find_objects(contact)[0], slab))
                    if end == face:
                        touches.append(f"{FACES[axis][side]} at {end + 1} ({np.count_nonzero(contact)} voxels)")
        out.append(
            f"Label {label}: {np.count_nonzero(selected) * voxel_ml:.3f} mL; {describe(box)}. "
            f"Volume-face contact: {', '.join(touches) or 'none'}."
        )
        if oversized:
            out.append("  Component analysis skipped: too many voxels to check. The label's ends are shown.")
            continue
        budget -= selected.size
        parts = components(selected, box)
        small = [part for part in parts if part[0] * voxel_ml < threshold]
        out.append(f"  Components: {len(parts)}. Below {threshold:g} mL: {len(small)}.")
        findings += report(parts[:3] + [part for part in small if part not in parts[:3]][:3], len(parts))
    if only is None:
        box = union(boxes)
        background = mask[box] == 0
        if background.size > min(MAX_QC_VOXELS, budget):
            out.append("Enclosed cavity check skipped: too many voxels to check.")
        else:
            cavities = components(background, box, enclosed=True)
            total = sum(voxels for voxels, _ in cavities) * voxel_ml
            out.append(f"Enclosed background cavities (foreground union): {len(cavities)}, {total:.3f} mL combined.")
            findings = report(cavities[:3], len(cavities)) + findings
    return out, findings + ends


def render(request: dict[str, Any]) -> list[dict[str, str]]:
    options = request["options"]
    stored, oriented = load(request["image"])
    ct = canonical(stored)
    mask = None
    if request["mask"]:
        overlay, mask_oriented = load(request["mask"])
        # Compared as stored: reorienting multiplies a rounding difference by the matrix size.
        matches = same_grid(stored, overlay) if oriented and mask_oriented else stored.shape == overlay.shape
        affine = stored.affine if matches else overlay.affine
        overlay = canonical(nib.Nifti1Image(file_labels(overlay), affine))  # type: ignore[no-untyped-call]
        if not same_grid(ct, overlay):
            raise ValueError("Mask and CT grids differ; overlay QC requires matching geometry")
        mask = np.asarray(overlay.dataobj)
    extent = [int(size) for size in ct.shape]
    spacing = nib.affines.voxel_sizes(ct.affine)  # type: ignore[no-untyped-call]
    result_lines = [
        f"Project {request['project']}. Series {request['item']}. Mask set: {request['seg'] or 'none'}.",
        (
            f"Slice numbers start at 1, as in the viewer. Grid: {extent}. "
            f"Spacing (mm): {[round(float(mm), 3) for mm in spacing]}."
        ),
    ]
    if not oriented:
        result_lines.append("No usable orientation in the header: left/right is not reliable.")
    if nib.affines.obliquity(ct.affine).max() > 0.01:  # type: ignore[no-untyped-call]
        result_lines.append("Oblique voxel planes. Orientation letters indicate the nearest patient axes.")
    boxes: dict[int, Box] = {}
    if mask is None:
        result_lines.append(
            "CT only. "
            + (
                "Overlay was disabled."
                if not options.get("overlay", True)
                else "This series has no mask in the selected set."
            )
        )
    else:
        boxes = label_boxes(mask)
    findings: list[Box] = []
    if request["qc"]:
        assert mask is not None
        lines, findings = inspect_mask(mask, boxes, abs(float(np.linalg.det(ct.affine[:3, :3]))) / 1000, options)
        result_lines.extend(lines)
        if findings:
            result_lines.append("Magenta boxes outline these places on both tiles.")
    plane = options.get("plane")
    if plane is not None and (not isinstance(plane, str) or plane not in PLANES):
        raise ValueError("plane must be axial, coronal or sagittal")
    if ("start" in options or "step" in options) and (plane is None or "start" not in options):
        raise ValueError("A targeted range requires plane and start")
    content = []
    shown_labels: set[int] = set()
    for name, (axis, _, _) in PLANES.items():
        if plane is not None and name != plane:
            continue
        last = extent[axis] - 1
        left_out: list[int] = []
        if "start" in options:
            first = integer(options["start"], "start", 1, last + 1) - 1
            step = integer(options.get("step", 1), "step", 1, max(1, last))
            count = integer(options.get("count", min(7, (last - first) // step + 1)), "count", 1, MAX_SLICES)
            indexes = [first + n * step for n in range(count)]
            if indexes[-1] > last:
                raise ValueError(f"Requested {name} range exceeds the volume: valid slices 1-{last + 1}")
        elif request["qc"]:
            middles = list(dict.fromkeys((box[axis].start + box[axis].stop - 1) // 2 for box in findings))
            indexes, left_out = sorted(middles[:MAX_SLICES]) or [last // 2], sorted(middles[MAX_SLICES:])
        else:
            count = integer(options.get("count", 7), "count", 1, MAX_SLICES)
            indexes = np.linspace(0, last, count).round().astype(int).tolist() if count > 1 else [last // 2]
            if boxes:
                extremes = union(boxes)[axis]
                a, b = extremes.start, extremes.stop - 1
                indexes.extend([a, (a + b) // 2, b])
                result_lines.append(f"Mask extent in {name}: {a + 1}-{b + 1}.")
            indexes = sorted(set(indexes))
        result_lines.append(f"{name.title()} images: {', '.join(str(i + 1) for i in indexes)}. Image {layout(name)}.")
        if left_out:
            result_lines.append(
                f"Left out of the {name} montage (limit {MAX_SLICES}): {', '.join(str(i + 1) for i in left_out)}."
            )
        tile, labels = sheet(ct, mask, name, indexes, options, findings)
        content.append(tile)
        shown_labels.update(labels)
    if shown_labels:
        result_lines.append(
            "Overlay file labels: "
            + ", ".join(f"{label} RGB{color(label)}" for label in sorted(shown_labels)[:32])
            + "."
        )
    result_lines.append(
        "Montages sample the volume. Request contiguous sections around any uncertain finding; "
        "ctflow_slices with a region magnifies it."
    )
    return [{"type": "text", "text": "\n".join(result_lines)}, *content]


if __name__ == "__main__":
    try:
        print(json.dumps(render(json.load(sys.stdin))))
    except (OSError, ImageFileError, HeaderDataError, ValueError) as exc:
        print(str(exc))
        sys.exit(1)
