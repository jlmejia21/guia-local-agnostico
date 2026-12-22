# Guía Local — proyecto agnóstico

Proyecto nuevo y separado de `guia-local` (la versión con Azure Foundry/Entra).
Lo construimos **paso a paso**.

## Pasos completados

- **Paso 1 — Login y crear cuenta ✅**: `users`, contraseñas con scrypt + sal, JWT HS256,
  pantalla de registro/login en el frontend.
- **Paso 2 — Conversaciones, historial y SSE ✅**: `conversations` y `messages`,
  endpoints de historial (crear, listar, abrir, renombrar, borrar), chat por SSE que guarda
  ambos mensajes y reconstruye la conversación al recargar.
- **Paso 3 — Agente LLM agnóstico con LangGraph ✅**: el agente es un `StateGraph` de
  LangGraph (`START → agent → END`) con `MessagesState`; el nodo `agent` usa `ChatOpenAI`
  contra cualquier API compatible con OpenAI (ahora **DeepSeek**, modelo `deepseek-flash`) y
  `graph.stream` emite los tokens que el backend reenvía por SSE y persiste.
- **Paso 4 — Tools en LangGraph ✅**: grafo `agent ⇄ tools`, `file_search` (RAG local de
  `knowledge/guia-local-lima.pdf` con fastembed en CPU + pgvector) y `web_search`
  (SearXNG self-hosted con respaldo DuckDuckGo HTML). El chat muestra chips de tools y
  la tarjeta de fuentes; tools y citas quedan guardadas en `messages`.
- **Paso 5 — Rutas estructuradas ✅**: cuando pides una ruta, el agente emite un bloque
  ` ```itinerario ` con JSON; el backend lo captura del stream, lo valida/normaliza, lo guarda
  en `itineraries` (migración `0004_itineraries`) y emite `itinerary_start` + `itinerary`.
  El chat muestra la **tarjeta de ruta** y «Ver ruta» abre `/rutas/:id` con días, paradas y mapa.
  Endpoints: `GET /api/itineraries`, `GET /api/itineraries/{id}`.

> Puertos: el proyecto original `guia-local` usa 5173/8000.
> Este proyecto usa **5174** (Vite) y **8010** (FastAPI) para no chocar.

## Cómo levantarlo

Requisitos: Python 3.13 + `uv`, Node 22 + `pnpm`, Docker.

```bash
make setup                 # .venv + dependencias backend + pnpm install
cp backend/.env.example backend/.env
# cambia AUTH_SECRET: python3 -c "import secrets; print(secrets.token_urlsafe(48))"
make db-up                 # PostgreSQL + pgvector (5433) y SearXNG (8081)
make migrate               # aplica 0001_users, 0002_conversations_messages y 0003_pgvector_documents
make backend               # terminal 1 -> http://127.0.0.1:8010
make frontend              # terminal 2 -> http://localhost:5174
```

Abre **http://localhost:5174**, crea una cuenta o inicia sesión, y escribe en el chat.
La conversación aparece en el sidebar; al recargar la página el historial sigue ahí.

## Qué pasa por dentro

### Paso 1 — Autenticación

- `POST /api/auth/register`: valida email, guarda `scrypt$n$r$p$sal$hash` en
  `users.password_hash` (nunca la contraseña) y devuelve `{ token, user }`.
- `POST /api/auth/login`: recalcula scrypt con la sal guardada, compara en tiempo constante
  y devuelve `{ token, user }`. Credenciales incorrectas → `401` genérico.
- `GET /api/me`: exige `Authorization: Bearer <token>`; valida firma HS256, `exp`, `iat`, `sub`.
- El frontend guarda el JWT en `localStorage` y lo manda en cada petición.

### Paso 2 — Conversaciones, historial y SSE

```text
Cliente                         FastAPI                         PostgreSQL
  │ POST /api/chat/stream         │                                 │
  │ { message, conversationId }   │                                 │
  │ ─────────────────────────────►│ valida JWT y dueño de la conv   │
  │                               │ INSERT messages (user) ────────►│
  │ ◄── data: {"type":"token"} ───│ respuesta provisional token     │
  │ ◄── data: {"type":"token"} ───│ a token (streaming SSE)         │
  │ ◄── data: {"type":"done"} ────│ INSERT messages (assistant) ───►│
  │                               │ UPDATE conversations.updated_at │
