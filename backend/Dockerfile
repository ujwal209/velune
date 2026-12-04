# syntax=docker/dockerfile:1
FROM ghcr.io/astral-sh/uv:0.12.5 AS uv
FROM python:3.14-slim AS source

# Accept either the repository root or backend/ as the build context.
RUN --mount=type=bind,target=/context \
    set -eu; \
    source_dir=/context; \
    if [ -f /context/backend/pyproject.toml ]; then source_dir=/context/backend; fi; \
    mkdir -p /source; \
    cp "$source_dir"/pyproject.toml "$source_dir"/uv.lock "$source_dir"/*.py "$source_dir"/*.tsv /source/

FROM python:3.14-slim
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app/backend
ENV PYTHONUNBUFFERED=1 UV_PYTHON_DOWNLOADS=never
COPY --from=source /source/pyproject.toml /source/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY --from=source /source/*.py /source/*.tsv ./

EXPOSE 10000
CMD ["sh", "-c", "exec .venv/bin/uvicorn main:app --host 0.0.0.0 --port ${PORT:-10000}"]
