"""TST-01: normalizer, indexer units, validator, case summaries over the synthetic fixtures.

No workspace/job manager: `PathResolver` + `PathGuard` are built directly over `data_root`,
and `indexer.probe_batch` is called in-process (IMP-05..08/10/11).
"""

from __future__ import annotations

import json
import pickle
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import nibabel as nib
import numpy as np
import pytest

from app.core.paths import PathGuard, PathResolver
from app.ingest import indexer
from app.ingest.cases import build_cases, first_scans, order_scans
from app.ingest.models import Item, QcWarning
from app.ingest.normalize import Draft, build_drafts
from app.ingest.parsers import ParsedInputs, parse_inputs
from app.ingest.service import IngestService
from app.ingest.validator import finalize, probes_for
from tests.conftest import forbid_source_writes
from tests.packs import CCRCC_RULES

IMPORT = "01JIMPORT0000000000000000A"


def load_inputs(root: Path) -> ParsedInputs:
    return parse_inputs(
        {
            "metadata": (root / "metadata.jsonl").read_bytes(),
            "phase": (root / "phase.json").read_bytes(),
            "voi_catalog": (root / "voi/voi_catalog.jsonl").read_bytes(),
        }
    )


def resolver_for(root: Path) -> PathResolver:
    return PathResolver({"DATA": root}, PathGuard([root]))


def run_index(
    drafts: list[Draft], previous: dict[str, Item] | None = None
) -> tuple[list[Item], list[QcWarning]]:
    results = {}
    for batch in indexer.batches(probes_for(drafts)):
        for r in indexer.probe_batch(batch):
            results[r.item_id] = r
    return finalize(drafts, results, previous or {}, IMPORT)


@pytest.fixture
def indexed(data_root: Path) -> tuple[dict[str, Item], list[QcWarning]]:
    drafts = build_drafts(load_inputs(data_root), resolver_for(data_root), "DATA", CCRCC_RULES)
    items, warnings = run_index(drafts)
    return {i.item_id: i for i in items}, warnings


def codes_of(warnings: list[QcWarning], case_id: str) -> set[str]:
    return {w.code for w in warnings if w.case_id == case_id}


def test_expected_defects_present(
    fixtures_copy: Path, indexed: tuple[dict[str, Item], list[QcWarning]]
) -> None:
    items, warnings = indexed
    expected = json.loads((fixtures_copy / "expected.json").read_text())
    for d in expected["defects"]:
        if d["code"] == "fingerprint_changed":
            continue
        assert d["code"] in codes_of(warnings, d["case_id"]), d
    for w in warnings:
        assert w.item_id in items and w.detected_at.endswith("Z")
        assert w.code in items[w.item_id].warning_codes
    for case_id in ("case_00001", "case_00002", "case_00003"):
        assert codes_of(warnings, case_id) == set()


def test_healthy_items(indexed: tuple[dict[str, Item], list[QcWarning]]) -> None:
    items, _ = indexed
    it = items["case_00001.01.complete.-"]
    assert it.status == "active" and it.phase.canonical == "NC" and it.phase.source == "phase"
    assert it.image is not None and it.image.ref == "DATA:nifti/01_case_00001_0000.nii.gz"
    assert it.masks["imported"].ref == "DATA:seg/01_case_00001.nii.gz"
    assert it.image.fp and it.masks["imported"].fp
    assert it.geometry is not None and it.geometry.shape == [64, 64, 48]
    assert it.geometry.orientation == "RAS"
    assert it.labels_present == [1, 2, 3]
    assert it.extra["series_uid"] and "relative_path" not in it.extra
    assert items["case_00001.02.complete.-"].phase.canonical == "CMP"
    assert items["case_00001.03.complete.-"].phase.raw == "VEN"
    override = items["case_00003.02.complete.-"].phase
    assert (override.canonical, override.source) == ("EP", "phase.json")
    voi = items["case_00001.03.voi.L"]
    assert voi.scope == "voi" and voi.phase == items["case_00001.03.complete.-"].phase
    assert voi.patient_id == "P001" and "group" not in voi.extra and voi.geometry is not None
    assert voi.geometry.shape == [32, 32, 32] and voi.labels_present


def test_modality_is_a_typed_field(indexed: tuple[dict[str, Item], list[QcWarning]]) -> None:
    """`modality` comes from the input field; VOIs inherit their scan's value."""
    items, _ = indexed
    ct = items["case_00001.01.complete.-"]
    assert ct.modality == "CT" and ct.extra["modality"] == "CT"  # extra kept for variables
    assert items["case_00061.02.complete.-"].modality == "MR"
    assert items["case_00001.03.voi.L"].modality == "CT"
    assert "modality" in Item.model_validate(ct.model_dump()).model_dump()


