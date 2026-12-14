"""The app's task settings code and the standalone converter's copy agree (TSK-19): the same
normalized settings, issues and settings hash for every shipped manifest, valid or not."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from rw_dicom import settings as converter

from app.tasks import schema as core

REPO = Path(__file__).resolve().parents[2]
MANIFESTS = sorted(
    [REPO / "backend/app/radiomics/task.json", *(REPO / "plugins").glob("*/task*.json")]
)


def _wrong(sub: dict[str, Any]) -> Any:
    """A value of the wrong type for a property schema."""
    return {
        "boolean": "yes",
        "string": 7,
        "integer": 1.5,
        "number": "x",
        "array": {},
        "object": [],
    }[sub.get("type", "string")]


@pytest.mark.parametrize("path", MANIFESTS, ids=lambda p: p.parent.name + "/" + p.name)
def test_both_copies_agree_on_every_shipped_manifest(path: Path) -> None:
    m = json.loads(path.read_text())
    schema, defaults = m["settings_schema"], m.get("defaults", {})
    core.check_schema(schema)
    converter.check_schema(schema)
    props: dict[str, Any] = schema.get("properties", {})
    cases: list[dict[str, Any]] = [{}, {"not_a_setting": 1}]
    cases += [{name: _wrong(sub)} for name, sub in props.items()]
    for settings in cases:
        mine, mine_issues = core.normalize(schema, defaults, settings)
        theirs, their_issues = converter.normalize(schema, defaults, settings)
        assert mine == theirs
        assert [(i.loc, i.msg, i.rule, i.severity) for i in mine_issues] == [
            (i.loc, i.msg, i.rule, i.severity) for i in their_issues
        ]
        assert core.settings_hash(m["id"], m["version"], mine) == converter.settings_hash(
            m["id"], m["version"], theirs
        )


def test_both_copies_refuse_the_same_schemas() -> None:
    for bad in ({"type": "date"}, {"type": "array"}, {"type": "object", "required": ["x"]}):
        with pytest.raises(ValueError) as a:
            core.check_schema(bad)
        with pytest.raises(ValueError) as b:
            converter.check_schema(bad)
        assert str(a.value) == str(b.value)
