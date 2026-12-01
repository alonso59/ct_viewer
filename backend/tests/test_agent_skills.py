"""Claude Code reads `.claude/skills`, Codex `.agents/skills`: both see one set of skills."""

from __future__ import annotations

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def skills(root: Path) -> dict[str, bytes]:
    return {p.parent.name: p.read_bytes() for p in sorted(root.glob("*/SKILL.md"))}


def test_both_agents_read_the_same_skills() -> None:
    claude = skills(REPO / ".claude" / "skills")
    assert claude, "no skills found"
    assert skills(REPO / ".agents" / "skills") == claude
