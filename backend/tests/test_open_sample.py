"""SRC-21: a synthetic sample CT with its mask opens without any data root or project."""

from __future__ import annotations

from pathlib import Path

import nibabel as nib
import numpy as np
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests.conftest import make_settings

API = "/api/v1"


def restricted(tmp_path: Path) -> Settings:
    data = tmp_path / "data"
    (data / "scan").mkdir(parents=True)
    return make_settings(tmp_path, [data])


def test_the_sample_opens_with_its_mask_and_is_written_once(tmp_path: Path) -> None:
    settings = restricted(tmp_path)
    data_before = sorted(p for root in settings.allowed_roots for p in root.rglob("*"))
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        r = client.post(f"{API}/open/sample")
        assert r.status_code == 201, r.text
        session = r.json()
        image = next(i for i in session["items"] if i["attached_to"] is None)
        mask = next(i for i in session["items"] if i["attached_to"] == image["n"])
        assert image["name"] == "sample_ct.nii.gz" and mask["name"] == "sample_ct_mask.nii.gz"
        volume = client.get(f"{API}/open/{session['sid']}/items/{image['n']}/image")
        assert volume.status_code == 200, volume.text
        folder = settings.workspace_root / "sample"
        written = {p: p.stat().st_mtime_ns for p in folder.rglob("*.nii.gz")}
        assert len(written) == 2
        assert client.post(f"{API}/open/sample").status_code == 201
        assert {p: p.stat().st_mtime_ns for p in folder.rglob("*.nii.gz")} == written
    labels = np.asarray(nib.load(folder / "mask/sample_ct_mask.nii.gz").dataobj)
    assert set(np.unique(labels)) == {0, 1, 2}
    # no source root is touched (R1)
    assert sorted(p for root in settings.allowed_roots for p in root.rglob("*")) == data_before


def test_only_the_app_sample_is_exempt_from_the_data_roots(tmp_path: Path) -> None:
    settings = restricted(tmp_path)
    outside = settings.workspace_root / "elsewhere.nii.gz"
    with TestClient(create_app(settings, inline_jobs=True)) as client:
        outside.parent.mkdir(parents=True, exist_ok=True)
        outside.write_bytes(b"x")
        refused = client.post(f"{API}/open", json={"path": str(outside)})
        assert refused.status_code == 403, refused.text
