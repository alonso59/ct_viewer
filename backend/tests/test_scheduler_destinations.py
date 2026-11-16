"""OPS-20 / DCM-01: scheduled writes retain the approved workspace destination."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from tests.test_runner_paths import setup


def test_project_dataset_exists_before_scheduler_disk_monitoring(tmp_path: Path) -> None:
    supervisor, job, source, spec = setup(tmp_path)
    dataset = source / "derived/P1/dicom.convert/dataset"
    spec.update({"source": {"path": str(source / "nifti")}, "dataset_dir": str(dataset)})
    manifest = {"id": "dicom.convert", "runtime": {"command": ["{python}"]}}
    assert not dataset.exists()
    attempt = supervisor.prepare(job, manifest, job.parent, spec, [])
    assert str(dataset) in attempt["write_roots"]
    assert dataset.is_dir()
    assert all(shutil.disk_usage(path).total > 0 for path in attempt["write_roots"])


@pytest.mark.parametrize("changed", [False, True])
def test_workspace_destination_requires_matching_persisted_run(
    tmp_path: Path, changed: bool
) -> None:
    supervisor, job, dataset, _ = setup(tmp_path)
    source = dataset / "nifti"
    image = source / "one.nii.gz"
    original = image.read_bytes()
    destination = dataset / "new-dataset"
    run_id = "01BBBBBBBBBBBBBBBBBBBBBBBB"
    record = supervisor.workspace / "plugins/dicom/runs" / run_id / "run.json"
    record.parent.mkdir(parents=True)
    record.write_text(
        json.dumps(
            {
                "run_id": run_id,
                "job_id": job.name,
                "task": {"id": "dicom.convert"},
                "source": str(source),
                "dataset_dir": str(destination),
            }
        )
    )
    spec = {
        "run_id": run_id,
        "workspace": True,
        "source": {"path": str(source)},
        "output_dir": str(destination),
        "dataset_dir": str(dataset / "unapproved" if changed else destination),
    }
    manifest = {"id": "dicom.convert", "runtime": {"command": ["{python}"]}}
    if changed:
        with pytest.raises(ValueError, match="destination does not match"):
            supervisor.prepare(job, manifest, job.parent, spec, [])
        assert not destination.exists()
    else:
        attempt = supervisor.prepare(job, manifest, job.parent, spec, [])
        assert str(destination) in attempt["write_roots"]
        assert str(dataset) not in attempt["write_roots"]
    assert image.read_bytes() == original
