from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

PLUGIN_ID_RE = r"^[a-z][a-z0-9_-]{0,63}$"
Capability = Literal["derived_root", "runner", "segmentation", "event_store", "analysis_table"]
PluginStatus = Literal[
    "ready", "needs_runner", "needs_derived_root", "needs_segmentation", "pending"
]


class SettingSpec(BaseModel):
    """One plugin setting: a JSON-Schema subset; anything else refuses the manifest."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["string", "number", "integer", "boolean"]
    title: str = ""
    description: str = ""
    default: str | int | float | bool | None = None
    enum: list[str | int | float] | None = None
    minimum: float | None = None
    maximum: float | None = None


class Configuration(BaseModel):
    """`contributes.configuration`: the plugin's project settings."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["object"] = "object"
    properties: dict[str, SettingSpec] = Field(default_factory=dict)

    def check(self, values: dict[str, Any]) -> list[str]:
        """What is wrong with `values`; empty when they fit."""
        out = []
        kinds: dict[str, tuple[type, ...]] = {
            "string": (str,), "number": (int, float), "integer": (int,), "boolean": (bool,),
        }  # fmt: skip
        for key, value in values.items():
            spec = self.properties.get(key)
            if spec is None:
                out.append(f"{key}: not a setting of this plugin")
            elif value is None:
                continue
            elif isinstance(value, bool) != (spec.type == "boolean") or not isinstance(
                value, kinds[spec.type]
            ):
                out.append(f"{key}: expected {spec.type}")
            elif spec.enum is not None and value not in spec.enum:
                out.append(f"{key}: one of {spec.enum}")
            elif isinstance(value, int | float) and (
                (spec.minimum is not None and value < spec.minimum)
                or (spec.maximum is not None and value > spec.maximum)
            ):
                out.append(f"{key}: between {spec.minimum} and {spec.maximum}")
        return out


class Contributes(BaseModel):
    """Contribution points. Values are ids."""

    model_config = ConfigDict(extra="forbid")

    configuration: Configuration | None = None

    tasks: list[str] = Field(default_factory=list)
    views: list[str] = Field(default_factory=list)
    editors: list[str] = Field(default_factory=list)
    overlays: list[str] = Field(default_factory=list)
    panels: list[str] = Field(default_factory=list)
    commands: list[str] = Field(default_factory=list)
    columns: list[str] = Field(default_factory=list)
    packs: list[str] = Field(default_factory=list)


class PluginRequires(BaseModel):
    model_config = ConfigDict(extra="forbid")

    core: str = ">=3.0"
    plugins: list[str] = Field(default_factory=list)
    capabilities: list[Capability] = Field(default_factory=list)


class PluginManifest(BaseModel):
    """`plugins/<id>/plugin.json`. Unknown keys are refused."""

    model_config = ConfigDict(extra="forbid")

    plugin: Literal[1] = 1
    id: str = Field(pattern=PLUGIN_ID_RE)
    version: str = Field(min_length=1)
    title: str = Field(min_length=1)
    description: str = ""
    icon: str = "extensions"  # a codicon name
    scope: Literal["workspace", "project"] = "project"
    contributes: Contributes = Field(default_factory=lambda: Contributes())
    requires: PluginRequires = Field(default_factory=lambda: PluginRequires())
    # Listed with its requirements but cannot be opened.
    pending: bool = False
    # CI plugins (segment.threshold): loaded for their tasks, never shown in the Library.
    hidden: bool = False


class PluginInfo(BaseModel):
    """The manifest plus the computed status."""

    manifest: PluginManifest
    status: PluginStatus
    # Why the plugin is not ready and how to satisfy it; null when ready.
    reason: str | None = None
    actions: list[str] = Field(default_factory=list)
    # A project may switch it off (an extension; never core review or a study pack)
    switchable: bool = False


class InvalidPlugin(BaseModel):
    path: str
    error: str


class PluginList(BaseModel):
    plugins: list[PluginInfo]
    invalid: list[InvalidPlugin]