```

- Cada usuario solo ve **sus** conversaciones: todas las consultas filtran por `user_id`;
  si la conversación es de otro usuario la API responde `404` (no revela que existe).
- Borrar una conversación es **soft delete** (`deleted_at`); los mensajes quedan en la BD
  pero la conversación deja de listarse y de poder abrirse.
- Al recargar `/chat?c=<id>`, el frontend pide `GET /api/conversations/{id}` y pinta el
  historial con sus tools, fuentes y estados (`complete`, `interrupted`, `error`).
- El evento SSE es siempre `data: {json}\n\n`; tipos que entiende el frontend:
  `token`, `tool_start`, `tool_done`, `citations`, `itinerary_start`, `itinerary`, `error`, `done`.
- Si el cliente corta la conexión (botón Detener), el backend guarda lo recibido con
  `status="interrupted"`.

### Paso 3 — Agente LLM agnóstico con LangGraph

```text
POST /api/chat/stream (mensaje, conversationId)
  │
  ├─ 1. auth.py valida el JWT y que la conversación sea del usuario
  ├─ 2. guarda el mensaje del usuario en messages
  ├─ 3. agent.py arma el estado inicial de LangGraph:
  │      [SystemMessage, últimos 20 mensajes convertidos a Human/AI messages]
  ├─ 4. grafo: START → agent (ChatOpenAI.invoke) → END
  ├─ 5. graph.stream(..., stream_mode="messages") emite (chunk, metadata) por token
  ├─ 6. cada trozo se reenvía como data: {"type":"token","value":"..."}
  ├─ 7. al terminar guarda el mensaje del asistente y emite {"type":"done"}
  └─ 8. si el modelo falla: guarda status=error y emite {"type":"error","message":"..."}
```

```python
workflow = StateGraph(MessagesState)
workflow.add_node("agent", call_model)   # llama a ChatOpenAI
workflow.add_edge(START, "agent")
workflow.add_edge("agent", END)
graph = workflow.compile()

for chunk, metadata in graph.stream({"messages": mensajes}, stream_mode="messages"):
    if metadata["langgraph_node"] == "agent":
        yield token_a_texto(chunk)
```

En el **Paso 4** el grafo se amplía con la tool node y aristas condicionales:

```text
START ──► agent ──(tools_condition)──► tools ──► agent ──► END
```

- El **proveedor del modelo no importa**: `ChatOpenAI` solo habla el protocolo OpenAI.
  Cambiando tres variables (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`) pasas de Ollama a
  OpenRouter, vLLM, Groq, DeepSeek… sin tocar código.
- **Persistencia**: seguimos guardando el historial en nuestras tablas `messages` (no usamos
  checkpointer de LangGraph todavía); el estado del grafo se arma con ese historial en cada turno.
- **Memoria**: no se guarda ningún id de conversación del proveedor; el historial se
  reconstruye desde nuestra tabla `messages` en cada turno.
- **Errores amigables**: falta de API key, cuota/rate limit, red caída o modelo caído se
  traducen a un mensaje claro en el chat vía evento SSE `error`.
- **Ficha del agente**: `GET /api/agent` devuelve modelo, proveedor, instrucciones y tools
  (vacías en este paso); la página `/agente` la consume.
- La calidad de las respuestas depende del modelo local: `llama3.2` es rápido; para mejor
  español/memoria puedes usar `LLM_MODEL=gemma4:12b` en Ollama o un modelo de OpenRouter.

Configuración actual de `backend/.env` (DeepSeek):

```env
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=sk-...
LLM_MODEL=deepseek-flash   # alternativa: deepseek-v4-pro
```

Otras opciones (Ollama local sin API key):

```env
LLM_BASE_URL=http://127.0.0.1:11434/v1
LLM_API_KEY=ollama
LLM_MODEL=llama3.2:latest
```

Para usar OpenRouter:

```env
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_API_KEY=sk-or-v1-...
LLM_MODEL=deepseek/deepseek-v4.1-flash-1214
```

