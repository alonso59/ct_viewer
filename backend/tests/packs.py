"""The shipped study packs, loaded the way the app loads them, for tests that need a pack's phase
rules (the core has no default pack)."""

from __future__ import annotations

from pathlib import Path

from app.ingest.normalize import PhaseRules
from app.plugins.registry import build_plugins
from app.projects.presets import MISSING_PHASE_VALUES, UNKNOWN_PHASE

PACKS = build_plugins(Path(__file__).resolve().parents[2] / "plugins").packs
_CCRCC = PACKS["ccrcc"]
CCRCC_RULES = PhaseRules(_CCRCC.phase_vocabulary, _CCRCC.phase_mapping)
# The ccRCC pack table with the "no phase" row.
PHASE_TABLE = {**_CCRCC.phase_mapping, **dict.fromkeys(MISSING_PHASE_VALUES, UNKNOWN_PHASE)}
