"""Study packs and the phase helpers they configure.

A pack is a first-party plugin contribution (`plugins/<id>/pack.json`, listed in the plugin's
`contributes.packs`, loaded by the plugin registry from the configured plugin folder): label
map, phase vocabulary + aliases + priority and an organ profile for `analyzer.target`. Applying
one to a project never deletes data. With no pack, phases stay raw (open vocabulary) and labels
are auto-named `label_{value}`.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

UNKNOWN_PHASE = "UNK"
# Raw values that always mean "no phase".
MISSING_PHASE_VALUES = frozenset({"", "UNDEFINED", "UNKNOWN", "N/A", "NONE"})


@dataclass(frozen=True)
class LabelSeed:
    value: int
    name: str
    color: str
    opacity: float
    visible: bool = True


@dataclass(frozen=True)
class Pack:
    id: str
    title: str
    label_map: tuple[LabelSeed, ...]
    phase_vocabulary: tuple[str, ...]
    phase_mapping: dict[str, str] = field(default_factory=dict)  # RAW (upper) -> canonical
    phase_priority: tuple[str, ...] = ()
    description: str = ""
    plugin: str = ""
    target_profile: str = "generic"
    clinical_tables: tuple[dict[str, Any], ...] = ()  # label table templates (`TableCreate` bodies)
    glossary: dict[str, str] = field(default_factory=dict)  # a code as shown -> its plain name


def parse_pack(raw: dict[str, Any], plugin: str) -> Pack:
    """`pack.json` → Pack; raises ValueError (KeyError/TypeError wrapped) on a bad file."""
    try:
        aliases: dict[str, list[str]] = raw.get("phase_aliases") or {}
        return Pack(
            id=str(raw["id"]),
            title=str(raw["title"]),
            description=str(raw.get("description", "")),
            label_map=tuple(LabelSeed(**e) for e in raw.get("label_map") or []),
            phase_vocabulary=tuple(raw.get("phase_vocabulary") or ()),
            phase_mapping={a.upper(): code for code, raws in aliases.items() for a in raws},
            phase_priority=tuple(raw.get("phase_priority") or (UNKNOWN_PHASE,)),
            plugin=plugin,
            target_profile=str(raw.get("target_profile") or "generic"),
            clinical_tables=tuple(raw.get("clinical_tables") or ()),
            glossary={str(k): str(v) for k, v in (raw.get("glossary") or {}).items()},
        )
    except (KeyError, TypeError, AttributeError) as exc:
        raise ValueError(f"invalid pack: {exc}") from None


def pack_fields(pack: Pack) -> dict[str, Any]:
    """`project.json` fields a pack sets; the caller merges the label map."""
    return {
        "label_map": [
            {"value": s.value, "name": s.name, "color": s.color, "opacity": s.opacity,
             "visible": s.visible}
            for s in pack.label_map
        ],
        "phase_vocabulary": list(pack.phase_vocabulary),
        "phase_mapping": dict(pack.phase_mapping),
        "phase_priority": list(pack.phase_priority),
    }  # fmt: skip


def target_profile(applied: Sequence[str], packs: Mapping[str, Pack]) -> str:
    """The first applied pack with an organ profile, else `generic`."""
    for pid in applied:
        p = packs.get(pid)
        if p is not None and p.target_profile != "generic":
            return p.target_profile
    return "generic"


def normalize_phase_value(raw: str | None, vocabulary: list[str], mapping: dict[str, str]) -> str:
    """Raw phase → canonical code with the project's vocabulary + mapping.

    Case-insensitive. An empty vocabulary is open (`none` preset): the stripped raw value is
    kept. With a vocabulary, anything neither in it nor in the mapping becomes `UNK`.
    """
    text = (raw or "").strip()
    key = text.upper()
    if key in MISSING_PHASE_VALUES:
        return UNKNOWN_PHASE
    if key in mapping:
        return mapping[key]
    upper_vocab = {v.upper(): v for v in vocabulary}
    if key in upper_vocab:
        return upper_vocab[key]
    return text if not vocabulary else UNKNOWN_PHASE


def auto_label_name(value: int) -> str:
    return f"label_{value}"


# Categorical palette for auto-named labels; cycles past its length.
AUTO_LABEL_COLORS = (
    "#00FFFF", "#FFFF00", "#FF00FF", "#00FF00", "#FF8000", "#0080FF", "#FF0000", "#8000FF",
)  # fmt: skip
