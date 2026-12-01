#!/usr/bin/env python3
"""Host runner for external tasks. Standard library only.

Runs on the host, inside the plugin's own environment (e.g. an activated conda env; R4), and
talks to the app only through files under `WORKSPACE_ROOT/queue/`:

    python scripts/rw-runner.py --workspace <WORKSPACE_HOST> --plugins <PLUGINS_ROOT> \
        [--tasks segment.nnunet] [--concurrency 1]

- Heartbeat `queue/runners/{runner_id}.json` `{tasks[], gpu, pid, at}` every 10 s.
- Claims a job by creating `queue/{job_id}/claim` with O_EXCL, then runs the manifest's
  `runtime.command` in the plugin folder (`{python}` = this interpreter, `{job_dir}` = the job
  folder); stdout/stderr go to `task.log`, the exit code to `exit.json`.
- A `cancel` file → SIGTERM to the task's process group, then SIGKILL after 30 s; whatever is left
  of the group when the task exits is killed. A queued job with `pause` is never claimed.
The backend writes only `job.json` and `cancel`; this runner and its tasks write the rest.
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import socket
import subprocess
import sys
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from plugins.protocol import utc_now, write_json_atomic
from plugins.runner.preflight import inspect_host
from plugins.runner.slurm import supervisor as configured_supervisor
from plugins.runner.supervised import Supervisor, isolated_argv, stopping

HEARTBEAT_S = 10.0
KILL_AFTER_S = 30.0


# What an unsupervised task and a plugin's check.py inherit from the runner; the deployment
# file adds names in RW_TASK_ENV (e.g. nnUNet_results), so other secrets in the runner's
# environment stay out of task code.
TASK_ENV = frozenset({
    "PATH", "HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "LC_CTYPE", "TZ", "TMPDIR",
    "CONDA_PREFIX", "CONDA_DEFAULT_ENV", "LD_LIBRARY_PATH",
    "CUDA_VISIBLE_DEVICES", "CUDA_HOME", "NVIDIA_VISIBLE_DEVICES",
})  # fmt: skip


def task_environment(environ: dict[str, str] | os._Environ[str] = os.environ) -> dict[str, str]:
    kept = TASK_ENV | {n.strip() for n in environ.get("RW_TASK_ENV", "").split(":") if n.strip()}
    return {name: value for name, value in environ.items() if name in kept}


def signal_group(proc: subprocess.Popen[bytes], sig: int) -> None:
    try:
        os.killpg(proc.pid, sig)
    except ProcessLookupError:
        pass


def job_task_id(job_dir: Path) -> str | None:
    spec_path = job_dir / "job.json"
    if spec_path.is_symlink():
        return None
    try:
        spec = json.loads(spec_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(spec, dict) or not isinstance(spec.get("task"), dict):
        return None
    task_id = spec["task"].get("id")
    return task_id if isinstance(task_id, str) else None


def contributed_tasks(plugin_dir: Path) -> set[str]:
    """Task ids the folder's `plugin.json` contributes; a folder without one runs nothing."""
    try:
        plugin = json.loads((plugin_dir / "plugin.json").read_text(encoding="utf-8"))
        tasks = plugin["contributes"]["tasks"]
    except (OSError, ValueError, KeyError, TypeError):
        return set()
    return {t for t in tasks if isinstance(t, str)} if isinstance(tasks, list) else set()


def load_manifests(plugins: Path, only: set[str]) -> dict[str, tuple[dict[str, Any], Path]]:
    """External manifests under PLUGINS_ROOT (`*/task.json`) that their folder's `plugin.json`
    contributes, by task id."""
    out: dict[str, tuple[dict[str, Any], Path]] = {}
    for path in sorted(plugins.glob("*/task.json")):
        try:
            m = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        runtime = m.get("runtime") or {}
        tid = m.get("id")
        if not isinstance(tid, str) or runtime.get("type") != "external" or not runtime.get("command"):
            continue
        if tid not in contributed_tasks(path.parent):
            print(f"[rw-runner] {tid}: no plugin.json in {path.parent.name} contributes it", file=sys.stderr)
            continue
        if only and tid not in only:
            continue
        out[tid] = (m, path.parent)
    return out


