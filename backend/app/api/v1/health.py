from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app import __version__
from app.config import Settings

router = APIRouter(tags=["health"])


class UiConfig(BaseModel):
    viewer_max_loaded: int
    public_base_url: str


class Health(BaseModel):
    status: str
    version: str
    ui_config: UiConfig


@router.get("/health", response_model=Health)
def health(request: Request) -> Health:
    settings: Settings = request.app.state.settings
    return Health(
        status="ok",
        version=__version__,
        ui_config=UiConfig(
            viewer_max_loaded=settings.viewer_max_loaded,
            public_base_url=settings.base_url,
        ),
    )
