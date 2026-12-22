"""API del backend de Guía Local (Paso 4: agente LangGraph + tools).

Expone:
  GET    /api/health
  POST   /api/auth/register
  POST   /api/auth/login
  GET    /api/me
  GET    /api/conversations              (historial del usuario)
  POST   /api/conversations              (crear conversación)
  GET    /api/conversations/{id}         (conversación + mensajes)
  PATCH  /api/conversations/{id}         (renombrar)
  DELETE /api/conversations/{id}         (soft delete)
  POST   /api/chat/stream                -> SSE (tokens + chips de tools + fuentes)
  GET    /api/agent                      (ficha: modelo, proveedor, tools, instrucciones)

Tools:
  file_search -> RAG local de la guía PDF (pgvector + fastembed en CPU)
  web_search  -> SearXNG self-hosted (con respaldo DuckDuckGo HTML)

Ejecutar en local:
  cd backend && ../.venv/bin/uvicorn app.main:app --reload --port 8010
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
import uuid
from collections.abc import Iterator
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import agent, rag
from .agent import AgentError, provider_name
from .auth import (
    authenticate_user,
    create_access_token,
    get_current_user,
    hash_password,
    normalize_email,
)
from .config import settings
from .db import SessionLocal, get_db
from .guardrails import (
    StreamSanitizer,
    contains_sensitive_input,
    metrics as guardrail_metrics,
    validate_chat_input,
)
from .itinerary import ItineraryFilter, normalize_itinerary
from .ratelimit import make_limiter
from .models import Message, User, utcnow
from .services import (
    conversation_detail,
    conversation_to_dict,
    create_conversation,
    get_owned_conversation,
    get_owned_itinerary,
    list_conversations,
    list_itineraries,
    save_itinerary,
    soft_delete_conversation,
)

logger = logging.getLogger("guia-local")
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

app = FastAPI(title="Guía Local API", version="0.4.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

TOOL_LABELS = {
    "file_search": "Buscando en tu guía local",
    "web_search": "Buscando en la web",
}

# Nodo interno del grafo -> agente visible para el usuario
NODE_TO_AGENT = {
    "guia_agent": "guia",
    "actualidad_agent": "actualidad",
    "mixto_agent": "mixto",
    "rutas_investigador": "ruta",
    "rutas_redactor": "ruta",
    "alcance_agent": "alcance",
    "seguridad_agent": "seguridad",
}
AGENT_LABELS = {
    "guia": "Guía local",
    "actualidad": "Actualidad",
    "mixto": "Guía + actualidad",
    "ruta": "Rutas",
    "alcance": "Fuera de alcance",
    "seguridad": "Seguridad",
}

# Guardrail: rate limiting según RATE_LIMIT_BACKEND (memory por defecto, postgres para
# persistencia/multirréplica). Ver app/ratelimit.py.
_chat_limiter = make_limiter(settings.rate_limit_chat_per_minute, 60.0)
_auth_limiter = make_limiter(settings.rate_limit_auth_per_minute, 60.0)


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def enforce_chat_rate_limit(
    request: Request, user: User = Depends(get_current_user)
) -> None:
    allowed, retry_after = _chat_limiter.allow(f"chat:{user.id}")
    if not allowed:
        guardrail_metrics.inc("rate_limit_chat")
        logger.warning("guardrail: rate limit chat user=%s", user.id)
        raise HTTPException(
            status_code=429,
            detail="Demasiados mensajes seguidos. Espera unos segundos e inténtalo de nuevo.",
            headers={"Retry-After": str(retry_after)},
        )


def enforce_auth_rate_limit(request: Request) -> None:
    allowed, retry_after = _auth_limiter.allow(f"auth:{_client_ip(request)}")
    if not allowed:
        guardrail_metrics.inc("rate_limit_auth")
        logger.warning("guardrail: rate limit auth ip=%s", _client_ip(request))
        raise HTTPException(
            status_code=429,
            detail="Demasiados intentos desde tu conexión. Espera un momento.",
            headers={"Retry-After": str(retry_after)},
        )


def _warm_up_rag() -> None:
    """Indexa la guía local en segundo plano al arrancar (no bloquea la API)."""
    try:
        rag.ensure_guide_ingested()
    except Exception as exc:  # noqa: BLE001
        logger.warning("No se pudo preindexar la guía local al arrancar: %s", exc)


@app.on_event("startup")
def _on_startup() -> None:
    threading.Thread(target=_warm_up_rag, name="rag-warmup", daemon=True).start()


def dedupe_citations(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Quita fuentes repetidas conservando el orden de aparición."""
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for item in items:
        key = str(item.get("url") or item.get("filename") or item.get("title") or "")
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def _friendly_error(exc: Exception) -> str:
    """Traduce errores técnicos del modelo a mensajes entendibles para el chat."""
    msg = str(exc)
    low = msg.lower()
    if isinstance(exc, AgentError):
        if "api_key" in low or "falta" in low and "config" in low or "llm_" in low:
            return (
                "Falta configurar el modelo en backend/.env "
                "(LLM_BASE_URL, LLM_MODEL y LLM_API_KEY)."
            )
    if "rate limit" in low or "429" in low or "too many requests" in low:
        return "El modelo alcanzó su límite de peticiones. Espera unos segundos e inténtalo de nuevo."
    if "api key" in low or "unauthorized" in low or "401" in low:
        return "La API key del modelo no es válida. Revisa LLM_API_KEY en backend/.env."
    if "connection" in low or "timeout" in low or "connect" in low:
        return "No pude conectar con el modelo. Revisa LLM_BASE_URL y tu conexión."
    return "No pude obtener respuesta del agente. Revisa los logs del backend."