# A builtin entry `module:function` as its own process, for a scheduler job.
ENTRY_PROCESS = (
    "import importlib, sys; module, _, name = sys.argv[1].partition(':'); "
    "raise SystemExit(int(getattr(importlib.import_module(module), name)(sys.argv[2]) or 0))"
)


def scheduled_manifests(plugins: Path, only: set[str], python: Path) -> dict[str, tuple[dict[str, Any], Path]]:
    """Builtin item and row tasks of the plugins and the app, as scheduler jobs run by the app's interpreter."""
    out: dict[str, tuple[dict[str, Any], Path]] = {}
    root = plugins.parent
    for path in sorted([*plugins.glob("*/task*.json"), *root.glob("backend/app/*/task.json")]):
        try:
            m = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        runtime = m.get("runtime") if isinstance(m, dict) else None
        if not isinstance(runtime, dict) or runtime.get("type") != "builtin" or ":" not in str(runtime.get("entry")):
            continue
        tid = m.get("id")
        source_dicom = tid == "dicom.convert" and m.get("input") == "source"
        if (
            not isinstance(tid, str)
            or (m.get("input") not in ("items", "rows") and not source_dicom)
            or (only and tid not in only)
        ):
            continue
        if source_dicom:
            runtime = {"entry": "app.tasks.scheduled_dicom:run"}
        command = [str(python), "-c", ENTRY_PROCESS, runtime["entry"], "{job_dir}"]
        environment = {"PYTHONPATH": f"{root}:{root / 'backend'}:{root / 'plugins/dicom/src'}"}
        out[tid] = ({**m, "runtime": {"type": "external", "command": command, "environment": environment}}, path.parent)
    return out