def test_modality_absent_is_null(tmp_path: Path) -> None:
    root = tmp_path / "root"
    _write(root / "nifti/01_case_00001_0000.nii.gz", np.zeros((4, 4, 4), dtype=np.int16))
    meta = _rows(
        {"case_id": "case_00001", "scan_idx": "01", "filename": "01_case_00001_0000.nii.gz"}
    )
    items, _ = run_index(
        build_drafts(parse_inputs({"metadata": meta}), resolver_for(root), "DATA", CCRCC_RULES)
    )
    assert items[0].modality is None and "modality" not in items[0].extra
    legacy = items[0].model_dump(exclude={"modality"})  # index written before the field
    assert Item.model_validate(legacy).modality is None


def test_modality_codes_and_mr_image_component(tmp_path: Path) -> None:
    """DCM-12: modality is a DICOM code; an MR item names its image component, VOIs inherit it."""
    root = tmp_path / "root"
    rows = [  # (scan_idx, modality, converter component) → expected (modality, component)
        ("01", "MR", "PHASE", ("MR", "PHASE")),
        ("02", "mri", "magnitude", ("MR", "MAGNITUDE")),
        ("03", "MR", "UNKNOWN", ("MR", None)),
        ("04", "ct", "", ("CT", None)),
        ("05", "CT", "PHASE", ("CT", None)),  # a component only describes MR
    ]
    for idx, *_ in rows:
        _write(root / f"nifti/{idx}_case_00001_0000.nii.gz", np.zeros((4, 4, 4), dtype=np.int16))
    _write(root / "voi/a.nii.gz", np.zeros((4, 4, 4), dtype=np.int16))
    meta = _rows(
        *(
            {"case_id": "case_00001", "scan_idx": idx, "modality": mod,
             "filename": f"{idx}_case_00001_0000.nii.gz", "mri_image_component": comp}
            for idx, mod, comp, _ in rows
        )
    )  # fmt: skip
    cat = _rows(
        {"case_id": "case_00001", "scan_idx": "01", "side": "L", "image_path": "voi/a.nii.gz"}
    )
    parsed = parse_inputs({"metadata": meta, "voi_catalog": cat})
    items_l, _ = run_index(build_drafts(parsed, resolver_for(root), "DATA", CCRCC_RULES))
    items = {i.item_id: i for i in items_l}
    for idx, _mod, _comp, expected in rows:
        it = items[f"case_00001.{idx}.complete.-"]
        assert (it.modality, it.image_component) == expected
    voi = items["case_00001.01.voi.L"]
    assert (voi.modality, voi.image_component) == ("MR", "PHASE")
    legacy = items["case_00001.01.complete.-"].model_dump(exclude={"image_component"})
    assert Item.model_validate(legacy).image_component == "PHASE"  # index written before


def test_defect_items(indexed: tuple[dict[str, Item], list[QcWarning]]) -> None:
    items, warnings = indexed
    assert items["case_00010.01.complete.-"].status == "missing"
    outside = items["case_00012.01.complete.-"]
    assert outside.status == "missing" and outside.image is None
    assert items["case_00013.01.complete.-"].masks == {}
    assert items["case_00014.01.voi.L"].status == "missing"
    assert items["case_00014.01.voi.R"].masks == {}
    assert items["case_00015.01.complete.-"].geometry is not None
    assert items["case_00019.01.voi.-"].side == "-"
    dup = items["case_00020.01.complete.-"]
    assert dup.phase.canonical == "NP"  # first row kept
    assert [w.code for w in warnings if w.item_id == dup.item_id] == ["duplicate_row_identity"]
    assert items["case_00011.01.complete.-"].image is not None  # exists but unreadable
    unreadable = [w for w in warnings if w.code == "unreadable_file"]
    assert unreadable and unreadable[0].field == "image" and unreadable[0].path_ref


def test_excluded_upstream_and_npy(indexed: tuple[dict[str, Item], list[QcWarning]]) -> None:
    items, warnings = indexed
    ex = items["case_00022.01.complete.-"]
    assert ex.status == "excluded_upstream" and ex.image is None
    # DCM-34: its unconverted scans keep the converter's reason; the skipped one has none
    assert codes_of(warnings, "case_00022") == {"conversion_failed", "conversion_pending"}
    assert items["case_00022.02.complete.-"].status == "excluded_upstream"
    npy = items["case_00023.01.voi.L"]
    assert npy.image is not None and npy.image.format == "npy" and npy.image.fp
    assert npy.geometry is not None and npy.geometry.spacing == [0.8, 0.8, 1.5]
    assert npy.labels_present == [1, 2, 3]
    assert "missing_affine" not in npy.warning_codes


