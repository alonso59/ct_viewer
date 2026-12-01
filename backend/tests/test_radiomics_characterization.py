"""Radiomics characterization (TST-30): the feature table of the default profile on three synthetic
items and two labels is frozen. Keys are exact; values match within rtol 1e-6, because the same
lock on another host may round the last bits differently (NFR-15 pins bitwise equality on one host).
The ccRCC pack declares no radiomics profile of its own. Regenerate with `RW_WRITE_GOLDEN=1` after
deciding a change is intended (a new engine or lock)."""

from __future__ import annotations

import json
import math
import os
from pathlib import Path

import pyarrow.parquet as pq
from fastapi.testclient import TestClient

from tests.test_radiomics_api import API, proj, run_dir, sel, start  # noqa: F401

GOLDEN = Path(__file__).parent / "data" / "radiomics" / "features_dataset900.json"
KEY = ("item_id", "label", "image_type", "feature_class", "feature")


def test_default_profile_features_are_frozen(client: TestClient, proj: str) -> None:  # noqa: F811
    profile = client.post(f"{API}/projects/{proj}/radiomics/profiles", json={"name": "default"})
    schema = client.get(f"{API}/radiomics/schema").json()
    run = start(
        client,
        proj,
        {"profile_hash": profile.json()["profile_hash"], "selection": sel(labels=[2, 3])},
    )
    table = pq.read_table(run_dir(client, proj, run["run_id"]) / "features.parquet").to_pylist()
    rows = sorted(table, key=lambda r: tuple(str(r[k]) for k in KEY))
    current = {
        "profile_hash": run["profile_hash"],
        "ibsi_map_version": schema["ibsi_map_version"],
        "features": {"|".join(str(r[k]) for k in KEY): r["value"] for r in rows},
    }
    if os.environ.get("RW_WRITE_GOLDEN") == "1":
        GOLDEN.write_text(json.dumps(current, indent=1, sort_keys=True) + "\n")
    golden = json.loads(GOLDEN.read_text())
    assert {k: current[k] for k in ("profile_hash", "ibsi_map_version")} == {
        k: golden[k] for k in ("profile_hash", "ibsi_map_version")
    }
    assert current["features"].keys() == golden["features"].keys()
    changed = {
        k: (golden["features"][k], v)
        for k, v in current["features"].items()
        if not (
            v == golden["features"][k]
            or math.isclose(v, golden["features"][k], rel_tol=1e-6, abs_tol=1e-12)
        )
    }
    assert not changed, f"{len(changed)} features changed, e.g. {list(changed.items())[:3]}"
