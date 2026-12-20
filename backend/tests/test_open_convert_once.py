"""Open mode DICOM: concurrent requests for one volume convert it once (root cause of the flaky
cold-run `tasks-dicom.spec.ts`: the viewer's image load and "Save as NIfTI…" raced on the same
scratch temp file, and the loser's rename failed)."""

from __future__ import annotations

import asyncio
from pathlib import Path

from app.sources import open_service as sources


def test_concurrent_callers_share_one_conversion(tmp_path: Path) -> None:
    calls = 0
    dst = tmp_path / "volume.nii.gz"

    async def convert(root: str, files: list[str], out: Path, fp: str | None) -> str | None:
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.05)
        out.write_bytes(b"nii")
        return None

    async def both() -> list[str | None]:
        runs = (sources.convert_once("/r", ["a.dcm"], dst, convert=convert) for _ in range(3))
        return list(await asyncio.gather(*runs))

    assert asyncio.run(both()) == [None, None, None]
    assert calls == 1 and dst.read_bytes() == b"nii"
    assert sources._converting == {}  # nothing left in flight


def test_two_writers_of_one_volume_both_succeed(tmp_path: Path) -> None:
    """Across processes (no shared future), temp names are unique and the loser sees the file."""
    from concurrent.futures import ThreadPoolExecutor

    from app.sources import dicom_stage
    from tools.dicom_fixtures import write_series

    write_series(tmp_path / "s")
    files = sorted(p.name for p in (tmp_path / "s").iterdir())
    dst = tmp_path / "out" / "volume.nii.gz"
    dst.parent.mkdir()
    with ThreadPoolExecutor(4) as pool:
        errs = list(
            pool.map(lambda _: dicom_stage.convert_series(str(tmp_path / "s"), files, str(dst)),
                     range(4))
        )  # fmt: skip
    assert errs == [None] * 4 and dst.is_file()
    assert [p.name for p in dst.parent.iterdir()] == ["volume.nii.gz"]  # no temp left behind