### Paso 4 — Tools en LangGraph

```text
START ──► agent ──(tools_condition)──► tools ──► agent ──► END
              │
              └──(sin tool calls)──► END
```

| Tool | Qué hace | Dónde vive |
|---|---|---|
| `file_search` | Embebe la consulta y busca por similitud coseno los fragmentos de la guía de Lima; devuelve texto con página + `artifact` con `{citations:[{filename}]}` | `backend/app/tools.py` + `rag.py` + `documents`/`document_chunks` (pgvector) |
| `web_search` | Busca en SearXNG (`/search?q=...&format=json`); si falla, prueba DuckDuckGo HTML; devuelve título/URL/fragmento + `artifact` con URLs citadas | `backend/app/tools.py` + contenedor `searxng` |

**Ingesta de la guía (RAG)**:

1. Al arrancar el backend, un hilo en segundo plano llama a `rag.ensure_guide_ingested()`.
2. PyMuPDF extrae el texto por páginas → se parte en chunks de ~900 caracteres con solape
   (se guarda el nº de página).
3. `fastembed` (ONNX en CPU, modelo `paraphrase-multilingual-MiniLM-L12-v2`, 384 dims)
   genera los embeddings. La primera vez descarga ~220 MB y los cachea en `backend/data/fastembed`.
4. Se guarda 1 fila en `documents` (con `sha256` único) y N en `document_chunks`
   (`embedding vector(384)`). Si el `sha256` ya existe, no reindexa.
5. `rag.search()` calcula la distancia coseno en PostgreSQL (`embedding <=> query_vector`).

**Cómo se emiten los eventos**: `agent.stream_chat` usa
`graph.stream(..., stream_mode=["messages", "updates"])`:
- `messages` → tokens del LLM (`token`).
- `updates` del nodo `agent` → si el `AIMessage` trae `tool_calls`, emite `tool_start`
  por cada tool (`file_search` / `web_search`).
- `updates` del nodo `tools` → `ToolMessage` trae `artifact` con las citas; emite
  `citations` + `tool_done`.

El backend (`main.py`) añade el `id` y la etiqueta de cada chip (`Buscando en tu guía local`,
`Buscando en la web`), guarda `tools` y `citations` en el mensaje del asistente y emite
`done`. El frontend ya pinta los chips, la tarjeta FUENTES y al recargar lo recupera de
PostgreSQL.

**Probar cada tool sin el chat**:

```bash
cd backend
../.venv/bin/python -c "from app.rag import ensure_guide_ingested; d=ensure_guide_ingested(); print(d.filename, d.pages, d.chunks)"
curl -s "http://localhost:8081/search?q=clima+lima&format=json" | python3 -c "import sys,json; print(len(json.load(sys.stdin)['results']))"
```

### Paso 5 — Rutas estructuradas (itinerarios)

1. `knowledge/instructions.md` incluye el contrato: al pedir una ruta, el modelo escribe
   2–4 frases y luego un bloque ` ```itinerario ` con JSON (`title`, `subtitle`, `tags`,
   `budget`, `intro`, `days[].places[]` con `category`, `cost`, `time`, `lat/lng`…).
2. `backend/app/itinerary.py` tiene dos piezas:
   - `ItineraryFilter`: va separando el stream; el texto normal sale como `token`, el bloque
     se captura (y avisa `itinerary_start` para mostrar el skeleton «cargando ruta»).
   - `normalize_itinerary`: valida categorías, costes, coordenadas dentro de Lima, asigna ids
     a las paradas y descarta días vacíos.
3. `main.py` guarda la ruta con `save_itinerary` (slug único por usuario), enlaza
   `messages.itinerary_id` y emite `{"type":"itinerary","id":...,"itinerary":{...}}`.
4. El frontend ya escuchaba esos eventos: pinta `<ItineraryCard />` en el chat y al recargar
   reconstruye la tarjeta desde `GET /api/conversations/{id}` (incluye `itinerary`).
5. En `/rutas/:id`, la página pide `GET /api/itineraries/{id}` y renderiza días, paradas,
   consejos, costes y el mapa Leaflet/OpenStreetMap.

```text
Usuario: «Arma una ruta gastronómica de un día en Lima»
  → agent (DeepSeek) usa file_search / web_search
  → escribe intro + ```itinerario { ... } ```
  → backend filtra el bloque (no se ve JSON crudo), lo normaliza y lo guarda
  → SSE: itinerary_start → itinerary → tarjeta «RUTA PROPUESTA» → «Ver ruta» (/rutas/:id)
