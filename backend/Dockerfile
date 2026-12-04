FROM ghcr.io/astral-sh/uv:0.12.5 AS uv
FROM python:3.14-slim

COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app/backend
ENV PYTHONUNBUFFERED=1 UV_PYTHON_DOWNLOADS=never
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY backend/*.py backend/*.tsv ./
COPY frontend/public/images/ /app/frontend/public/images/

EXPOSE 10000
CMD ["sh", "-c", "exec .venv/bin/uvicorn main:app --host 0.0.0.0 --port ${PORT:-10000}"]