def test_cases_summary(indexed: tuple[dict[str, Item], list[QcWarning]]) -> None:
    items, warnings = indexed
    cases = {c.case_id: c for c in build_cases(list(items.values()), warnings, CCRCC_RULES)}
    c1 = cases["case_00001"]
    assert c1.phases == ["NC", "CMP", "NP"] and c1.n_scans == 3 and c1.n_items == 5
    assert c1.has_seg and c1.has_voi_L and c1.has_voi_R and c1.n_warnings == 0
    assert c1.patient_id == "P001" and c1.curation_status == "not_reviewed"
    assert cases["case_00022"].n_items == 0
    assert cases["case_00013"].has_seg is False
    assert cases["case_00010"].n_warnings >= 1


def _scan(idx: str, *, scope: str = "complete", status: str = "active", **extra: str) -> Item:
    return Item.model_validate({
        "item_id": f"c.{idx}.{scope}.-", "case_id": "c", "scan_idx": idx, "scope": scope,
        "side": "-", "status": status, "phase": {"canonical": "UNK", "source": "none"},
        "image": {"ref": f"DATA:{idx}.nii.gz", "fp": "x"}, "import_id": "i", "extra": extra,
    })  # fmt: skip


DYN: dict[str, str] = {"study_uid": "S", "days_from_first_scan": "0", "series_number": "7"}


@pytest.mark.parametrize(
    ("scans", "order"),
    [
        # no exam facts: by scan number, as a number; names by code point
        ([_scan("10"), _scan("2"), _scan("adc"), _scan("T2")], ["2", "10", "T2", "adc"]),
        # exams by day, then by lowest scan; a series by its number; no exam or day goes last
        (
            [
                _scan("01"),
                _scan("05", study_uid="B", days_from_first_scan="84", series_uid="x5"),
                _scan("02", study_uid="D"),
                _scan("03", study_uid="A", days_from_first_scan="9", series_number="10"),
                _scan("04", study_uid="A", days_from_first_scan="0", series_number="9"),
                _scan("09", study_uid="C", days_from_first_scan="84"),
            ],
            ["04", "03", "05", "09", "02", "01"],
        ),
        # the parts of one series stay together, the whole series first; no number goes last
        (
            [
                _scan("205", **DYN, series_uid="D#t4"),
                _scan("300", **DYN, series_uid="D"),
                _scan("203", **DYN, series_uid="D#t2"),
                _scan("144", **{**DYN, "series_number": "10"}, series_uid="A"),
                _scan("100", study_uid="S", series_uid="N"),
            ],
            ["300", "203", "205", "144", "100"],
        ),
        # a VOI takes its full scan's place, also when it is listed first
        (
            [_scan("2", scope="voi"), _scan("1"), _scan("2", study_uid="A")],
            ["2", "1"],
        ),
        # a negative number is a number; free text and absurd values count as missing
        (
            [
                _scan("1", **{**DYN, "series_number": "7²"}, series_uid="A"),
                _scan("2", **{**DYN, "days_from_first_scan": "nan"}, series_uid="B"),
                _scan("3", **{**DYN, "series_number": "9" * 5000}, series_uid="C"),
                _scan("4", **{**DYN, "series_number": "-1"}, series_uid="D"),
                _scan("5", study_uid="Z", days_from_first_scan="soon", series_number="S-1"),
            ],
            ["4", "2", "1", "3", "5"],
        ),
    ],
)
def test_scans_are_listed_in_reading_order(scans: list[Item], order: list[str]) -> None:
    """ADR-0057 §2; every scan list keeps this order."""
    assert order_scans(scans) == order


def test_a_case_opens_on_its_first_full_scan() -> None:
    """VW-15: active, with an image, in reading order; scans that are left out keep their place."""
    left_out = _scan("01", status="excluded_upstream", study_uid="A")
    scans = [left_out, _scan("02", study_uid="B"), _scan("05", study_uid="A")]
    assert order_scans(scans) == ["01", "05", "02"]
    assert first_scans(scans) == {"c": "c.05.complete.-"}
    assert first_scans([_scan("01", scope="voi"), _scan("02", status="missing")]) == {}


