# Guía Local — proyecto agnóstico (Paso 1: solo frontend)

Proyecto **nuevo y separado** de `guia-local` (la versión con Microsoft Foundry/Entra).
Lo estamos construyendo **paso a paso**. Por ahora solo está el **frontend**, para revisar
todas las interfaces antes de tocar el backend.

## Qué hay en esta etapa

Solo la carpeta `frontend/`: las interfaces de la app (login, chat, agente, sistema y rutas)
con los datos simulados del modo demo, para poder navegarlas sin backend.

## Cómo verlo

```bash
cd frontend
pnpm install
pnpm dev        # http://localhost:5173
```

El archivo `frontend/.env.local` tiene `VITE_DEMO_FALLBACK=true`, así que el chat responde con
datos simulados y no necesita backend ni login.

Otros comandos:

```bash
pnpm build      # comprueba tipos y genera dist/
pnpm lint       # oxlint
```

## Interfaces para revisar

| Ruta | Pantalla | Qué ver |
|---|---|---|
| `/` y `/chat` | Chat | Bienvenida, chips de sugerencias, streaming simulado, chips de tools (`file_search`, `web_search`), fuentes, tarjeta de ruta |
| `/agente` | El agente | Qué hace el proyecto, pipeline y ficha del agente |
| `/sistema` | Sistema | Arquitectura agnóstica, capas, flujo, fases y modelo de base de datos |
| `/rutas/:id` | Detalle de ruta | Días, paradas con tiempos/costes y mapa (OpenStreetMap) |

## Siguientes pasos (uno a uno)

1. Revisar y ajustar las interfaces (esta etapa).
2. Backend mínimo: FastAPI + PostgreSQL + login propio (email/contraseña + JWT).
3. Historial de conversaciones + SSE del chat.
4. Agente agnóstico: loop de tool calling con API compatible con OpenAI.
5. `file_search` (RAG local de la guía PDF con pgvector) y `web_search` (SearXNG).
6. Despliegue con Docker Compose.
