"""Record actual later Open pages without changing the shared fixtures."""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
import time
from pathlib import Path
from typing import Any

import numpy as np
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tools.dicom_fixtures import write_series
from tools.make_fixtures import _write_nifti
from tools.record_mock import API, OUT, Recorder, dump, redact

SID = "01JSYNTHOPENPAGING00000000"


def prepare_operation(
    client: TestClient,
    path: Path,
    purpose: str,
    *,
    project_id: str | None = None,
    import_context: dict[str, Any] | None = None,
    key: str | None = None,
) -> str:
    response = client.post(
        f"{API}/source-operations",
        json={
            "path": str(path),
            "purpose": purpose,
            "idempotency_key": key or f"record-background-{purpose}",
            "project_id": project_id,
            "import_context": import_context,
        },
    )
    if response.status_code != 202:
        raise SystemExit(f"record-open: background {purpose} failed ({response.status_code})")
    oid = str(response.json()["operation_id"])
    deadline = time.monotonic() + 30
    while True:
        state = client.get(f"{API}/source-operations/{oid}").json()
        if state["status"] not in {"queued", "running"}:
            break
        if time.monotonic() > deadline:
            raise SystemExit(f"record-open: background {purpose} timed out")
        time.sleep(0.05)
    expected = "opened" if purpose == "open" else "discovered"
    if state["status"] != "completed" or state["stage"] != expected:
        raise SystemExit(f"record-open: background {purpose} did not finish")
    return oid


def wait_import(client: TestClient, oid: str) -> dict[str, Any]:
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        response = client.get(f"{API}/source-operations/{oid}")
        response.raise_for_status()
        record = response.json()
        if record["status"] not in {"queued", "running", "cancelling"}:
            if record["status"] != "completed":
                raise RuntimeError(f"record-open: import failed: {record.get('error')}")
            return dict(record)
        time.sleep(0.02)
    raise TimeoutError("record-open: import did not finish")


