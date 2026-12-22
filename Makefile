SHELL := /bin/bash
.PHONY: help setup db-up down migrate backend frontend build reset

help:
	@echo "Guía Local (agnóstico) — Paso 1: login y crear cuenta"
	@echo ""
	@echo "  make setup      Crea .venv e instala backend + frontend"
	@echo "  make db-up      Levanta PostgreSQL/pgvector (5433) y SearXNG (8081)"
	@echo "  make migrate    Aplica la migración (tabla users)"
	@echo "  make backend    Uvicorn en http://127.0.0.1:8000"
	@echo "  make frontend   Vite en http://localhost:5173"
	@echo "  make build      Build de producción del frontend"
	@echo "  make down       Para el contenedor de PostgreSQL (conserva datos)"
	@echo "  make reset      BORRA la BD local, la recrea y migra"
	@echo ""
	@echo "  Producción (docker-compose.prod.yml + .env.production):"
	@echo "    make prod-deploy  build + migraciones + app + caddy (HTTPS)"
	@echo "    make prod-logs    logs de app y caddy"
	@echo "    make prod-down    detiene el stack de producción"

setup:
	test -d .venv || uv venv --python 3.13 .venv
	uv pip install --python .venv/bin/python -r backend/requirements.txt
	cd frontend && pnpm install

db-up:
	docker compose up -d db searxng

down:
	docker compose stop

migrate:
	cd backend && ../.venv/bin/alembic upgrade head

backend:
	cd backend && ../.venv/bin/uvicorn app.main:app --reload --port 8010

frontend:
	cd frontend && pnpm dev

build:
	cd frontend && pnpm build

reset:
	docker compose down -v
	docker compose up -d db searxng
	@echo "Esperando a PostgreSQL…"; \
	until docker exec guia-local-agnostico-db pg_isready -U guia -d guia_local >/dev/null 2>&1; do sleep 1; done
	cd backend && ../.venv/bin/alembic upgrade head
	@echo "BD local recreada y migrada."

PROD_COMPOSE := docker compose --env-file .env.production -f docker-compose.prod.yml

prod-deploy:
	@./scripts/deploy.sh

prod-logs:
	@$(PROD_COMPOSE) logs -f app caddy

prod-down:
	@$(PROD_COMPOSE) down

prod-backup:
	@./scripts/backup.sh

evals:
	cd backend && ../.venv/bin/python evals/run_evals.py

evals-fast:
	cd backend && ../.venv/bin/python evals/run_evals.py --no-judge
