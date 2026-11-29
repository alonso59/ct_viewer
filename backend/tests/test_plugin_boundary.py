"""Plugin boundary (AP-03, PLG-11): plugins never import the core, and the core imports plugin code
only from the declared core libraries plus a list of known sites that may only shrink."""

from __future__ import annotations

import ast
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
APP = REPO / "backend" / "app"
PLUGINS = REPO / "plugins"

# Libraries the core may import directly; everything else under plugins/ is an extension.
CORE_LIBRARIES = ("rw_dicom", "plugins.protocol", "plugins.runner")

# Core imports of extension code that existed when this check was added. Removing one fails the
# test until it is removed here too; a new one fails it outright.
KNOWN_EXTENSION_IMPORTS = {
    "tasks/dicom_worker.py": {"plugins.dicom.task"},
    "voi/profiles.py": {"plugins.voi"},
    "voi/service.py": {"plugins.voi"},
}


def _imports(path: Path) -> set[str]:
    """Absolute imported module names, function-local ones included."""
    out: set[str] = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            out.add(node.module)
        elif isinstance(node, ast.Import):
            out.update(a.name for a in node.names)
    return out


def _sources(root: Path) -> list[Path]:
    skip = {"__pycache__", "node_modules", ".venv", "build"}
    return [p for p in sorted(root.rglob("*.py")) if not skip & set(p.parts)]


def _under(module: str, prefix: str) -> bool:
    return module == prefix or module.startswith(prefix + ".")


def test_plugins_never_import_the_core() -> None:
    bad = {
        str(p.relative_to(REPO)): sorted(m for m in _imports(p) if _under(m, "app"))
        for p in _sources(PLUGINS)
    }
    assert {k: v for k, v in bad.items() if v} == {}


def test_the_dicom_library_imports_neither_the_core_nor_other_plugins() -> None:
    lib = PLUGINS / "dicom" / "src" / "rw_dicom"
    bad = {
        str(p.relative_to(REPO)): sorted(
            m for m in _imports(p) if _under(m, "app") or _under(m, "plugins")
        )
        for p in _sources(lib)
    }
    assert {k: v for k, v in bad.items() if v} == {}


def test_core_imports_of_extension_code_only_shrink() -> None:
    found: dict[str, set[str]] = {}
    for p in _sources(APP):
        ext = {
            m
            for m in _imports(p)
            if _under(m, "plugins") and not any(_under(m, lib) for lib in CORE_LIBRARIES)
        }
        if ext:
            found[str(p.relative_to(APP))] = ext
    assert found == KNOWN_EXTENSION_IMPORTS


def test_backend_and_task_side_agree_on_the_run_protocol() -> None:
    """Two definitions until `plugins/` is on the production import path; this pins them equal,
    and pins the file names the runner writes to the ones the backend reads."""
    from plugins import protocol as task_side

    from app.tasks import protocol as backend_side

    shared = ("PROTOCOL", "JOB", "PROGRESS", "RESULT", "CANCEL")
    assert {n: getattr(backend_side, n) for n in shared} == {
        n: getattr(task_side, n) for n in shared
    }
    runner = (REPO / "scripts" / "rw-runner.py").read_text(encoding="utf-8")
    for name in (backend_side.EXIT, backend_side.LOG):
        assert f'"{name}"' in runner, name


def test_every_loaded_task_has_a_loaded_owner_and_every_declared_task_loads() -> None:
    """PLG-15, backend half: tasks and their owning plugins agree both ways."""
    from app.plugins.registry import build_plugins
    from app.tasks.registry import build_registry

    plugins = build_plugins(PLUGINS)
    owners = plugins.task_owner()
    tasks = build_registry(PLUGINS, PLUGINS, owners).tasks  # external tasks come from PLUGINS_ROOT
    assert {t: owners.get(t) for t in tasks if owners.get(t) not in plugins.plugins} == {}
    assert sorted(t for t in owners if t not in tasks) == []
