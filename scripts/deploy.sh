#!/usr/bin/env bash
# Despliegue/actualización en un VPS o VM (Docker Compose + Caddy).
# - Si .env.production define APP_IMAGE (CI/CD): descarga la imagen del registry.
# - Si no: construye la imagen en el propio servidor.
# Uso: ./scripts/deploy.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

COMPOSE=(docker compose --env-file .env.production -f docker-compose.prod.yml)

if [ ! -f .env.production ]; then
  echo "ERROR: falta .env.production (copia .env.production.example y rellénalo)." >&2
  exit 1
fi

APP_IMAGE="$(grep -E '^APP_IMAGE=' .env.production | tail -1 | cut -d= -f2- | tr -d '"' | tr -d '\r' || true)"

if [ -n "$APP_IMAGE" ]; then
  echo "==> Descargando imagen $APP_IMAGE desde el registry…"
  "${COMPOSE[@]}" pull app
else
  echo "==> Construyendo imagen de la app (frontend + backend)…"
  "${COMPOSE[@]}" build app
fi

echo "==> Levantando PostgreSQL/pgvector y SearXNG…"
"${COMPOSE[@]}" up -d db searxng

echo "==> Esperando a que PostgreSQL esté healthy…"
for _ in $(seq 1 60); do
  status="$(docker inspect -f '{{.State.Health.Status}}' guia-local-agnostico-db 2>/dev/null || echo starting)"
  [ "$status" = "healthy" ] && break
  sleep 1
done
[ "${status:-}" = "healthy" ] || { echo "ERROR: PostgreSQL no quedó healthy." >&2; exit 1; }

echo "==> Aplicando migraciones Alembic…"
"${COMPOSE[@]}" run --rm app alembic upgrade head

echo "==> Levantando app y Caddy (HTTPS automático)…"
"${COMPOSE[@]}" up -d app caddy

echo "==> Estado:"
"${COMPOSE[@]}" ps
echo "Listo. Revisa logs con: docker compose --env-file .env.production -f docker-compose.prod.yml logs -f app caddy"