def test_probe_batch_is_picklable(data_root: Path) -> None:
    drafts = build_drafts(load_inputs(data_root), resolver_for(data_root), "DATA", CCRCC_RULES)
    batch = indexer.batches(probes_for(drafts))[0]
    assert len(batch) == indexer.BATCH_SIZE
    out = pickle.loads(pickle.dumps(indexer.probe_batch(pickle.loads(pickle.dumps(batch)))))
    assert [r.item_id for r in out] == [p.item_id for p in batch]


def _write(path: Path, data: Any, affine: Any = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    nib.save(nib.Nifti1Image(data, np.eye(4) if affine is None else affine), path)


def _rows(*rows: dict[str, Any]) -> bytes:
    return "".join(json.dumps(r) + "\n" for r in rows).encode()


def test_path_rules_and_ambiguity(tmp_path: Path) -> None:
    root = tmp_path / "root"
    vol = np.zeros((8, 8, 8), dtype=np.int16)
    _write(root / "nifti/01_case_00001_0000.nii.gz", vol)
    _write(root / "legacy/02_case_00001_0000.nii.gz", vol)
    _write(root / "voi/a.nii.gz", vol)
    meta = _rows(
        {"case_id": "case_00001", "scan_idx": "01", "filename": "01_case_00001_0000.nii.gz",
         "curated_phase": "ART", "phase": "VEN", "seg_path": "seg/missing.nii.gz"},
        {"case_id": "case_00001", "scan_idx": "02",
         "nifti_file": str(root / "legacy/02_case_00001_0000.nii.gz"), "phase": "NP"},
        {"case_id": "case_00001", "scan_idx": "03", "nifti_file": "/elsewhere/x.nii.gz"},
    )  # fmt: skip
    cat = _rows(
        {"case_id": "case_00001", "scan_idx": "01", "side": "left", "image_path": "voi/a.nii.gz"},
        {"case_id": "case_00001", "scan_idx": "01", "side": "_R", "image_path": "voi/a.nii.gz",
         "mask_path": "voi/none.nii.gz"},
        {"case_id": "case_00002", "scan_idx": "01", "side": "L", "image_path": "voi/a.nii.gz",
         "phase": "delayed"},
    )  # fmt: skip
    parsed = parse_inputs({"metadata": meta, "voi_catalog": cat})
    items_l, warnings = run_index(build_drafts(parsed, resolver_for(root), "DATA", CCRCC_RULES))
    items = {i.item_id: i for i in items_l}
    by = {(w.item_id, w.code, w.field) for w in warnings}
    s1 = "case_00001.01.complete.-"
    img1 = items[s1].image
    assert img1 is not None and img1.ref == "DATA:nifti/01_case_00001_0000.nii.gz"
    assert (s1, "ambiguous_phase", "phase") in by
    assert (s1, "missing_path", "mask") in by and (s1, "missing_seg", "mask") in by
    s2 = items["case_00001.02.complete.-"]
    assert s2.image and s2.image.ref == "DATA:legacy/02_case_00001_0000.nii.gz"  # relativized
    assert ("case_00001.03.complete.-", "outside_root", "image") in by
    for side in ("L", "R"):
        assert (f"case_00001.01.voi.{side}", "ambiguous_side", "side") in by
    assert ("case_00001.01.voi.L", "missing_voi_mask", "mask") in by
    assert ("case_00001.01.voi.R", "missing_voi_mask", "mask") in by
    orphan = items["case_00002.01.voi.L"]
    assert (orphan.phase.canonical, orphan.phase.source) == ("EP", "catalog")


def test_an_unpaired_voi_imports_as_side_dash(tmp_path: Path) -> None:
    """VOI-17: `-` is the side of an unpaired organ (what `voi.extract` writes), not ambiguous."""
    root = tmp_path / "root"
    vol = np.zeros((8, 8, 8), dtype=np.int16)
    _write(root / "nifti/01_case_00001_0000.nii.gz", vol)
    _write(root / "voi/liver.nii.gz", vol)
    meta = _rows(
        {"case_id": "case_00001", "scan_idx": "01", "filename": "01_case_00001_0000.nii.gz"}
    )
    voi = {
        "case_id": "case_00001",
        "image_path": "voi/liver.nii.gz",
        "mask_path": "voi/liver.nii.gz",
    }
    cat = _rows({**voi, "scan_idx": "01", "side": "-"}, {**voi, "scan_idx": "02", "side": "mid"})
    parsed = parse_inputs({"metadata": meta, "voi_catalog": cat})
    items_l, warnings = run_index(build_drafts(parsed, resolver_for(root), "DATA", CCRCC_RULES))
    by = {(w.item_id, w.code) for w in warnings}
    assert "case_00001.01.voi.-" in {i.item_id for i in items_l}
    assert ("case_00001.01.voi.-", "ambiguous_side") not in by
    assert ("case_00001.02.voi.-", "ambiguous_side") in by  # any other value still warns
    # the case filter counts a VOI of either kind
    idx = SimpleNamespace(
        items=items_l, cases=build_cases(items_l, warnings, CCRCC_RULES), warnings=warnings
    )
    project = SimpleNamespace(phase_vocabulary=[])
    svc = IngestService(
        SimpleNamespace(get=lambda _: project, project_dir=lambda _: tmp_path),  # type: ignore[arg-type]
        SimpleNamespace(load=lambda _: idx),  # type: ignore[arg-type]
        None,  # type: ignore[arg-type]
        None,  # type: ignore[arg-type]
        None,  # type: ignore[arg-type]
        variables=SimpleNamespace(case_values=lambda _: {}),  # type: ignore[arg-type]
    )
    assert [c.case_id for c in svc.cases("p", has_voi=True)] == ["case_00001"]
    assert svc.cases("p", has_voi=False) == []


def test_metadata_only_mode(tmp_path: Path) -> None:
    root = tmp_path / "root"
    _write(root / "nifti/01_case_00001_0000.nii.gz", np.zeros((4, 4, 4), dtype=np.int16))
    meta = _rows(
        {"case_id": "case_00001", "scan_idx": "01", "filename": "01_case_00001_0000.nii.gz"}
    )
    items, warnings = run_index(
        build_drafts(parse_inputs({"metadata": meta}), resolver_for(root), "DATA", CCRCC_RULES)
    )
    assert [i.status for i in items] == ["active"]
    assert {w.code for w in warnings} == {"missing_seg", "ambiguous_phase"}


def test_fingerprint_changed(data_root: Path, fixtures_copy: Path) -> None:
    expected = json.loads((fixtures_copy / "expected.json").read_text())
    defect = next(d for d in expected["defects"] if d["code"] == "fingerprint_changed")
    parsed, res = load_inputs(data_root), resolver_for(data_root)
    first, _ = run_index(build_drafts(parsed, res, "DATA", CCRCC_RULES))
    target = data_root / defect["mutate_after_index"]
    img: Any = nib.load(target)
    _write(target, np.asanyarray(img.dataobj) + 1, img.affine)
    _, warnings = run_index(
        build_drafts(parsed, res, "DATA", CCRCC_RULES), {i.item_id: i for i in first}
    )
    fp = [w for w in warnings if w.code == "fingerprint_changed"]
    assert [(w.case_id, w.field) for w in fp] == [(defect["case_id"], "image")]


def test_workers_open_sources_read_only(data_root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """BE-03: probing never opens a source path for writing."""
    bad: list[str] = []
    forbid_source_writes(monkeypatch, data_root, bad)
    run_index(build_drafts(load_inputs(data_root), resolver_for(data_root), "DATA", CCRCC_RULES))
    assert bad == []


@pytest.mark.parametrize("decode_json", [False, True])
def test_legacy_mask_migration_preserves_modern_mapping_and_validation(decode_json: bool) -> None:
    """SRC-04/PRJ-11: cache parsing retains legacy masks without accepting a malformed map."""
    from pydantic import ValidationError

    def load(raw):
        return (
            Item.model_validate_json(json.dumps(raw)) if decode_json else Item.model_validate(raw)
        )

    raw = {
        "item_id": "case_00001.01.complete.-",
        "case_id": "case_00001",
        "scan_idx": "01",
        "scope": "complete",
        "side": "-",
        "phase": {"canonical": "NP"},
        "import_id": IMPORT,
    }
    mask = {"ref": "DATA:mask.npy", "format": "npy", "fp": "retained-fingerprint"}
    legacy = load({**raw, "mask": mask})
    assert legacy.masks["imported"].model_dump() == legacy.mask.model_dump()
    assert legacy.masks["imported"].fp == "retained-fingerprint"
    assert legacy.masks["imported"].format == "npy"
    assert load({**raw, "mask": mask, "masks": {}}).masks == {}
    assert load({**raw, "mask": None}).masks == {}
    modern = load({**raw, "mask": mask, "masks": {"reviewed": mask}})
    assert set(modern.masks) == {"reviewed"}
    with pytest.raises(ValidationError):
        load({**raw, "mask": mask, "masks": None})