# --------------------------------------------------------------------------- modelos de entrada


class RegisterRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=128)
    displayName: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=128)


class ConversationCreate(BaseModel):
    title: str | None = Field(default=None, max_length=120)


class ConversationUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    conversationId: str = Field(min_length=1, max_length=80)


def _public_user(user: User) -> dict[str, Any]:
    return {"id": str(user.id), "email": user.email, "displayName": user.display_name}


# --------------------------------------------------------------------------- auth


@app.post("/api/auth/register", status_code=201)
def register(
    payload: RegisterRequest,
    _rate: None = Depends(enforce_auth_rate_limit),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Crea una cuenta: valida email, hashea la contraseña con scrypt y devuelve un JWT."""
    email = normalize_email(payload.email)
    if not _EMAIL_RE.match(email):
        raise HTTPException(status_code=422, detail="El email no tiene un formato válido.")
    existing = db.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise HTTPException(status_code=409, detail="Ya existe una cuenta con ese email.")
    name = (payload.displayName or "").strip() or email.split("@")[0]
    try:
        password_hash = hash_password(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    user = User(
        email=email,
        display_name=name[:120],
        password_hash=password_hash,
        last_login_at=utcnow(),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="Ya existe una cuenta con ese email.") from exc
    db.refresh(user)
    return {"token": create_access_token(user), "user": _public_user(user)}


@app.post("/api/auth/login")
def login(
    payload: LoginRequest,
    _rate: None = Depends(enforce_auth_rate_limit),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user = authenticate_user(db, payload.email, payload.password)
    if user is None:
        raise HTTPException(status_code=401, detail="Email o contraseña incorrectos.")
    return {"token": create_access_token(user), "user": _public_user(user)}


@app.get("/api/me")
def get_me(user: User = Depends(get_current_user)) -> dict[str, Any]:
    return _public_user(user)


# --------------------------------------------------------------------------- health


@app.get("/api/health")
def health(db: Session = Depends(get_db)) -> JSONResponse:
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:  # noqa: BLE001
        logger.warning("Health check BD falló: %s", exc)
        return JSONResponse(
            status_code=503,
            content={"status": "error", "detail": "La base de datos no responde."},
        )
    if "openrouter.ai" in settings.llm_base_url and not settings.llm_api_key:
        return JSONResponse(
            status_code=503,
            content={
                "status": "error",
                "detail": "Falta LLM_API_KEY en backend/.env (o cambia LLM_BASE_URL a Ollama/vLLM local).",
            },
        )
    try:
        docs = len(rag.list_documents(db))
    except Exception:  # noqa: BLE001
        docs = 0
    return JSONResponse(
        {
            "status": "ok",
            "database": "ok",
            "step": "tools",
            "agent": settings.agent_name,
            "llmModel": settings.llm_model,
            "llmProvider": provider_name(settings.llm_base_url),
            "documents": docs,
        }
    )


# --------------------------------------------------------------------------- conversaciones


@app.get("/api/conversations")
def get_conversations(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[dict[str, Any]]:
    return [conversation_to_dict(c) for c in list_conversations(db, user.id)]


@app.post("/api/conversations", status_code=201)
def post_conversation(
    payload: ConversationCreate | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    conv = create_conversation(db, user.id, payload.title if payload else None)
    return conversation_to_dict(conv)


@app.get("/api/conversations/{conversation_id}")
def get_conversation(
    conversation_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    conv = get_owned_conversation(db, user.id, conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversación no encontrada")
    return conversation_detail(db, conv)


@app.patch("/api/conversations/{conversation_id}")
def patch_conversation(
    conversation_id: str,
    payload: ConversationUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    conv = get_owned_conversation(db, user.id, conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversación no encontrada")
    conv.title = payload.title.strip()
    conv.updated_at = utcnow()
    db.commit()
    db.refresh(conv)
    return conversation_to_dict(conv)


@app.delete("/api/conversations/{conversation_id}", status_code=204)
def delete_conversation(
    conversation_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    conv = get_owned_conversation(db, user.id, conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversación no encontrada")
    soft_delete_conversation(db, conv)
    return Response(status_code=204)


# --------------------------------------------------------------------------- chat (SSE)


def sse(event: dict[str, Any]) -> str:
    """Formatea un evento como Server-Sent Events: `data: {...}\\n\\n`."""
    return f"data: {json.dumps(event, ensure_ascii=False, separators=(',', ':'))}\n\n"


def chat_event_stream(
    message: str, conversation_id: uuid.UUID, user_id: uuid.UUID
) -> Iterator[str]:
    """Guarda el mensaje del usuario, emite la respuesta por SSE y guarda la del asistente."""
    db = SessionLocal()
    started = time.perf_counter()
    chunks: list[str] = []
    saved = False
    response_id: str | None = None
    tools_state: dict[str, dict[str, Any]] = {}  # id -> {id, type, label, status}
    active_tools: dict[str, str] = {}  # tipo de tool -> id del chip activo
    citations: list[dict[str, Any]] = []
    itinerary_id: str | None = None
    assistant_agent: str | None = None
    itinerary_filter = ItineraryFilter()
    itinerary_started_announced = 0
    # Guardrail de salida: limpia tokens especiales/markup DSML y corta la respuesta
    sanitizer = StreamSanitizer()
    try:
        conv = get_owned_conversation(db, user_id, conversation_id)
        if conv is None:
            yield sse({"type": "error", "message": "La conversación no existe o no es tuya."})
            return

        def save_assistant(status: str) -> None:
            nonlocal saved
            if saved:
                return
            saved = True
            content = "".join(chunks)
            if not content and itinerary_id is None and status == "interrupted":
                return
            db.add(
                Message(
                    conversation_id=conv.id,
                    role="assistant",
                    content=content,
                    status=status,
                    tools=list(tools_state.values()),
                    citations=citations[:20],
                    itinerary_id=itinerary_id,
                    agent=assistant_agent,
                    latency_ms=int((time.perf_counter() - started) * 1000),
                )
            )
            conv.updated_at = utcnow()
            db.commit()

        def persist_itinerary(raw: dict[str, Any]) -> dict[str, Any] | None:
            nonlocal itinerary_id
            normalized = normalize_itinerary(raw)
            if normalized is None:
                return None
            row = save_itinerary(db, user_id, conv.id, normalized)
            if row is None:
                return None
            itinerary_id = row.id
            return {**row.data, "conversationId": str(conv.id)}

        def emit_itinerary(payload: dict[str, Any]) -> Iterator[str]:
            saved_itinerary = persist_itinerary(payload)
            if saved_itinerary is not None:
                yield sse(
                    {
                        "type": "itinerary",
                        "id": saved_itinerary["id"],
                        "itinerary": saved_itinerary,
                    }
                )

        def process_cleaned(cleaned: str) -> Iterator[str]:
            """Pasa texto ya saneado por el filtro de itinerario y lo emite."""
            nonlocal itinerary_started_announced
            if not cleaned:
                return
            for kind, payload in itinerary_filter.feed(cleaned):
                if kind == "text":
                    chunks.append(payload)
                    yield sse({"type": "token", "value": payload})
                else:
                    yield from emit_itinerary(payload)
            while itinerary_started_announced < itinerary_filter.itinerary_blocks_started:
                itinerary_started_announced += 1
                yield sse({"type": "itinerary_start"})

        def process_text(raw: str) -> Iterator[str]:
            """Pipeline de guardrails: sanitizador de salida → filtro de itinerario."""
            if not raw:
                return
            safe = sanitizer.feed(raw)
            if not safe:
                return
            yield from process_cleaned(safe)

        # 1) Guardar el mensaje del usuario antes de llamar al agente
        db.add(Message(conversation_id=conv.id, role="user", content=message, status="complete"))
        conv.updated_at = utcnow()
        db.commit()

        # 2) Ejecutar el grafo LangGraph (tokens + tools + citas)
        try:
            for event in agent.stream_chat(db, conv.id):
                etype = event.get("type")

                # ¿Qué especialista está respondiendo? Se emite una vez cuando cambia.
                internal_agent = event.get("agent")
                if internal_agent:
                    public_agent = NODE_TO_AGENT.get(str(internal_agent))
                    if public_agent and public_agent != assistant_agent:
                        assistant_agent = public_agent
                        yield sse(
                            {
                                "type": "agent",
                                "agent": public_agent,
                                "label": AGENT_LABELS.get(public_agent, public_agent),
                            }
                        )

                if etype == "token":
                    yield from process_text(str(event.get("value") or ""))

                elif etype == "tool_start":
                    key = str(event.get("tool") or "tool")
                    if key not in active_tools:
                        tool_id = uuid.uuid4().hex[:10]
                        label = TOOL_LABELS.get(key, "Usando una herramienta")
                        active_tools[key] = tool_id
                        tools_state[tool_id] = {
                            "id": tool_id,
                            "type": key,
                            "label": label,
                            "status": "running",
                        }
                        yield sse(
                            {"type": "tool_start", "id": tool_id, "tool": key, "label": label}
                        )

                elif etype == "tool_done":
                    key = str(event.get("tool") or "tool")
                    tool_id = active_tools.pop(key, None)
                    if tool_id:
                        tools_state[tool_id]["status"] = "done"
                        yield sse({"type": "tool_done", "id": tool_id})

                elif etype == "citations":
                    citations.extend(event.get("items") or [])

                elif etype == "response_id":
                    response_id = str(event.get("value") or "") or None
        except Exception as exc:  # configuración, cuota, red…
            logger.exception("Error llamando al agente: %s", exc)
            save_assistant("error")
            yield sse({"type": "error", "message": _friendly_error(exc)})
            return

        # 3) Vaciar los filtros en orden: sanitizador → itinerario
        safe_tail = sanitizer.finish()
        if safe_tail:
            yield from process_cleaned(safe_tail)
        if sanitizer.removed:
            guardrail_metrics.inc("output_sanitized")
        if sanitizer.truncated:
            guardrail_metrics.inc("output_truncated")
        if sanitizer.removed or sanitizer.truncated:
            logger.warning(
                "guardrail: salida saneada conv=%s removed_chars=%s truncated=%s",
                conv.id,
                sanitizer.removed,
                sanitizer.truncated,
            )
        for kind, payload in itinerary_filter.finish():
            if kind == "text":
                chunks.append(payload)
                yield sse({"type": "token", "value": payload})
            else:
                yield from emit_itinerary(payload)

        # Cerrar tools abiertas, emitir fuentes y guardar el mensaje del asistente
        for tool_id in list(active_tools.values()):
            if tool_id in tools_state:
                tools_state[tool_id]["status"] = "done"
            yield sse({"type": "tool_done", "id": tool_id})
        active_tools.clear()

        citations[:] = dedupe_citations(citations)[:20]
        if citations:
            yield sse({"type": "citations", "items": citations})

        if response_id:
            logger.info("respuesta LLM id=%s conv=%s", response_id, conv.id)
        save_assistant("complete")
        yield sse({"type": "done"})

    except GeneratorExit:
        # El cliente pulsó «Detener» o cerró la pestaña: guardamos lo recibido
        try:
            save_assistant("interrupted")
        except Exception:  # noqa: BLE001
            logger.exception("No se pudo guardar el mensaje interrumpido")
        raise
    finally:
        db.close()


@app.post("/api/chat/stream")
def chat_stream(
    request: ChatRequest,
    user: User = Depends(get_current_user),
    _rate: None = Depends(enforce_chat_rate_limit),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    conv = get_owned_conversation(db, user.id, request.conversationId)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversación no encontrada")
    try:
        message = validate_chat_input(request.message)
    except ValueError as exc:
        guardrail_metrics.inc("input_rejected")
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if contains_sensitive_input(message):
        guardrail_metrics.inc("sensitive_input_rejected")
        logger.warning("guardrail: mensaje con posible secreto rechazado user=%s", user.id)
        raise HTTPException(
            status_code=422,
            detail="No compartas claves API, tokens ni contraseñas en el chat.",
        )
    logger.info("chat/stream conv=%s user=%s chars=%s", conv.id, user.id, len(message))
    return StreamingResponse(
        chat_event_stream(message, conv.id, user.id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# --------------------------------------------------------------------------- ficha del agente


def _itinerary_with_context(row: Any) -> dict[str, Any]:
    """Itinerario normalizado + conversación que lo originó (para «Volver al chat»)."""
    return {
        **row.data,
        "conversationId": str(row.conversation_id) if row.conversation_id else None,
    }


@app.get("/api/itineraries")
def get_itineraries(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[dict[str, Any]]:
    return [_itinerary_with_context(row) for row in list_itineraries(db, user.id)]


@app.get("/api/itineraries/{itinerary_id}")
def get_itinerary(
    itinerary_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = get_owned_itinerary(db, user.id, itinerary_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Ruta no encontrada")
    return _itinerary_with_context(row)


@app.get("/api/agent")
def get_agent(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Ficha del agente para la página /agente (modelo, proveedor, instrucciones, tools)."""
    return agent.get_agent_info(db)


@app.get("/api/guardrails/stats")
def get_guardrails_stats(user: User = Depends(get_current_user)) -> dict[str, Any]:
    """Contadores en memoria de disparos de guardrails (se reinician al reiniciar la app)."""
    return {"metrics": guardrail_metrics.snapshot()}


# --------------------------------------------------------------------------- frontend estático (SPA)
# En el contenedor Docker, FastAPI sirve el build de React en /app/static (mismo origen que /api).
# En desarrollo local no existe `static/` y el frontend corre aparte en Vite (localhost:5174).

_static_dir = settings.static_dir
if _static_dir.is_dir():
    _assets_dir = _static_dir / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=_assets_dir), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str) -> Response:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="No encontrado")
        candidate = (_static_dir / full_path).resolve()
        try:
            candidate.relative_to(_static_dir.resolve())
        except ValueError:
            raise HTTPException(status_code=404, detail="No encontrado") from None
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(_static_dir / "index.html")
