# AGENTS.md — Guía Local (agnóstico)

## Contexto

- **No hacer `git commit` ni `git push` automáticamente.** Deja los cambios en el working tree; solo commitear/publicar cuando el usuario lo pida explícitamente. (Un push/merge a `main` además dispara deploy en producción.)
- Proyecto **nuevo y separado** de `/Users/joseluis/proyectos/guia-local` (versión Azure Foundry + Entra). **No tocar ese repo** salvo que se pida explícitamente; tampoco reintroducir Azure/Foundry/MSAL/Entra aquí.
- Stack: React 19 + Vite + Tailwind (`frontend/`), FastAPI + SQLAlchemy + Alembic (`backend/`), PostgreSQL + pgvector, SearXNG (Docker), DeepSeek vía API compatible OpenAI, LangGraph multiagente.
- En la rama `feat/multiagente` vive el multiagente; `main` es lo desplegado. **Push/merge a `main` dispara deploy automático** (CI → GHCR → SSH al Droplet). Un push a feature branch no despliega.
- Producción actual: `https://107.170.20.231.sslip.io` (Droplet DigitalOcean, Caddy HTTPS). Detalle en `docs/SERVIDOR.md` y sección final de `README.md`.

## Comandos

```bash
# Local (desde raíz)
make setup          # .venv + requirements + pnpm install
make db-up          # Postgres/pgvector :5433 + SearXNG :8081 (Docker)
make migrate        # alembic upgrade head (4/5 migraciones)
make backend        # FastAPI :8010 (el `make help` dice 8000: está desactualizado)
make frontend       # Vite :5173 (o 5174 si 5173 está ocupado)
make build          # tsc -b + vite build
make reset          # BORRA la BD local y la recrea (destructivo)

# Tests / lint (orden útil)
cd backend && ../.venv/bin/pytest -q                 # unit + flujos con LLM falso, sin red/BD
cd backend && ../.venv/bin/pytest tests/test_multiagent_flow.py::test_ruta_pipeline_investigator_then_writer -q
cd frontend && pnpm lint && pnpm build

# Evals (preguntas reales; requieren backend levantado y API key DeepSeek real)
make evals           # checks deterministas + juez LLM; informe en backend/evals/results/ (ignorado)
make evals-fast      # solo checks deterministas
cd backend && ../.venv/bin/python evals/run_evals.py --case clima_fin_de_semana
```

- El backend local y `guia-local` original pueden chocar de puertos: este proyecto usa **8010** (API), **5433** (DB), **8081** (SearXNG); el original usa 8000/5432/5173. No matar procesos del repo original.
- Tests unitarios no necesitan Postgres ni DeepSeek: `test_multiagent_flow.py` usa `ScriptedModel` y monkeypatchea `SessionLocal` y helpers de tools. `pytest.ini` fija `pythonpath=.`, por eso se ejecuta desde `backend/`.

## Backend: mapa y trampas

