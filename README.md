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
  contra cualquier API compatible con OpenAI y `graph.stream(..., stream_mode="messages")`
  emite los tokens que el backend reenvía por SSE y persiste. Por defecto apunta a
  **Ollama local** (`llama3.2:latest`); puedes cambiarlo a OpenRouter editando `backend/.env`.
  Las tools (`file_search` y `web_search`) llegan en el Paso 4.

> Puertos: el proyecto original `guia-local` usa 5173/8000.
> Este proyecto usa **5174** (Vite) y **8010** (FastAPI) para no chocar.

## Cómo levantarlo

Requisitos: Python 3.13 + `uv`, Node 22 + `pnpm`, Docker.

```bash
make setup                 # .venv + dependencias backend + pnpm install
cp backend/.env.example backend/.env
# cambia AUTH_SECRET: python3 -c "import secrets; print(secrets.token_urlsafe(48))"
make db-up                 # PostgreSQL 16 en el puerto 5433
make migrate               # aplica 0001_users y 0002_conversations_messages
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
    models.py     # User, Conversation, Message
    auth.py       # scrypt, JWT, get_current_user
    agent.py      # grafo LangGraph (StateGraph + MessagesState) + ChatOpenAI
    services.py   # consultas de conversaciones/mensajes filtradas por user_id
    main.py       # FastAPI: auth, conversaciones, chat SSE con agente, /api/agent
  migrations/     # Alembic: 0001_users, 0002_conversations_messages
  requirements.txt
  .env.example
frontend/
  src/auth/auth.ts      # login/register/logout + token en localStorage
  src/pages/Chat.tsx    # login/registro, chat, sidebar de historial, SSE
docker-compose.yml      # PostgreSQL 16 (puerto 5433)
Makefile
```

## Siguientes pasos

1. ~~Frontend (interfaces)~~ ✅
2. ~~Backend: login y crear cuenta~~ ✅
3. ~~Conversaciones + historial en PostgreSQL + SSE~~ ✅
4. ~~Agente agnóstico: LangGraph + LLM en streaming~~ ✅
5. Tools en LangGraph: `file_search` (guía PDF con pgvector) y `web_search` (SearXNG)
6. Itinerarios estructurados (bloque `itinerario` → tarjeta y mapa)
7. Despliegue con Docker Compose
