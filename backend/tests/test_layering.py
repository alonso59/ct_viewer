"""BE-ARCH layering (AUD-A6-10): `api/v1` → services → `core`. No service package imports the API
layer, and no new mutual dependency between packages appears (runtime imports, function-local
ones included; `if TYPE_CHECKING:` blocks are left out: they are erased at run time)."""

from __future__ import annotations

import ast
from collections import defaultdict
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
# Top-level modules and the API layer may import anything
TOP = {"api", "main", "context", "config", "__init__"}

# The one import cycle left between packages (AP-03): reading a source needs the index models and
# indexing needs the source adapters. Any other cycle fails `test_no_package_cycle`.
KNOWN_CYCLES = [{"ingest", "sources"}]


class _Imports(ast.NodeVisitor):
    def __init__(self) -> None:
        self.found: list[tuple[str, int]] = []

    def visit_If(self, node: ast.If) -> None:
        t = node.test
        name = t.id if isinstance(t, ast.Name) else t.attr if isinstance(t, ast.Attribute) else ""
        if name == "TYPE_CHECKING":
            for n in node.orelse:
                self.visit(n)
            return
        self.generic_visit(node)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        if node.level == 0 and node.module and node.module.startswith("app."):
            self.found.append((node.module, node.lineno))

    def visit_Import(self, node: ast.Import) -> None:
        self.found += [(a.name, node.lineno) for a in node.names if a.name.startswith("app.")]


def package_graph() -> dict[str, dict[str, list[str]]]:
    g: dict[str, dict[str, list[str]]] = defaultdict(lambda: defaultdict(list))
    for f in sorted(APP.rglob("*.py")):
        rel = f.relative_to(APP)
        pkg = rel.parts[0] if len(rel.parts) > 1 else rel.stem
        v = _Imports()
        v.visit(ast.parse(f.read_text(encoding="utf-8")))
        for module, line in v.found:
            target = module.split(".")[1]
            if target != pkg:
                g[pkg][target].append(f"{rel}:{line}")
    return g


def test_services_never_import_the_api_layer() -> None:
    g = package_graph()
    bad = {p: deps["api"] for p, deps in g.items() if p not in TOP and "api" in deps}
    assert bad == {}


def _cycles(g: dict[str, dict[str, list[str]]]) -> list[set[str]]:
    """Strongly connected components of more than one package (Tarjan), the top level left out."""
    index: dict[str, int] = {}
    low: dict[str, int] = {}
    stack: list[str] = []
    out: list[set[str]] = []

    def visit(v: str) -> None:
        index[v] = low[v] = len(index)
        stack.append(v)
        for w in g.get(v, {}):
            if w in TOP:
                continue
            if w not in index:
                visit(w)
                low[v] = min(low[v], low[w])
            elif w in stack:
                low[v] = min(low[v], index[w])
        if low[v] == index[v]:
            comp = set()
            while not comp or w != v:
                w = stack.pop()
                comp.add(w)
            if len(comp) > 1:
                out.append(comp)

    for v in sorted(set(g) - TOP):
        if v not in index:
            visit(v)
    return out


def test_no_package_cycle() -> None:
    g = package_graph()
    found = _cycles(g)
    detail = {
        tuple(sorted(c)): {a: {b: g[a][b][:2] for b in g[a] if b in c} for a in sorted(c)}
        for c in found
        if c not in KNOWN_CYCLES
    }
    assert detail == {}, "an import cycle between packages; move the shared part down"


def test_only_the_api_layer_reads_the_service_container() -> None:
    g = package_graph()
    bad = {p: deps["context"] for p, deps in g.items() if p not in TOP and "context" in deps}
    assert bad == {}, "pass the services a module needs instead of the AppContext"
