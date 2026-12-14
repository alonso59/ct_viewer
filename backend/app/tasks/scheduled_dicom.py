"""Run an app-owned DICOM attempt inside its scheduler allocation."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from typing import Any

from app.config import Settings
from app.core.fsio import read_json
from app.tasks.dicom_execution import run_dicom_job
from app.tasks.dry_run import DICOM_CONVERT


def run(job_dir: str) -> int:
    job = Path(job_dir)
    workspace = job.parents[1]
    spec = read_json(job / "job.json")
    attempt = read_json(job / "attempt.json")
    profile: dict[str, Any] = attempt.get("profile") or {}
    cpus, memory = profile.get("cpus"), profile.get("memory_mb")
    if (
        spec.get("task", {}).get("id") != DICOM_CONVERT
        or type(cpus) is not int
        or cpus < 1
        or type(memory) is not int
        or memory < 1
    ):
        raise ValueError("scheduler attempt has no valid DICOM CPU and memory limits")
    settings = spec.get("settings") or {}
    if settings.get("compute_profile") != profile.get("id"):
        raise ValueError("scheduler profile does not match the DICOM run")

    runtime = spec.get("dicom_runtime")
    keys = {
        "memory_mb",
        "cpu_threads",
        "workers",
        "header_mb",
        "inventory_mb",
        "batch_size",
        "cleanup_seconds",
        "inventory_total_mb",
        "job_workers",
    }
    if not isinstance(runtime, dict) or set(runtime) != keys:
        raise ValueError("DICOM job has no valid application runtime limits")
    # Do not read a site/user config from the scheduler's private HOME. The API-owned job spec
    # carries app limits; the checked scheduler profile overrides this attempt's CPU and memory.
    config = Settings(  # type: ignore[call-arg]
        workspace_root=workspace,
        _env_file=None,
        dicom_memory_mb=runtime["memory_mb"],
        dicom_cpu_threads=runtime["cpu_threads"],
        dicom_workers=runtime["workers"],
        dicom_header_mb=runtime["header_mb"],
        dicom_inventory_mb=runtime["inventory_mb"],
        dicom_inventory_total_mb=runtime["inventory_total_mb"],
        dicom_batch_size=runtime["batch_size"],
        dicom_cleanup_seconds=runtime["cleanup_seconds"],
        job_workers=runtime["job_workers"],
    )
    config = config.model_copy(
        update={
            "dicom_memory_mb": memory,
            "dicom_cpu_threads": cpus,
            "dicom_workers": min(config.dicom_workers, cpus),
        }
    )
    outcome = asyncio.run(run_dicom_job(job, workspace=workspace, settings=config))
    return 0 if outcome.get("exit_code") == 0 else 1


if __name__ == "__main__":
    raise SystemExit(run(sys.argv[1]))
