"""CTF-24, CTF-25: `rw-mcp` speaks MCP over stdio and drives a live server through CTFlow."""

from __future__ import annotations

import base64
import contextlib
import gzip
import io
import json
import os
import signal
import subprocess
import sys
import time
import zlib
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from PIL import Image

from tests.conftest import free_port, poll
from tests.test_ctflow_client import API
from tests.test_ctflow_client import live as live
from tests.test_tasks import ITEMS
from tools.make_fixtures import DATASET

NO_MASK = "case_00013.01.complete.-"
NO_IMAGE = "case_00010.01.complete.-"
SESSION_CODE = "c" * 43
RW_MCP = Path(__file__).resolve().parents[2] / "scripts" / "rw-mcp.py"


class Mcp:
    def __init__(self, proc: subprocess.Popen[str]) -> None:
        self.proc, self.next_id = proc, 0

    def send(self, method: str, **params: Any) -> None:
        self.next_id += 1
        assert self.proc.stdin
        message = {"jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params}
        self.proc.stdin.write(json.dumps(message) + "\n")
        self.proc.stdin.flush()

    def request(self, method: str, **params: Any) -> dict[str, Any]:
        self.send(method, **params)
        assert self.proc.stdout
        reply = json.loads(self.proc.stdout.readline())
        assert reply["id"] == self.next_id
        return dict(reply)

    def tool(self, name: str, **arguments: Any) -> tuple[str, bool]:
        result = self.request("tools/call", name=name, arguments=arguments)["result"]
        return str(result["content"][0]["text"]), bool(result["isError"])

    def tools(self) -> list[str]:
        return [t["name"] for t in self.request("tools/list")["result"]["tools"]]


@contextlib.contextmanager
def mcp(tmp_path: Path, url: str, *extra: str, **environ: str) -> Iterator[Mcp]:
    """A running `rw-mcp`; it downloads volumes under `tmp_path/volumes`."""
    volumes = tmp_path / "volumes"
    volumes.mkdir(exist_ok=True)
    env = {**os.environ, "XDG_CONFIG_HOME": str(tmp_path / "config"), "TMPDIR": str(volumes)}
    env.pop("CTFLOW_REVIEWER", None)
    env.update(environ)
    proc = subprocess.Popen(
        [sys.executable, str(RW_MCP), "--url", url, *extra],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=env,
    )  # fmt: skip
    try:
        yield Mcp(proc)
    finally:
        assert proc.stdin
        proc.stdin.close()
        proc.wait(10)


def test_tools_list_and_the_query_tool_plans_while_the_run_tool_acts_as_agent(
    live: tuple[str, str], tmp_path: Path
) -> None:
    url, pid = live
    with mcp(tmp_path, url, "--reviewer", "Agent T", "--project", pid) as server:
        init = server.request("initialize", protocolVersion="2024-11-05")["result"]
        assert init["serverInfo"]["name"] == "rw-mcp"
        assert server.tools() == ["ctflow_commands", "ctflow_query", "ctflow_run", "ctflow_logs"]
        assert server.request("nope")["error"]["code"] == -32601
        assert "diagnose <run or operation>" in server.tool("ctflow_commands")[0]

        planned, failed = server.tool("ctflow_query", line=f"segment.threshold {ITEMS[0]}")
        assert not failed and "→" in planned
        assert httpx.get(f"{url}{API}/projects/{pid}/task-runs").json() == []  # nothing started

        text, failed = server.tool("ctflow_run", line="segment.threshold all")
        assert not failed and "task-run" in text
        run_id = text.split("task-run ")[1].split()[0]
        runs = httpx.get(f"{url}{API}/projects/{pid}/task-runs").json()
        assert runs[0]["origin"]["client"] == "agent" and runs[0]["reviewer"] == "Agent T"

        deadline = time.monotonic() + 60
        while "completed" not in server.tool("ctflow_query", line=f"status {run_id}")[0]:
            assert time.monotonic() < deadline
            time.sleep(0.2)
        diagnosis, _ = server.tool("ctflow_query", line=f"diagnose {run_id}")
        assert "failed" in diagnosis and "e.g." in diagnosis  # the fixture's corrupt image
        everything, failed = server.tool("ctflow_logs", ref=run_id)
        last, _ = server.tool("ctflow_logs", ref=run_id, tail=1)
        assert not failed and 0 < len(last) < len(everything)


def test_the_run_tool_needs_a_reviewer_and_errors_are_tool_errors(
    live: tuple[str, str], tmp_path: Path
) -> None:
    url, pid = live
    with mcp(tmp_path, url, "--project", pid) as server:
        text, failed = server.tool("ctflow_run", line="runs")
        assert failed and "reviewer" in text
        text, failed = server.tool("ctflow_query", line="status missing-id")
        assert failed and text.startswith("error:")
        assert server.tool("nope")[1] is True


def test_image_tools_exist_only_for_the_projects_named_at_start(tmp_path: Path) -> None:
    # Nothing listens here: a refusal that does not complain about the app made no request.
    url = f"http://127.0.0.1:{free_port()}"
    with mcp(tmp_path, url, "--project", "open") as server:
        assert "ctflow_slices" not in server.tools() and "ctflow_mask_qc" not in server.tools()
        assert "Unknown tool" in server.tool("ctflow_slices", item=ITEMS[0])[0]
    with mcp(tmp_path, url, "--images", "open, other") as server:
        tools = server.tools()[-2:]
        assert tools == ["ctflow_slices", "ctflow_mask_qc"]
        for tool in tools:
            for project, reason in (("closed", "not started with"), ("open", "is the app running")):
                for arguments in ({"project": project}, {}):  # the project stays the session's
                    text, failed = server.tool(tool, item=ITEMS[0], **arguments)
                    assert failed and reason in text


@pytest.mark.parametrize("live", [SESSION_CODE], indirect=True, ids=["gated"])
def test_image_tools_show_a_series_with_and_without_a_mask_behind_the_session_code(
    live: tuple[str, str], tmp_path: Path
) -> None:
    url, pid = live
    secret = str(tmp_path / "credential")
    with mcp(tmp_path, url, "--images", pid, RW_CREDENTIAL_FILE=secret) as server:

        def look(item: str, **options: Any) -> tuple[str, str]:
            arguments = {"item": item, "plane": "axial", "start": 24, "count": 1, **options}
            result = server.request("tools/call", name="ctflow_slices", arguments=arguments)[
                "result"
            ]
            assert not result["isError"], result
            info, image = result["content"]
            assert image["type"] == "image" and image["mimeType"] == "image/jpeg"
            with Image.open(io.BytesIO(base64.b64decode(image["data"]))) as preview:
                preview.verify()
            return info["text"].splitlines()[0], image["data"]

        title, with_overlay = look(ITEMS[0], project=pid)
        assert pid in title and ITEMS[0] in title and "imported" in title
        ct_only = look(ITEMS[0], overlay=False)[1]
        assert with_overlay != ct_only
        assert look(NO_MASK)[1] == look(NO_MASK, overlay=False)[1]
        assert not server.tool("ctflow_mask_qc", item=ITEMS[0])[1]
        text, failed = server.tool("ctflow_mask_qc", item=NO_MASK)
        assert failed and "no mask" in text
        assert not list((tmp_path / "volumes").iterdir())  # nothing outlives its call

        removed = httpx.delete(
            f"{url}{API}/projects/{pid}/segmentations/imported",
            headers={"Authorization": f"Bearer {SESSION_CODE}"},
        )
        assert removed.is_success
        assert look(ITEMS[0])[1] == ct_only
        text, failed = server.tool("ctflow_mask_qc", item=ITEMS[0])
        assert failed and "no active segmentation set" in text


def test_a_failed_call_names_its_cause_and_the_next_one_works(
    live: tuple[str, str], tmp_path: Path, fixtures_copy: Path
) -> None:
    url, pid = live
    damaged = fixtures_copy / DATASET / "nifti/01_case_00001_0000.nii.gz"
    content = gzip.decompress(damaged.read_bytes())
    packer = zlib.compressobj(wbits=31)
    start = packer.compress(content[: len(content) // 2]) + packer.flush(zlib.Z_FULL_FLUSH)
    damaged.write_bytes(start + b"\xff" * 64)  # not a deflate block: zlib.error, not a gzip error
    with mcp(tmp_path, url, "--project", pid, "--images", pid) as server:
        for tool, arguments, cause in (
            ("ctflow_slices", {"item": ITEMS[0]}, "damaged"),
            ("ctflow_slices", {"item": NO_IMAGE}, "image file is missing"),
            ("ctflow_query", {}, "'line'"),
        ):
            text, failed = server.tool(tool, **arguments)
            assert failed and cause in text
        assert not server.tool("ctflow_slices", item=ITEMS[1])[1]


def test_a_stopped_server_leaves_no_volume_and_no_renderer(
    live: tuple[str, str], tmp_path: Path
) -> None:
    url, pid = live
    volumes, started = tmp_path / "volumes", tmp_path / "renderer.pid"
    renderer = tmp_path / "slow-python"
    renderer.write_text(f'#!/bin/sh\necho $$ > "{started}"\nexec sleep 60\n')
    renderer.chmod(0o755)
    options = ("--project", pid, "--images", pid)
    for first in (signal.SIGTERM, signal.SIGINT, None):  # None: the call ends by itself
        with mcp(tmp_path, url, *options, RW_MCP_IMAGE_PYTHON=str(renderer)) as server:
            server.send("tools/call", name="ctflow_slices", arguments={"item": ITEMS[0]})
            poll(lambda: started.exists() and started.read_text().endswith("\n"))
            image, _ = volumes.rglob("*.nii")
            for n in range(10_000):  # a removal that lasts long enough to interrupt
                (image.parent / str(n)).touch()
            drawing = int(started.read_text())
            if first:
                server.proc.send_signal(first)
            else:
                os.kill(drawing, signal.SIGKILL)
            with contextlib.suppress(FileNotFoundError):
                while len(os.listdir(image.parent)) == 10_002:
                    pass
            for _ in range(100):
                server.proc.send_signal(first or signal.SIGTERM)
                time.sleep(0.001)
            server.proc.wait(10)
            assert not list(volumes.iterdir())
            with pytest.raises(ProcessLookupError):
                os.kill(drawing, 0)
        started.unlink()


def test_a_file_that_holds_no_session_code_is_not_quoted(tmp_path: Path) -> None:
    secret = tmp_path / "credential"
    secret.write_text("PORT=1\nTOKEN=hidden\n")
    url = f"http://127.0.0.1:{free_port()}"
    options = ("--project", "open", "--images", "open")
    with mcp(tmp_path, url, *options, RW_CREDENTIAL_FILE=str(secret)) as server:
        for tool, arguments in (
            ("ctflow_query", {"line": "runs"}),
            ("ctflow_slices", {"item": ITEMS[0]}),
        ):
            text, failed = server.tool(tool, **arguments)
            assert failed and str(secret) in text and "hidden" not in text