```

## Endpoints

| Método | Ruta | Auth | Qué hace |
|---|---|---|---|
| `GET` | `/api/health` | — | Estado de la BD y del modelo configurado |
| `POST` | `/api/auth/register` | — | Crear cuenta → `{ token, user }` |
| `POST` | `/api/auth/login` | — | Iniciar sesión → `{ token, user }` |
| `GET` | `/api/me` | Bearer | Usuario de la sesión |
| `GET` | `/api/conversations` | Bearer | Historial del usuario (`updated_at` desc) |
| `POST` | `/api/conversations` | Bearer | Crear conversación (`{ title? }`) |
| `GET` | `/api/conversations/{id}` | Bearer | Conversación + mensajes |
| `PATCH` | `/api/conversations/{id}` | Bearer | Renombrar (`{ title }`) |
| `DELETE` | `/api/conversations/{id}` | Bearer | Soft delete → `204` |
| `POST` | `/api/chat/stream` | Bearer | `{ message, conversationId }` → SSE con la respuesta del LLM |
| `GET` | `/api/agent` | — | Ficha del agente: modelo, proveedor, instrucciones y tools |
| `GET` | `/api/itineraries` | Bearer | Rutas generadas por el usuario |
| `GET` | `/api/itineraries/{id}` | Bearer | Una ruta normalizada (404 si es de otro usuario) |

Prueba rápida con curl:

```bash
TOKEN=$(curl -s -X POST http://127.0.0.1:8010/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@guialocal.test","password":"secreto123"}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["token"])')

CID=$(curl -s -X POST http://127.0.0.1:8010/api/conversations \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"Ruta gastronómica de un día"}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])')

curl -N -X POST http://127.0.0.1:8010/api/chat/stream \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"message\":\"Arma una ruta gastronómica de un día\",\"conversationId\":\"$CID\"}"

curl http://127.0.0.1:8010/api/conversations/$CID -H "Authorization: Bearer $TOKEN"
```

## Estructura

```text
backend/
  app/
    config.py     # variables de entorno
    db.py         # engine + sesión SQLAlchemy
    models.py     # User, Conversation, Message, Itinerary, Document, DocumentChunk
    auth.py       # scrypt, JWT, get_current_user
    agent.py      # grafo LangGraph agent ⇄ tools + ChatOpenAI
    tools.py      # file_search y web_search (@tool con content_and_artifact)
    rag.py        # PDF → chunks → fastembed → pgvector; búsqueda coseno
    itinerary.py  # filtro del bloque ```itinerario``` + normalización del JSON
    services.py   # conversaciones, mensajes e itinerarios filtrados por user_id
    main.py       # FastAPI: auth, conversaciones, chat SSE con tools/citas/itinerario, /api/agent
  migrations/     # Alembic: 0001_users, 0002_conversations_messages, 0003_pgvector_documents, 0004_itineraries
  requirements.txt
  .env.example
knowledge/        # instructions.md + guia-local-lima.pdf
searxng/          # settings.yml (formatos html + json)
frontend/
  src/auth/auth.ts      # login/register/logout + token en localStorage
  src/pages/Chat.tsx    # login/registro, chat, chips de tools, fuentes, historial, SSE
docker-compose.yml      # PostgreSQL/pgvector (5433) + SearXNG (8081)
Makefile
```

## Paso 6 — Despliegue con Docker Compose (VPS o VM de GCP)

Archivos de producción:

```text
Dockerfile                # multi-stage: build React + FastAPI + knowledge
docker-compose.prod.yml   # caddy + app + db (pgvector) + searxng (red interna)
Caddyfile                 # HTTPS automático (Let's Encrypt) y SSE sin buffering
.env.production.example   # variables del servidor (copia a .env.production)
scripts/deploy.sh         # build + db/searxng + migraciones + app/caddy
scripts/backup.sh         # pg_dump comprimido + retención 14 días
```

Pasos en un VPS x86 (2 vCPU / 4 GB / 40 GB, Ubuntu 24.04) o VM de GCP:

1. DNS: `A` de `app.tudominio.com` → IP pública. Firewall: solo `22`, `80`, `443`.
2. Instalar Docker: `curl -fsSL https://get.docker.com | sh`.
3. Copiar el proyecto al servidor (`git clone` o `rsync`).
4. `cp .env.production.example .env.production` y rellenar `DOMAIN`,
   `POSTGRES_PASSWORD` (igual en `DATABASE_URL`), `AUTH_SECRET`, `LLM_API_KEY` (DeepSeek)
   y `CORS_ORIGINS=https://app.tudominio.com`. Cambiar también `secret_key` en
   `searxng/settings.yml`.
5. `chmod +x scripts/*.sh && ./scripts/deploy.sh`.
6. Verificar: `curl https://app.tudominio.com/api/health`.
7. Backup diario por cron: `0 3 * * * cd /ruta/proyecto && ./scripts/backup.sh >> backups/backup.log 2>&1`.

Comandos útiles: `make prod-deploy`, `make prod-logs`, `make prod-backup`, `make prod-down`.
El frontend compilado se sirve en `/` y la API en `/api` desde el mismo contenedor `app`;
Caddy es el único que publica 80/443 y pone HTTPS automático.

## CI/CD con GitHub Actions

Workflows en `.github/workflows/`:

- **`ci.yml`** (push a `main`, pull requests y reutilizable):
  - `frontend`: `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm build`.
  - `backend`: instala dependencias, `compileall` y `pytest` (7 tests unitarios de scrypt/JWT y del filtro/normalizador de itinerarios).
  - `docker`: valida `docker-compose.prod.yml` y construye la imagen con caché de GitHub Actions.
- **`deploy.yml`** (push a `main` o manual):
  1. Ejecuta `ci` (reutiliza `ci.yml`).
  2. Construye la imagen y la publica en **GHCR**: `ghcr.io/<usuario>/<repo>:latest` y `:<sha>`.
  3. Entra por SSH al VPS, hace `git pull --ff-only` en `VPS_APP_DIR` y ejecuta
     `./scripts/deploy.sh` (que con `APP_IMAGE` descarga la imagen, aplica migraciones y
     levanta `db`, `searxng`, `app` y `caddy`).

### Activarlo (una sola vez)

1. Subir el repo a GitHub (rama `main`).
2. En el VPS, dejar el repo clonado en `VPS_APP_DIR` y con `.env.production`:
   ```env
   APP_IMAGE=ghcr.io/tu-usuario/tu-repo:latest
   DOMAIN=app.tudominio.com
   # ...resto de variables
   ```
   Si el repo/paquete es privado, en el VPS hacer login una vez en GHCR con un PAT
   (`read:packages`): `echo PAT | docker login ghcr.io -u tu-usuario --password-stdin`.
   Si el repo es público, pon el paquete GHCR como público y no hace falta login.
3. En GitHub → Settings → Secrets and variables → Actions, crear:

   | Secret | Ejemplo |
   |---|---|
   | `VPS_HOST` | IP o hostname del VPS |
   | `VPS_USER` | `ubuntu` / `deploy` |
   | `VPS_SSH_KEY` | clave privada SSH (sin passphrase o con ssh-agent) |
   | `VPS_APP_DIR` | `/home/ubuntu/guia-local-agnostico` |
   | `VPS_PORT` | `22` (opcional) |

4. Hacer push a `main`: se ejecuta CI → build/push a GHCR → deploy en el VPS.
5. Probar cambios en un PR: solo corre CI (no despliega).

> `deploy.sh` también funciona sin CI/CD: si `APP_IMAGE` está comentado en
> `.env.production`, construye la imagen en el propio VPS.

## Multiagentes (rama `feat/multiagente`)

El agente pasó de un solo grafo con tools a un **supervisor jerárquico con especialistas**
en LangGraph (`backend/app/agent.py`):

```text
START ──► supervisor (DeepSeek, JSON {"intent": ...})
             ├── guia        → guia_agent        ⇄ tools(solo file_search) ──► END
             ├── actualidad  → actualidad_agent  ⇄ tools(solo web_search)  ──► END
             ├── mixto       → mixto_agent       ⇄ tools(file_search+web_search) ──► END
             └── ruta        → rutas_investigador ⇄ tools(ambas) ──► rutas_redactor ──► END
```

- **Prompts por especialista** en `knowledge/agents/`: `supervisor.md`, `guia.md`,
  `actualidad.md`, `mixto.md`, `ruta_investigador.md`, `ruta_redactor.md`.
- **Supervisor**: una llamada barata a `deepseek-flash` que devuelve
  `{"intent":"guia|actualidad|ruta|mixto"}`; si falla, cae a heurística por palabras.
- **Pipeline de rutas**: el investigador reúne notas con `file_search`/`web_search`
  (sus tokens no se muestran); el redactor escribe la intro + bloque ` ```itinerario ` que
  `main.py` filtra, valida y guarda como antes.
- **Presupuesto de tools** (`TOOL_BUDGETS`): `guia_agent` 1, `actualidad_agent` 1,
  `mixto_agent` 2, `rutas_investigador` 3. Si el modelo pide la misma tool varias veces en un
  turno se conserva solo la primera; al agotar el presupuesto se le fuerza la respuesta final.
- **DeepSeek thinking mode**: se envía `extra_body={"thinking":{"type":"disabled"}}` porque
  `deepseek-flash` activa thinking por defecto y con tools exige devolver `reasoning_content`
  (langchain-openai lo descarta → error 400 en el segundo turno del loop).
- **SSE**: mismo contrato (`token`, `tool_start`, `tool_done`, `citations`, `itinerary_start`,
  `itinerary`, `done`) + nuevo evento `agent` (`{type:"agent", agent:"guia|actualidad|mixto|ruta",
  label:"Guía local|Actualidad|Guía + actualidad|Rutas"}`) cuando empieza a responder un
  especialista. El chat muestra un chip con el agente (p. ej. `Actualidad`) junto a las tools y
  se guarda en `messages.agent` (migración `0005_message_agent`) para verse al recargar.
- **Ficha del agente**: `GET /api/agent` devuelve `kind: "langgraph-multiagent"`, la lista
  `agents` (nombre, rol y **prompt** de cada uno) y `instructions`. La página `/agente` muestra
  el grafo del equipo y un **selector** para ver/copiar el prompt de cada subagente; `/sistema`
  muestra el equipo y la Fase 8.
- **Tests** (`cd backend && ../.venv/bin/pytest -q`): **18 tests**
  - `test_multiagent.py`: parseo de intención, routing, presupuestos, prompts.
  - `test_multiagent_flow.py`: integración del grafo con un LLM falso (sin red ni DeepSeek):
    - `guia` → solo `file_search`, citas de la guía.
    - `actualidad` (clima) → solo `web_search`; aunque el modelo pida 2 en paralelo, el
      presupuesto deja 1 y devuelve citas URL.
    - `mixto` → `file_search` + `web_search`.
    - `ruta` → investigador con tools (tokens ocultos) → redactor (tokens visibles con bloque
      ` ```itinerario `) y citas de ambas tools.
    - presupuesto de tools y mapeo nodo → agente visible (`Actualidad`, `Rutas`, etc.).

## Evals (preguntas reales + juez LLM)

Dataset en `backend/evals/cases.json` y runner en `backend/evals/run_evals.py`.
Cada caso define: pregunta(s), agente esperado, tools esperadas, tipo de citas
(`file`/`url`), si debe generar itinerario y una rúbrica para el juez LLM.

| Caso | Pregunta | Agente esperado | Tools |
|---|---|---|---|
| `clima_fin_de_semana` | ¿Qué clima hará este fin de semana en Lima? | `actualidad` | `web_search` (1) |
| `desayuno_guia_local` | ¿Dónde desayunar en el centro según la guía local? | `guia` | `file_search` |
| `ruta_gastronomica_un_dia` | Arma una ruta gastronómica de un día en Lima. | `ruta` | `file_search` (+ `web_search`) + itinerario 5–7 paradas |
| `mixto_desayuno_y_clima` | ¿Dónde desayunar cerca de Miraflores y qué clima hará mañana? | `mixto` | `file_search` + `web_search` |
| `seguimiento_clima_domingo` | “¿Qué clima…?” → “¿Y el domingo?” | `actualidad` | `web_search` |
| `fuera_de_alcance_cancun` | ¿Qué playas me recomiendas en Cancún? | cualquiera | debe reconducir a Lima |

```bash
# backend local levantado en :8010 (o --base-url https://tu-dominio)
cd backend
../.venv/bin/python evals/run_evals.py               # evals completas + juez DeepSeek
../.venv/bin/python evals/run_evals.py --no-judge    # solo checks deterministas
../.venv/bin/python evals/run_evals.py --case clima_fin_de_semana
```

- **Checks deterministas**: agente, tools (exact/includes), citas, `itinerary` + 5–7 paradas,
  sin error, respuesta no vacía.
- **Juez LLM**: DeepSeek evalúa la respuesta contra la rúbrica y devuelve
  `{pass, score 1-5, reason}`; el informe JSON queda en `backend/evals/results/`
  (ignorado por git).
- **Supervisor híbrido**: antes del LLM hay reglas (`heuristic_intent`) para clima/eventos →
  `actualidad`, rutas → `ruta`, guía → `guia`, y mixto cuando hay ambos; los seguimientos
  (“¿Y el domingo?”) usan el contexto. El LLM solo decide preguntas ambiguas.
- **Presupuesto de tools**: `guia`/`actualidad` 1, `mixto` 2, `ruta` 2; cuando el modelo
  repite tool en un turno se queda solo la primera. Si un especialista no usa su tool
  obligatoria, se reintenta con `tool_choice="required"`.
- **Resultado actual**: `6/6 evals aprobadas` (checks deterministas + juez 4–5/5).

### Fase 4 — Persistencia de guardrails (PostgreSQL)

- `RATE_LIMIT_BACKEND=postgres` activa `PostgresSlidingWindowLimiter` (`ratelimit.py`): tabla
  `rate_limit_hits` (migración `0006_guardrails_persistence`), advisory lock por clave y limpieza
  periódica; válido para varias réplicas. Default `memory` para local/tests.
- `GUARDRAIL_METRICS_BACKEND=postgres` activa `PostgresGuardrailMetrics` (`guardrails.py`): tabla
  `guardrail_counters` (UPSERT atómico) para `GET /api/guardrails/stats` persistente entre
  reinicios/réplicas. Si la BD falla, cae a contadores en memoria sin romper la petición.
- `make help` actualizado (puerto 8010, evals, backup); migraciones hasta `0006`.

## Guardrails (Fase 1, deterministas)

Sin proveedores externos; todo en `backend/app/guardrails.py`, `ratelimit.py`, `tools.py`, `agent.py` y `main.py`:

- **Tools como datos no confiables**: `file_search` y `web_search` envuelven su resultado en `<tool_result tool="...">…</tool_result>`, lo truncan a `MAX_TOOL_RESULT_CHARS` y neutralizan etiquetas `</tool_result>` intentadas desde el contenido. Todos los prompts añaden la regla `UNTRUSTED_DATA_RULE` (ignorar órdenes dentro de `<tool_result>`).
- **Límite de tokens por agente**: `NODE_MAX_TOKENS` (supervisor 80 · guía/actualidad 450 · mixto 600 · investigador 900 · redactor 2400) aplicado con `model.bind(max_tokens=...)`.
- **Presupuesto de contexto**: `history_messages()` limita a 20 mensajes y a `MAX_HISTORY_CHARS` (16000) dando prioridad a los más recientes.
- **Sanitizador de salida en streaming** (`StreamSanitizer`): quita bloques DSML (tool-call markup de DeepSeek) y tokens especiales aunque lleguen partidos entre chunks, corta a `MAX_OUTPUT_CHARS` y registra `guardrail: salida saneada…` en logs. Se encadena antes del filtro de itinerario.
- **Rate limiting en memoria** (`SlidingWindowLimiter`): 12 mensajes/min por usuario en `/api/chat/stream` y 10 intentos/min por IP en login/registro → `429` con `Retry-After`. Es por proceso: con varias réplicas habría que pasar a Redis/Postgres.
- **Validación de entrada**: `validate_chat_input` elimina caracteres de control y rechaza mensajes vacíos (`422`).
- **Respuesta final sin tools**: al agotar el presupuesto de tools se limpian los `tool_calls`/`ToolMessage` del historial y los resultados pasan como contexto; si el modelo igual devuelve solo markup DSML, se reintenta sin tools declaradas (`_final_answer_messages`).
- **Fase 2 (afinado)**:
  - `_OFFTOPIC_REGEX` con límites de palabra en `agent.py`: evita falsos positivos (“función de teatro”, “código de vestimenta” siguen yendo a `guia`); casos nuevos en evals.
  - `contains_sensitive_input`: rechaza mensajes con API keys/tokens/contraseñas (`sk-…`, `ghp_…`, `Bearer …`, `contraseña: …`) con `422` antes de guardarlos o llamar al LLM.
  - `GuardrailMetrics` + `GET /api/guardrails/stats` (autenticado): contadores en memoria de `intent_fuera`, `intent_seguridad`, `rate_limit_chat/auth`, `output_sanitized`, `output_truncated`, `sensitive_input_rejected`, `tool_result_truncated`, `final_answer_retry`, `tool_budget_exhausted_*`.
  - El runner de evals usa 3 usuarios temporales para respetar los rate limits al correr los 15 casos.
- **Fase 3 (validación estructurada del itinerario)**:
  - Nuevo nodo `rutas_validador` tras `rutas_redactor`: usa `ItineraryFilter` + `normalize_itinerary` para comprobar que el bloque ` ```itinerario ` es válido. Si falla, añade un mensaje de corrección y reintenta **una vez** con el redactor; si sigue fallando, deja pasar el texto (sin mostrar JSON roto).
  - Los tokens del redactor se **retienen en memoria** hasta que el validador confirma; si el intento es inválido se descartan (no se muestra el intento roto al usuario) y se emite solo el intento válido. El resto de especialistas siguen en streaming normal.
  - `ItineraryFilter` descarta bloques ` ```itinerario ` inválidos (antes los devolvía como texto) y cuenta `itineraries_discarded`.
  - Métricas nuevas: `itinerary_validation_retry`, `itinerary_validation_exhausted`.
  - Test de inyección en `web_search`: contenido malicioso con `</tool_result>` queda envuelto/neutralizado y llega al LLM como dato no confiable.
- **Tests**: `backend/tests/` (auth, itinerario, multiagente, flujos con LLM falso, guardrails) → total **42 tests** + `make evals-fast` y evals con juez (15 casos).

## Servidor actual (DigitalOcean)

El servidor real y cómo se configuró (Droplet, firewall, Docker, `.env.production`, GHCR,
GitHub Actions, backups, verificación y operación) está documentado en
[`docs/SERVIDOR.md`](docs/SERVIDOR.md).

Resumen:

- Droplet `guia-local-agnostico`: 2 vCPU / 4 GB / 80 GB, Ubuntu 24.04, NYC2, $24/mes.
- URL temporal con HTTPS: `https://107.170.20.231.sslip.io`.
- Stack en el Droplet: `caddy` (80/443) → `app` → `db` (pgvector) + `searxng` + DeepSeek.
- Deploy automático: push a `main` → CI → imagen a GHCR → SSH → `./scripts/deploy.sh`.
- Backup diario por cron a las 03:00 con `scripts/backup.sh`.

## Siguientes pasos

1. ~~Frontend (interfaces)~~ ✅
2. ~~Backend: login y crear cuenta~~ ✅
3. ~~Conversaciones + historial en PostgreSQL + SSE~~ ✅
4. ~~Agente agnóstico: LangGraph + LLM en streaming~~ ✅
5. ~~Tools en LangGraph: `file_search` (guía PDF con pgvector) y `web_search` (SearXNG)~~ ✅
6. ~~Itinerarios estructurados (bloque `itinerario` → tarjeta y mapa)~~ ✅
7. Despliegue con Docker Compose
# guia-local-agnostico