def main() -> None:
    with tempfile.TemporaryDirectory(prefix="rw-open-record-") as folder:
        root = Path(folder)
        data, workspace, derived, plugins = (
            root / name for name in ("data", "workspace", "derived", "plugins")
        )
        derived.mkdir()
        plugins.mkdir()
        affine = np.diag([0.8, 0.8, 1.5, 1.0])
        first = data / "images" / "0000.nii.gz"
        _write_nifti(first, np.arange(360, dtype=np.float32).reshape(8, 9, 5), affine)
        for n in range(1, 503):
            os.link(first, first.parent / f"{n:04}.nii.gz")
        write_series(first.parent / "dicom", shape=(3, 3, 3), marker=(1, 1, 2))
        masks = []
        for n in (1, 2):
            path = data / "masks" / f"mask{n}.nii.gz"
            pixels = np.zeros((8, 9, 5), dtype=np.uint8)
            pixels[2:4, 2:5, 1:3] = n
            _write_nifti(path, pixels, affine)
            masks.append(path)
        before = {
            p: hashlib.sha256(p.read_bytes()).hexdigest() for p in data.rglob("*") if p.is_file()
        }
        settings = Settings(
            workspace_root=workspace,
            allowed_data_roots=str(data),
            allowed_derived_roots=str(derived),
            plugins_root=plugins,
            job_workers=2,
            _env_file=None,
        )  # type: ignore[call-arg]
        with TestClient(
            create_app(settings, inline_jobs=True), base_url="http://localhost"
        ) as client:
            rec = Recorder(client, preserve_paging=True)
            opened = rec.call("POST", f"{API}/open", {"path": str(first.parent)})
            sid = opened["sid"]
            base = f"{API}/open/{sid}"
            for mask in masks:
                response = client.post(f"{base}/items/502/attach", json={"path": str(mask)})
                if response.status_code != 200:
                    raise SystemExit(f"record-open: attachment failed ({response.status_code})")
            rec.get(base)
            for offset in range(0, 504, 50):
                cursor = f"&cursor={offset}" if offset else ""
                rec.get(f"{base}/items?kind=image&limit=50{cursor}")
            for n in (0, 500, 501, 502, 503):
                rec.get(f"{base}?item={n}")
            rec.call(
                "POST",
                f"{base}/items/502/save",
                {"dest_dir": None, "sidecar": False, "anonymize": "none", "axis_order": None},
            )
            rec.call("POST", f"{API}/fs/list", {"path": None, "role": "derived"})
            for path in (data, first.parent, masks[0].parent):
                rec.call("POST", f"{API}/fs/list", {"path": str(path), "role": "source"})
            operation = prepare_operation(client, first.parent, "open")
            rec.get(f"{API}/source-operations/{operation}")
            rec.call("POST", f"{API}/source-operations/{operation}/open")
            rec.get(f"{API}/open/{operation}")
            project = client.post(f"{API}/projects", json={"name": "Synthetic discovery"})
            if project.status_code != 201:
                raise SystemExit("record-open: synthetic project creation failed")
            project_id = str(project.json()["project_id"])
            discovery = prepare_operation(
                client,
                first.parent,
                "discover",
                project_id=project_id,
                import_context={
                    "alias": "IMAGES",
                    "adapter": "nifti-files",
                    "add": True,
                    "options": {},
                },
            )
            rec.get(f"{API}/source-operations/{discovery}")
            rec.get(f"{API}/source-operations/{discovery}/detection")
            choices = {
                "alias": "RECOVERY",
                "adapter": "nifti-files",
                "add": False,
                "options": {"include": [first.name], "case_id_from": "stem"},
                "reconstruct": False,
                "anonymize": False,
            }
            imports = []
            for mode in ("preview", "index"):
                iid = prepare_operation(
                    client,
                    first.parent,
                    "discover",
                    project_id=project_id,
                    import_context=choices,
                    key=f"record-import-{mode}",
                )
                imports.append(iid)
                current = client.get(f"{API}/source-operations/{iid}").json()
                rec.call(
                    "POST",
                    f"{API}/source-operations/{iid}/import-preview",
                    {
                        "expected_revision": current["revision"],
                        "expected_attempt": current["attempt"],
                    },
                )
                current = wait_import(client, iid)
                if mode == "index":
                    rec.call(
                        "POST",
                        f"{API}/source-operations/{iid}/import-commit",
                        {
                            "expected_revision": current["revision"],
                            "expected_attempt": current["attempt"],
                        },
                    )
                    current = wait_import(client, iid)
                rec.get(f"{API}/source-operations/{iid}")
                rec.get(f"{API}/source-operations/{iid}/detection")
                if mode == "preview":
                    for _ in range(2):
                        current = rec.call(
                            "POST",
                            f"{API}/source-operations/{iid}/import-draft",
                            {
                                **choices,
                                "project_id": project_id,
                                "expected_revision": current["revision"],
                                "expected_attempt": current["attempt"],
                            },
                        )
        after = {
            p: hashlib.sha256(p.read_bytes()).hexdigest() for p in data.rglob("*") if p.is_file()
        }
        if before != after:
            raise SystemExit("record-open: sources changed")
        text = (
            redact(
                dump(list(rec.log.values())),
                project_id,
                data,
                workspace,
                derived,
                plugins,
                data_alias="/open-data",
            )
            .replace(sid, SID)
            .replace(operation, "01JSYNTHOPENBACKGROUND00000")
            .replace(discovery, "01JSYNTHDISCOVERY000000000")
            .replace(imports[0], "01JSYNTHIMPORTPREVIEW00000")
            .replace(imports[1], "01JSYNTHIMPORTINDEX0000000")
        )
        additions = json.loads(text)
        recording = json.loads(OUT.read_text())
        keys = {(e["method"], e["path"], e["query"], dump(e["body"])) for e in additions}
        recording["exchanges"] = [
            e
            for e in recording["exchanges"]
            if (e["method"], e["path"], e["query"], dump(e["body"])) not in keys
        ] + additions
        exchanges = recording.pop("exchanges")
        rows = ",\n".join(dump(e) for e in exchanges)
        OUT.write_text(f'{dump(recording)[:-1]},"exchanges":[\n{rows}\n]}}\n')
        print(f"Recorded 504 mixed Open items and {len(additions)} exchanges; sources unchanged")


if __name__ == "__main__":
    main()
