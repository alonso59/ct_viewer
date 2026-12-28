"""The image tools of rw-mcp: download one series for one call and let the renderer draw it."""

from __future__ import annotations

import gzip
import http.client
import io
import json
import os
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path
from typing import Any, cast

import ctflow

MAX_VOLUME_BYTES = 1024**3
RENDERER = Path(__file__).with_name("rw-mcp-render.py")
LAYOUT = "Slice numbers are the viewer's, starting at 1; patient right is on image left."
COMMON: dict[str, Any] = {
    "project": {"type": "string", "description": "Project id; omit to use the session's"},
    "item": {
        "type": "string",
        "description": "Exact series item id, e.g. case_00009.01.complete.-. Ids are shown only for projects "
        "named in --ids; for any other, ask the person for one",
    },
    "seg": {"type": "string", "description": "Segmentation set id; omit to use the project's default"},
}
VISUAL_TOOLS: list[dict[str, Any]] = [
    {
        "name": "ctflow_slices",
        "description": "Look at one CT series. By default an overview in three planes, volume ends included; "
        "give plane and start (with count, step, region) to look closer. When there is a mask, each slice "
        f"is shown without and with its overlay. {LAYOUT}",
        "inputSchema": {
            "type": "object",
            "required": ["item"],
            "additionalProperties": False,
            "properties": {
                **COMMON,
                "plane": {"type": "string", "enum": ["axial", "coronal", "sagittal"]},
                "start": {"type": "integer", "minimum": 1, "description": "First slice; needs plane"},
                "count": {"type": "integer", "minimum": 1, "maximum": 12},
                "step": {"type": "integer", "minimum": 1},
                "region": {
                    "type": "array",
                    "items": {"type": "number", "minimum": 0, "maximum": 1},
                    "minItems": 4,
                    "maxItems": 4,
                    "description": "[left, top, right, bottom] as fractions of the displayed tile",
                },
                "overlay": {"type": "boolean", "default": True},
                "window_center": {"type": "number", "default": 40},
                "window_width": {"type": "number", "minimum": 1, "default": 400},
            },
        },
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "ctflow_mask_qc",
        "description": "Measure the mask of one series and show where to look: components of each label, small "
        "components, contact with the volume edge and enclosed cavities, with montages at the findings. "
        f"Needs a mask. {LAYOUT}",
        "inputSchema": {
            "type": "object",
            "required": ["item"],
            "additionalProperties": False,
            "properties": {
                **COMMON,
                "label": {"type": "integer", "minimum": 1, "description": "Inspect only this label value"},
                "small_component_ml": {"type": "number", "exclusiveMinimum": 0, "default": 1},
            },
        },
        "annotations": {"readOnlyHint": True},
    },
]


def download(client: ctflow.Client, route: str, path: Path) -> None:
    """Save a volume uncompressed."""
    request = urllib.request.Request(f"{client.url}/api/v1{route}", headers=client.headers())
    try:
        with urllib.request.urlopen(request, timeout=60) as response, path.open("wb") as output:
            body = io.BufferedReader(response)
            zipped = body.peek(2)[:2] == b"\x1f\x8b"
            stream: io.BufferedIOBase = gzip.GzipFile(fileobj=body) if zipped else body
            while data := stream.read(2**20):
                if output.tell() + len(data) > MAX_VOLUME_BYTES:
                    raise ValueError("The volume exceeds the 1 GiB limit for image review")
                output.write(data)
            if response.length:  # a connection cut short reads as a normal end of file
                raise EOFError
    except urllib.error.HTTPError as exc:
        try:
            problem = json.loads(exc.read())
        except ValueError:
            problem = {}
        raise ctflow.Refused(exc.code, problem if isinstance(problem, dict) else {}) from None
    except urllib.error.URLError as exc:
        raise ConnectionError(f"Cannot reach {client.url} ({exc.reason}); is the app running?") from None
    except TimeoutError:
        raise ConnectionError("The app is still preparing this volume; try again shortly") from None
    except (EOFError, gzip.BadGzipFile, zlib.error, http.client.IncompleteRead):
        raise ValueError("The volume is damaged or its download was cut short") from None


def review(client: ctflow.Client, tool: str, args: dict[str, Any]) -> list[dict[str, str]]:
    """The MCP content blocks for one series of the session's project."""
    item, overlay, qc = args.get("item"), args.get("overlay", True), tool == "ctflow_mask_qc"
    if not client.project or not isinstance(item, str) or not item:
        raise ValueError("Give a project id and an exact item id (shown only for projects named in rw-mcp --ids)")
    if not isinstance(overlay, bool):
        raise TypeError("overlay must be true or false")
    root = f"/projects/{urllib.parse.quote(client.project, safe='')}"
    route = f"{root}/items/{urllib.parse.quote(item, safe='')}"
    seg = None  # stays None to show the CT alone
    if qc or overlay:
        sets = client.call("GET", f"{root}/segmentations")
        seg = args.get("seg") or next((row["seg_id"] for row in sets if row["is_default"]), None)
        if seg is None and qc:
            raise ValueError("The project has no active segmentation set")
        if seg is not None and not any(row["seg_id"] == seg and row["active"] for row in sets):
            raise ValueError(f"Unknown or inactive segmentation set {seg}")
    venv = RENDERER.parents[1] / "backend/.venv/bin/python"
    python = os.environ.get("RW_MCP_IMAGE_PYTHON") or (str(venv) if venv.is_file() else sys.executable)
    # Two folders: when a signal interrupts the removal of the inner one, the outer one still removes it.
    with tempfile.TemporaryDirectory(prefix="rw-mcp-") as outer, tempfile.TemporaryDirectory(dir=outer) as folder:
        image, mask = Path(folder, "image.nii"), Path(folder, "mask.nii")
        download(client, f"{route}/image", image)
        if seg is not None:
            try:
                download(client, f"{route}/mask?{urllib.parse.urlencode({'seg': seg})}", mask)
            except ctflow.Refused as exc:
                if qc or exc.status != 404:  # an item without a mask still shows its CT
                    raise
        request = {
            "project": client.project,
            "item": item,
            "seg": seg,
            "image": str(image),
            "mask": str(mask) if mask.exists() else None,
            "qc": qc,
            "options": args,
        }
        try:
            result = subprocess.run(
                [python, str(RENDERER)],
                input=json.dumps(request),
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            raise ValueError("The renderer is unavailable or timed out; check RW_MCP_IMAGE_PYTHON") from None
    if result.returncode != 0:
        raise ValueError(result.stdout.strip() or "The renderer failed; check the packages of RW_MCP_IMAGE_PYTHON")
    return cast(list[dict[str, str]], json.loads(result.stdout))