def checked_manifests(
    manifests: dict[str, tuple[dict[str, Any], Path]],
    supervisor: Supervisor | None = None,
    reports: dict[str, Any] | None = None,
) -> dict[str, tuple[dict[str, Any], Path]]:
    """Run optional plugin-owned startup checks before advertising a task."""
    available: dict[str, tuple[dict[str, Any], Path]] = {}
    for task_id, (manifest, plugin_dir) in manifests.items():
        if (manifest.get("resources") or {}).get("gpu") in {
            "required",
            "optional",
        } and supervisor is None:
            report = inspect_host()
            print(
                f"[rw-runner] {task_id}: containment not verified: " + ", ".join(report["blockers"]),
                file=sys.stderr,
            )
            continue
        check = plugin_dir / "check.py"
        if not check.is_file():
            available[task_id] = (manifest, plugin_dir)
            continue
        try:
            result = subprocess.run(
                isolated_argv(supervisor.python if supervisor else sys.executable, check),
                cwd=plugin_dir,
                env={
                    **supervisor.environment(manifest),
                    "CUDA_VISIBLE_DEVICES": ",".join(supervisor.check_devices()),
                }
                if supervisor
                else task_environment(),
                capture_output=True,
                timeout=120,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            print(f"[rw-runner] {task_id}: startup check failed: {exc}", file=sys.stderr)
            continue
        if result.returncode != 0:
            detail = (result.stderr or result.stdout).decode(errors="replace").strip()[-1000:]
            print(f"[rw-runner] {task_id}: startup check failed: {detail}", file=sys.stderr)
            continue
        detail = result.stdout.decode(errors="replace").strip()
        if reports is not None and detail:
            try:
                report = json.loads(detail.splitlines()[-1])
                if isinstance(report, dict):
                    reports[task_id] = report
            except (TypeError, ValueError):
                pass
        if detail:
            print(f"[rw-runner] {task_id}: {detail}", flush=True)
        available[task_id] = (manifest, plugin_dir)
    return available


@dataclass
class Running:
    job_dir: Path
    proc: subprocess.Popen[bytes]
    log: Any
    term_at: float | None = None


class Runner:
    def __init__(
        self,
        workspace: Path,
        plugins: Path,
        tasks: set[str],
        concurrency: int,
        deployment: Path | None = None,
        app_python: Path | None = None,
    ) -> None:
        self.queue = workspace / "queue"
        self.plugins = plugins
        self.only = tasks
        self.concurrency = max(1, concurrency)
        self.runner_id = f"{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:6]}"
        self.running: dict[str, Running] = {}
        self.last_beat = 0.0
        self.supervisor = configured_supervisor(deployment, workspace) if deployment else None
        if self.supervisor:
            self.supervisor.verify()
            if bus := self.supervisor.session_bus:
                reachable = ", ".join(bus["reachable"] or ["unknown"])
                state = "contained" if bus["contained"] else f"reachable from GPU attempts ({reachable})"
                print(f"[rw-runner] session bus: {state}", flush=True)
        self.reports: dict[str, Any] = {}
        self.manifests = checked_manifests(load_manifests(plugins, tasks), self.supervisor, self.reports)
        self.scheduled = (
            scheduled_manifests(plugins, tasks, app_python)
            if app_python and self.supervisor and self.supervisor.config["backend"] == "slurm"
            else {}
        )
        self.manifests = {**self.scheduled, **self.manifests}

    def heartbeat(self, force: bool = False) -> None:
        now = time.monotonic()
        if not force and now - self.last_beat < HEARTBEAT_S:
            return
        self.last_beat = now
        (self.queue / "runners").mkdir(parents=True, exist_ok=True)
        write_json_atomic(
            self.queue / "runners" / f"{self.runner_id}.json",
            {
                "tasks": sorted(self.manifests),
                "gpu": os.environ.get("CUDA_VISIBLE_DEVICES"),
                "pid": os.getpid(),
                "at": utc_now(),
                "model_catalog": next(
                    (r["model_catalog"] for r in self.reports.values() if r.get("model_catalog")), None
                ),
                "running": sorted(
                    [
                        *self.running,
                        *(
                            [Path(self.supervisor.record["job"]).name]
                            if self.supervisor and self.supervisor.record
                            else []
                        ),
                    ]
                ),
                "execution": {
                    "backend": self.supervisor.config["backend"],
                    "limits": self.supervisor.config["limits"],
                    "session_bus": self.supervisor.session_bus,
                    "gpus_per_run": self.supervisor.config["limits"]["gpus"],
                    "allocation": self.supervisor.pool.identity(),
                    **self.supervisor.capabilities,
                    "last_error": self.supervisor.last_error,
                    "inventory": self.supervisor.inventory_snapshot(),
                    "scheduler": self.supervisor.scheduler_snapshot(),
                    "roots": {
                        name: self.supervisor.config.get(name, [])
                        for name in ("source_roots", "derived_roots", "managed_datasets")
                    },
                }
                if self.supervisor
                else None,
            },
        )

    def stop_heartbeat(self) -> None:
        (self.queue / "runners" / f"{self.runner_id}.json").unlink(missing_ok=True)

    def claim(self, job_dir: Path) -> bool:
        if job_dir.is_symlink() or job_dir.resolve().parent != self.queue.resolve() or stopping(job_dir):
            return False
        try:
            fd = os.open(job_dir / "claim", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        except FileExistsError:
            return False
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump({"runner_id": self.runner_id, "pid": os.getpid(), "at": utc_now()}, fh)
        return True

    def pending(self) -> list[Path]:
        out: list[Path] = []
        if not self.queue.is_dir():
            return out
        for job in sorted(self.queue.iterdir()):
            if job.is_symlink() or job.name == "runners" or not (job / "job.json").is_file():
                continue
            if (job / "claim").exists() or stopping(job):
                continue
            if job_task_id(job) not in self.manifests:
                continue
            out.append(job)
        return out

    def supervised(self, tid: str | None) -> bool:
        """GPU and scheduled tasks start through the supervisor (admission, devices, attempt record)."""
        if tid not in self.manifests or self.supervisor is None:
            return False
        manifest, _ = self.manifests[tid]
        return (manifest.get("resources") or {}).get("gpu") in {"required", "optional"} or tid in self.scheduled

    def start(self, job_dir: Path) -> None:
        if job_dir.is_symlink() or job_dir.resolve().parent != self.queue.resolve():
            return
        if (job_dir / "job.json").is_symlink() or stopping(job_dir):
            return
        tid = job_task_id(job_dir)
        if self.supervised(tid):
            assert tid is not None and self.supervisor is not None
            manifest, plugin_dir = self.manifests[tid]
            try:
                self.supervisor.start(job_dir, manifest, plugin_dir, self.claim)
            except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
                self.supervisor.last_error = str(exc)
                if self.claim(job_dir):
                    write_json_atomic(job_dir / "result.json", {"status": "failed", "error": str(exc)})
                    write_json_atomic(job_dir / "exit.json", {"code": 125, "at": utc_now(), "cleanup_verified": True})
            return
        if tid is None or tid not in self.manifests or not self.claim(job_dir):
            return
        if (job_dir / "cancel").exists():
            write_json_atomic(
                job_dir / "exit.json",
                {"code": -signal.SIGTERM, "at": utc_now(), "runner_id": self.runner_id},
            )
            return
        manifest, plugin_dir = self.manifests[tid]
        argv = [
            str(a).replace("{python}", sys.executable).replace("{job_dir}", str(job_dir))
            for a in manifest["runtime"]["command"]
        ]
        log = None
        try:
            fd = os.open(job_dir / "task.log", os.O_WRONLY | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW, 0o600)
            log = os.fdopen(fd, "ab")
            env = {**task_environment(), "RW_JOB_DIR": str(job_dir)}
            proc = subprocess.Popen(
                argv, cwd=plugin_dir, stdout=log, stderr=subprocess.STDOUT, env=env, start_new_session=True
            )
        except OSError as exc:
            if log is not None:
                log.close()
            write_json_atomic(
                job_dir / "exit.json",
                {
                    "code": 1,
                    "at": utc_now(),
                    "runner_id": self.runner_id,
                    "error": type(exc).__name__,
                },
            )
            return
        self.running[job_dir.name] = Running(job_dir, proc, log)
        print(f"[rw-runner] {tid} {job_dir.name} started (pid {proc.pid})", flush=True)

    def reap(self) -> None:
        if self.supervisor:
            self.supervisor.poll()
        for name, r in list(self.running.items()):
            code = r.proc.poll()
            if code is None:
                if (r.job_dir / "cancel").exists():
                    if r.term_at is None:
                        signal_group(r.proc, signal.SIGTERM)
                        r.term_at = time.monotonic()
                    elif time.monotonic() - r.term_at > KILL_AFTER_S:
                        signal_group(r.proc, signal.SIGKILL)
                continue
            signal_group(r.proc, signal.SIGKILL)  # a leftover child must not keep writing the job folder
            r.log.close()
            write_json_atomic(
                r.job_dir / "exit.json",
                {"code": code, "at": utc_now(), "runner_id": self.runner_id},
            )
            print(f"[rw-runner] {name} exited with {code}", flush=True)
            del self.running[name]

    def step(self) -> None:
        self.heartbeat()
        self.reap()
        supervised = False
        for job_dir in self.pending():
            if len(self.running) >= self.concurrency:
                break
            if self.supervised(job_task_id(job_dir)):
                # One supervised start per poll: its admission can hash gigabytes, and the
                # supervisor holds one attempt at a time anyway.
                if supervised:
                    continue
                supervised = True
            self.start(job_dir)
            self.heartbeat()  # a long admission must not make the runner look stale

    def run(self, poll: float, once: bool) -> int:
        self.heartbeat(force=True)
        try:
            while True:
                self.step()
                if (
                    once
                    and not self.running
                    and not (self.supervisor and self.supervisor.record)
                    and not self.pending()
                ):
                    return 0
                time.sleep(poll)
        except KeyboardInterrupt:
            return 0
        finally:
            try:
                self.stop_tasks()
            finally:
                self.stop_heartbeat()

    def stop_tasks(self) -> None:
        if self.supervisor:
            self.supervisor.stop()
        for running in self.running.values():
            if running.proc.poll() is None:
                signal_group(running.proc, signal.SIGTERM)
        deadline = time.monotonic() + KILL_AFTER_S
        while any(r.proc.poll() is None for r in self.running.values()) and time.monotonic() < deadline:
            time.sleep(0.05)
        for running in self.running.values():
            if running.proc.poll() is None:
                signal_group(running.proc, signal.SIGKILL)
            running.proc.wait(timeout=5)
        self.reap()


def _stop(_signum: int, _frame: Any) -> None:
    """SIGTERM behaves like Ctrl-C: stop children, remove the heartbeat."""
    raise KeyboardInterrupt


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Radiology Workbench host runner")
    ap.add_argument("--workspace", type=Path, help="WORKSPACE_ROOT as seen on the host")
    ap.add_argument("--plugins", type=Path, help="PLUGINS_ROOT (external manifests)")
    ap.add_argument("--deployment", type=Path, help="Private operator-owned deployment JSON")
    ap.add_argument("--app-python", type=Path, help="The app's interpreter: builtin tasks may run as scheduler jobs")
    ap.add_argument(
        "--verify-host",
        action="store_true",
        help="With --preflight --deployment: run GPU-free effect checks",
    )
    ap.add_argument("--preflight", action="store_true", help="Report containment prerequisites; do not run jobs")
    ap.add_argument("--tasks", default="", help="comma-separated task ids (default: all)")
    ap.add_argument("--concurrency", type=int, default=1)
    ap.add_argument("--poll", type=float, default=1.0, help="seconds between queue scans")
    ap.add_argument("--once", action="store_true", help="exit when the queue is empty (tests)")
    a = ap.parse_args(argv)
    configured: Supervisor | None = None
    if a.deployment:
        try:
            configured = configured_supervisor(a.deployment, a.workspace.resolve() if a.workspace else None)
        except (OSError, ValueError) as exc:
            print(f"[rw-runner] invalid deployment: {exc}", file=sys.stderr)
            return 2
        a.workspace = configured.workspace
    if a.verify_host and not (a.preflight and configured):
        ap.error("--verify-host requires --preflight and --deployment")
    if a.preflight:
        try:
            report = configured.diagnostics(verify_host=a.verify_host) if configured else inspect_host()
        except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
            report = {"ready": False, "error": str(exc)}
        print(json.dumps(report, indent=2))
        return 0 if report["ready"] else 2
    if a.workspace is None or a.plugins is None:
        ap.error("--workspace and --plugins are required unless --preflight is used")
    only = {t.strip() for t in a.tasks.split(",") if t.strip()}
    try:
        runner = Runner(a.workspace.resolve(), a.plugins.resolve(), only, a.concurrency, a.deployment, a.app_python)
    except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
        print(f"[rw-runner] deployment unavailable: {exc}", file=sys.stderr)
        return 2
    if not runner.manifests:
        print(f"[rw-runner] no external manifests under {a.plugins}", file=sys.stderr)
        return 2
    print(f"[rw-runner] {runner.runner_id}: {', '.join(sorted(runner.manifests))}", flush=True)
    signal.signal(signal.SIGTERM, _stop)
    return runner.run(a.poll, a.once)


if __name__ == "__main__":
    sys.exit(main())