- `backend/app/main.py`: FastAPI; auth (`/api/auth/*`, `/api/me`), conversaciones/mensajes, `/api/chat/stream` SSE, `/api/itineraries`, `/api/agent`, health. Sirve la SPA si existe `STATIC_DIR` (en Docker `/app/static`); `config.py` debe conservar `static_dir`.
- `backend/app/agent.py`: grafo LangGraph de un nivel:
  `START → supervisor → {guia_agent, actualidad_agent, mixto_agent, rutas_investigador} ⇄ tools → ... → rutas_redactor → END`.
  - `heuristic_intent()` decide primero por reglas (clima/eventos → `actualidad`, ruta → `ruta`, lugar → `guia`, ambos → `mixto`, seguimientos con contexto); el LLM supervisor solo decide ambiguos y devuelve JSON `{"intent": ...}`.
  - `_SPECIALIST_PROMPTS`, `TOOL_BUDGETS`, `AGENT_PROMPTS`, `NODE_TO_AGENT`/`AGENT_LABELS` (en `main.py`) están acoplados: al añadir/cambiar un especialista actualiza prompts (`knowledge/agents/*.md`), presupuesto, ficha `/api/agent`, etiquetas del chat, tests y `MultiAgentDiagram.tsx`/`Agent.tsx`.
  - Presupuestos: guia 1, actualidad 1, mixto 2, investigador 2, redactor 0. Se conserva 1 tool por nombre por respuesta; si el especialista no llama su tool obligatoria se reintenta con `tool_choice="required"`; al agotar presupuesto la respuesta final usa `no_tools_runnable` (`tool_choice="none"`).
  - **DeepSeek thinking mode debe ir desactivado** (`extra_body={"thinking":{"type":"disabled"}}`): con tools activo exige devolver `reasoning_content` (langchain-openai lo descarta → 400) y el modelo forzado puede filtrar markup DSML como texto. No volver a `model.invoke` sin tools en el tramo forzado.
  - Tokens visibles solo de `guia_agent`, `actualidad_agent`, `mixto_agent`, `rutas_redactor`; supervisor e investigador se ocultan. El pipeline de rutas: investigador (tools, notas) → redactor (sin tools, texto + bloque ` ```itinerario `).
  - `prompts` se leen con `_load_prompt()` desde `settings.agents_dir` (`knowledge/agents/`), sustituyendo la fecha fija “Hoy es …” por la fecha actual.
- `backend/app/tools.py`: `file_search` (RAG local; devuelve `(content, {"citations":[...]})` con `response_format="content_and_artifact"`) y `web_search` (SearXNG `:8081`, respaldo DuckDuckGo HTML). `ToolNode` usa `AGENT_TOOLS`.
- `backend/app/rag.py`: indexa **solo** `knowledge/guia-local-lima.pdf` (7 págs → 15 chunks), embeddings `fastembed` ONNX en CPU (384 dims, caché en `backend/data/fastembed`), `pgvector`; idempotente por `sha256`. No hay subida de PDFs en el chat.
- `backend/app/itinerary.py`: `ItineraryFilter` separa el bloque ` ```itinerario ` del stream (nunca se muestra JSON crudo) y `normalize_itinerary` valida categorías/costes/coordenadas. `main.py` lo guarda en `itineraries` y emite `itinerary_start`/`itinerary`.
- SSE (`/api/chat/stream`): eventos `agent` (`{agent: guia|actualidad|mixto|ruta, label}`), `tool_start/tool_done` (con id + label), `citations`, `itinerary_start`, `itinerary`, `token`, `error`, `done`. `messages.agent` (migración `0005_message_agent`) persiste el agente visible y se sirve en `GET /api/conversations/{id}`.
- Migraciones: `0001_users`, `0002_conversations_messages`, `0003_pgvector_documents`, `0004_itineraries`, `0005_message_agent`. Cambios de esquema: crear migración + `alembic upgrade head`; no tocar la BD a mano.
- Guardrails (Fase 4): `RATE_LIMIT_BACKEND=postgres` → `PostgresSlidingWindowLimiter` (tabla `rate_limit_hits`, advisory lock por clave); `GUARDRAIL_METRICS_BACKEND=postgres` → `PostgresGuardrailMetrics` (tabla `guardrail_counters`); migración `0006_guardrails_persistence`. Default `memory` en local/tests.
- Guardrails (Fase 3): nodo `rutas_validador` tras `rutas_redactor` valida el JSON del itinerario y reintenta 1 vez; los tokens del redactor se retienen hasta validar (intento inválido no se muestra); `ItineraryFilter` descarta bloques ` ```itinerario ` inválidos. Tests en `test_multiagent_flow.py::test_ruta_invalid_itinerary_is_retried...` y `test_web_search_injection_is_wrapped_as_untrusted`.
- Guardrails (Fase 2): `_OFFTOPIC_REGEX` con word boundaries (evitar falsos positivos en `función/código`), `contains_sensitive_input` (422 si el usuario pega claves/tokens antes de guardar), `GuardrailMetrics` + `GET /api/guardrails/stats` (contadores en memoria). El runner de evals crea 3 usuarios para no chocar con los rate limits.
- Guardrails (Fase 1): `guardrails.py` (`wrap_tool_result`, `StreamSanitizer`, `validate_chat_input`), `ratelimit.py` (límites en memoria), `NODE_MAX_TOKENS`/presupuesto de historial en `agent.py`, `tool_result` + `UNTRUSTED_DATA_RULE` en prompts/tools, rate limit en auth/chat y sanitizador antes del filtro de itinerario en `main.py`. Al tocar tools/prompts/streaming, correr `backend/tests/test_guardrails.py` y `make evals-fast`. El rate limit es por proceso (Redis si hay réplicas).
- Auth propia: scrypt + JWT HS256 (`backend/app/auth.py`), token Bearer; todas las consultas filtran por `user_id` y devuelven 404 para recursos ajenos.

## Frontend: mapa y trampas

- `frontend/src/services/api.ts` es la capa de datos: SSE del chat, `/api/agent`, conversaciones, itinerarios, auth. `agent` event se muestra como chip en `Chat.tsx` (las etiquetas `AGENT_LABELS` están duplicadas en backend `main.py` y en `Chat.tsx`; mantenerlas en sincronía).
- Páginas: `/` y `/chat` (login/registro propio + chat + historial), `/agente` (ficha + `MultiAgentDiagram` + combo de prompts por subagente), `/sistema` (diagramas + Fase 0–8), `/rutas/:id` (mapa Leaflet).
- `frontend/.env.local` local tiene `VITE_DEMO_FALLBACK=true` (respuestas mock si no hay backend). `.dockerignore` excluye `frontend/.env.local`, así que producción usa siempre backend real. No añadir variables `VITE_ENTRA_*` ni MSAL.
- No hay tests E2E de frontend; verificación mínima: `pnpm lint && pnpm build` y `pnpm dev` + backend para probar flujos reales.

## Evals y tests

- `backend/tests/`: `test_auth.py`, `test_itinerary.py`, `test_multiagent.py`, `test_multiagent_flow.py` (42 tests, ~2 s). Si tocas routing, presupuestos, prompts o tools, actualiza/añade tests aquí; si tocas SSE/agent events/DB de mensajes, prueba con backend real y `make evals`.
- `backend/evals/cases.json`: 6 evals (clima, desayuno guía, ruta, mixto, seguimiento clima, fuera de alcance). `run_evals.py` registra un usuario temporal, crea conversación por caso, consume SSE, aplica checks deterministas y juez DeepSeek; devuelve exit 1 si algo falla. No ejecutar evals contra producción sin querer crear usuarios/conversaciones.
- Resultado de referencia: 6/6 evals y 21 tests en verde (si una eval falla, revisar clasificación/reglas y presupuesto de tools antes de tocar el juez).

## Configuración, Docker y deploy

- `backend/.env` local (gitignored; contiene la API key real de DeepSeek) y `.env.production` **solo en el servidor** (`/root/guia-local-agnostico/.env.production`, chmod 600). Nunca commitear secretos; `AUTH_SECRET`, `POSTGRES_PASSWORD` aleatorios; `LLM_API_KEY` no debe aparecer en docs/logs.
- `docker-compose.yml` (dev): `db` pgvector :5433 y `searxng` :8081. `docker-compose.prod.yml`: `caddy` (80/443, HTTPS auto + SSE sin buffering), `app` (imagen `${APP_IMAGE:-guia-local-agnostico:local}`), `db`, `searxng`; todos los servicios internos sin puertos públicos.
- `scripts/deploy.sh`: si `.env.production` define `APP_IMAGE` hace `pull app` (GHCR), si no `build app`; levanta `db/searxng`, espera healthcheck, `alembic upgrade head`, y `up -d app caddy`. `scripts/backup.sh` + cron 03:00 (retención 14 días).
- Imagen Docker: multi-stage; copia `knowledge/` y `backend/`; `PORT=8000` **debe** estar en `.env.production` (el `backend/.env` local usa 8010 y si se filtra al contenedor rompe el proxy de Caddy).
- CI/CD: `.github/workflows/ci.yml` (frontend lint/build, pytest, compose config + docker build) y `deploy.yml` (CI → push `ghcr.io/jlmejia21/guia-local-agnostico:latest` y `:<sha>` → SSH al VPS → `git pull --ff-only` → `scripts/deploy.sh`). Secrets requeridos: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_APP_DIR`, `VPS_PORT`. Si faltan, el job de deploy se omite con aviso (`VPS_HOST` vacío) en vez de fallar.
- Validar compose prod: `cp .env.production.example .env.production && docker compose --env-file .env.production -f docker-compose.prod.yml config` y borrar el `.env.production` temporal al terminar.
- `docs/SERVIDOR.md` describe el Droplet y la operación (logs, backups, restauración, seguridad); actualizar si cambia la infraestructura.
