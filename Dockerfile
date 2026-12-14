# syntax=docker/dockerfile:1
# Radiology Workbench image: CI checks it and local Docker runs it; production is the native release.
#   make image   # = docker build -t radiology-workbench:<backend/pyproject.toml version> .
# Stages: web (node:22-slim) -> build (python:3.12-slim + gcc) -> runtime (python:3.12-slim).
# Plain Dockerfile syntax only (no BuildKit cache mounts): the legacy builder must work too.
# Layers are ordered by change rate: lockfiles/pyproject first, sources last.

FROM node:22-slim AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# Type checking is a `make check` gate; the image only needs the bundle (e2e/ is not in the context).
RUN npx vite build

FROM python:3.12-slim AS build
# gcc + git only here: the [radiomics] extra builds PyRadiomics from a pinned commit.
RUN apt-get update \
 && apt-get install -y --no-install-recommends gcc libc6-dev git binutils \
 && rm -rf /var/lib/apt/lists/*
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
# Dependencies only (the app source is copied into the runtime stage), so code edits keep this layer.
# Then trim what the runtime never uses: bundled test suites, headers, bytecode, pip itself,
# and debug symbols of the largest extension (SimpleITK; auditwheel-patched *.libs are left alone).
COPY backend/pyproject.toml /src/backend/pyproject.toml
RUN mkdir /src/backend/app && touch /src/backend/app/__init__.py \
 && pip install "/src/backend[radiomics]" \
 && pip uninstall -y radiology-workbench \
 && sp=/opt/venv/lib/python3.12/site-packages \
 && find "$sp" -depth -type d \( -name __pycache__ -o -name tests \) -exec rm -rf {} + \
 && rm -rf "$sp/pyarrow/include" "$sp"/pip "$sp"/pip-*.dist-info /opt/venv/bin/pip* \
 && strip --strip-unneeded "$sp"/SimpleITK/_SimpleITK*.so

FROM python:3.12-slim AS runtime
# No fixed UID; any user may write /workspace when it is not mounted, HOME is /tmp.
RUN mkdir -m 1777 /workspace
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONPATH=/app/backend:/app:/app/plugins/dicom/src \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ARROW_DEFAULT_MEMORY_POOL=system \
    HOME=/tmp \
    CONTAINER_MODE=1 \
    HOST=0.0.0.0 \
    PORT=8000 \
    WORKSPACE_ROOT=/workspace \
    STATIC_ROOT=/app/static
COPY --from=build /opt/venv /opt/venv
# The pinned PyRadiomics must pass the IBSI digital-phantom smoke in this Linux image.
# Only the smoke's own module is copied first, so app edits do not rerun it.
COPY backend/tools/__init__.py backend/tools/ibsi_phantom_smoke.py /app/backend/tools/
RUN python -m tools.ibsi_phantom_smoke
COPY backend/tools /app/backend/tools
COPY backend/app /app/backend/app
# Builtin task plugins (BUILTIN_PLUGINS_ROOT = /app/plugins): converter, analyzers.
COPY plugins /app/plugins
COPY scripts/container_app.py /app/scripts/container_app.py
COPY scripts/ctflow.py /app/scripts/ctflow.py
COPY --from=web /src/frontend/dist /app/static
WORKDIR /app/backend
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/api/v1/health' % os.environ.get('PORT', '8000'), timeout=4)"]
CMD ["python", "/app/scripts/container_app.py"]
