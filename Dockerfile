# syntax=docker/dockerfile:1

# ---------- 1) Build del frontend (React + Vite) ----------
FROM node:22-alpine AS web
WORKDIR /web
RUN corepack enable
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ .
RUN pnpm build

# ---------- 2) Backend FastAPI + frontend estático ----------
FROM python:3.13-slim AS app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1
WORKDIR /app

# libgomp es necesaria para onnxruntime (fastembed)
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY backend/alembic.ini ./alembic.ini
COPY backend/migrations ./migrations
COPY knowledge ./knowledge
COPY --from=web /web/dist ./static

ENV STATIC_DIR=/app/static \
    INSTRUCTIONS_PATH=/app/knowledge/instructions.md \
    GUIDE_PDF_PATH=/app/knowledge/guia-local-lima.pdf \
    AGENTS_DIR=/app/knowledge/agents \
    EMBEDDINGS_CACHE_DIR=/app/data/fastembed \
    PORT=8000
EXPOSE 8000

# Uvicorn sirve /api y la SPA en el mismo origen
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
