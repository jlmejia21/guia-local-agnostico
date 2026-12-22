"""Agente agnóstico de proveedor con LangGraph (Paso 4: tools).

Grafo:

    START ──► agent ──(tools_condition)──► tools ──► agent ──► END
                  │
                  └──(sin tool calls)──► END

- Nodo `agent`: ChatOpenAI con las tools bindeadas (cualquier API compatible con OpenAI:
  DeepSeek, Ollama, OpenRouter, vLLM…).
- Nodo `tools`: ToolNode de LangGraph que ejecuta `file_search` (RAG local en pgvector)
  y `web_search` (SearXNG self-hosted).
- `graph.stream(..., stream_mode=["messages", "updates"])`:
  - `messages`  → tokens del LLM según se generan
  - `updates`   → mensajes de cada nodo (para emitir tool_start / tool_done y las citas)
"""

from __future__ import annotations

import logging
import re
from collections.abc import Iterator
from datetime import datetime
from typing import Any

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import rag
from .config import settings
from .models import Document, Message
from .tools import AGENT_TOOLS

logger = logging.getLogger("guia-local.agent")

_FALLBACK_INSTRUCTIONS = (
    "Eres Guía Local, un guía de viaje experto en Lima, Perú. Responde en español, "
    "cercano y directo. Usa file_search para la guía local y web_search para datos actuales."
)

_MONTHS_ES = (
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)


class AgentError(RuntimeError):
    """Error controlado del agente (configuración, cuota, red…)."""


def provider_name(base_url: str) -> str:
    low = base_url.lower()
    if "deepseek.com" in low:
        return "DeepSeek"
    if "openrouter.ai" in low:
        return "OpenRouter"
    if "ollama" in low or ":11434" in low:
        return "Ollama"
    if "localhost" in low or "127.0.0.1" in low:
        return "API local compatible con OpenAI"
    return "API compatible con OpenAI"


# --------------------------------------------------------------------------- instrucciones


def _today_es() -> str:
    now = datetime.now()
    return f"{now.day} de {_MONTHS_ES[now.month - 1]} de {now.year}"


def load_instructions() -> str:
    """Lee `knowledge/instructions.md` e inyecta la fecha actual."""
    try:
        text = settings.instructions_path.read_text(encoding="utf-8")
    except OSError:
        logger.warning("No pude leer %s; uso instrucciones mínimas", settings.instructions_path)
        text = _FALLBACK_INSTRUCTIONS

    today = _today_es()
    text, replaced = re.subn(
        r"^Hoy es .*?\.\s*",
        f"Hoy es {today}. ",
        text,
        count=1,
        flags=re.MULTILINE,
    )
    if not replaced:
        text = f"# Fecha actual\nHoy es {today}.\n\n{text}"
    return text


# --------------------------------------------------------------------------- modelo


def _build_model() -> ChatOpenAI:
    if not settings.llm_base_url or not settings.llm_model:
        raise AgentError("Falta configurar el modelo en backend/.env (LLM_BASE_URL y LLM_MODEL).")
    if "openrouter.ai" in settings.llm_base_url and not settings.llm_api_key:
        raise AgentError("Falta LLM_API_KEY para OpenRouter en backend/.env.")
    if "deepseek.com" in settings.llm_base_url and not settings.llm_api_key:
        raise AgentError("Falta LLM_API_KEY para DeepSeek en backend/.env.")
    if settings.is_default_auth_secret:
        logger.warning("AUTH_SECRET usa el valor por defecto; cámbialo en producción.")

    default_headers: dict[str, str] = {}
    if "openrouter.ai" in settings.llm_base_url:
        default_headers = {
            "HTTP-Referer": settings.llm_app_url,
            "X-Title": settings.llm_app_name,
        }
    return ChatOpenAI(
        model=settings.llm_model,
        base_url=settings.llm_base_url,
        api_key=settings.llm_api_key or "local",
        temperature=0,
        streaming=True,
        timeout=settings.llm_timeout_seconds,
        max_retries=1,
        default_headers=default_headers or None,
    )


# --------------------------------------------------------------------------- historial


def history_messages(db: Session, conversation_id, limit: int = 20) -> list[HumanMessage | AIMessage]:
    """Reconstruye los últimos turnos desde `messages` como mensajes de LangChain."""
    rows = list(
        db.scalars(
            select(Message)
            .where(Message.conversation_id == conversation_id)
            .order_by(Message.created_at.desc())
            .limit(limit)
        ).all()
    )
    rows.reverse()
    out: list[HumanMessage | AIMessage] = []
    for msg in rows:
        content = (msg.content or "").strip()
        if not content:
            continue
        if msg.role == "assistant":
            out.append(AIMessage(content=content[:6000]))
        else:
            out.append(HumanMessage(content=content[:6000]))
    return out


# --------------------------------------------------------------------------- grafo LangGraph


def _call_model(state: MessagesState, model_with_tools: Any) -> dict[str, Any]:
    """Nodo `agent`: manda los mensajes al modelo (con tools) y añade su respuesta."""
    response = model_with_tools.invoke(state["messages"])
    return {"messages": [response]}


def build_graph(model: ChatOpenAI):
    """Construye el grafo: START → agent ⇄ tools → END."""
    model_with_tools = model.bind_tools(AGENT_TOOLS)
    workflow = StateGraph(MessagesState)
    workflow.add_node("agent", lambda state: _call_model(state, model_with_tools))
    workflow.add_node("tools", ToolNode(AGENT_TOOLS))
    workflow.add_edge(START, "agent")
    workflow.add_conditional_edges(
        "agent",
        tools_condition,
        {"tools": "tools", END: END},
    )
    workflow.add_edge("tools", "agent")
    return workflow.compile()


def _chunk_text(chunk: Any) -> str:
    """Extrae texto de un AIMessageChunk (content puede ser str o lista de bloques)."""
    content = getattr(chunk, "content", None)
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict):
                text = block.get("text")
                if isinstance(text, str):
                    parts.append(text)
            else:
                text = getattr(block, "text", None)
                if isinstance(text, str):
                    parts.append(text)
        return "".join(parts)
    return ""


# --------------------------------------------------------------------------- streaming


def stream_chat(db: Session, conversation_id) -> Iterator[dict[str, Any]]:
    """Ejecuta el grafo con tools en streaming y emite eventos para el backend:

    - {"type": "token", "value": "..."}                 trozo de texto del modelo
    - {"type": "tool_start", "tool": "file_search"}     el modelo pidió una tool
    - {"type": "tool_done", "tool": "file_search"}      la tool terminó
    - {"type": "citations", "items": [...]}             fuentes devueltas por la tool
    - {"type": "response_id", "value": "..."}           id de la respuesta (si existe)
    """
    try:
        model = _build_model()
        graph = build_graph(model)
    except AgentError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise AgentError(f"No pude inicializar el agente: {exc}") from exc

    initial_messages = [
        SystemMessage(content=load_instructions()),
        *history_messages(db, conversation_id),
    ]

    response_id: str | None = None
    try:
        for mode, data in graph.stream(
            {"messages": initial_messages},
            stream_mode=["messages", "updates"],
            config={"recursion_limit": 12},
        ):
            if mode == "messages":
                chunk, metadata = data
                if metadata.get("langgraph_node") != "agent":
                    continue
                if getattr(chunk, "id", None) and not response_id:
                    response_id = str(chunk.id)
                text = _chunk_text(chunk)
                if text:
                    yield {"type": "token", "value": text}

            elif mode == "updates":
                if not isinstance(data, dict):
                    continue
                for node, update in data.items():
                    if not isinstance(update, dict):
                        continue
                    messages = update.get("messages") or []
                    if node == "agent":
                        # Si el modelo pidió tools, avisamos de cada una antes de ejecutarlas
                        for msg in messages:
                            for call in getattr(msg, "tool_calls", None) or []:
                                yield {"type": "tool_start", "tool": call.get("name", "tool")}
                    elif node == "tools":
                        # Las tools terminan: emitimos sus citas (artifact) y tool_done
                        for msg in messages:
                            artifact = getattr(msg, "artifact", None)
                            if isinstance(artifact, dict) and artifact.get("citations"):
                                yield {"type": "citations", "items": artifact["citations"]}
                            yield {"type": "tool_done", "tool": getattr(msg, "name", "tool")}
    except Exception as exc:  # noqa: BLE001
        raise AgentError(f"Se cortó la respuesta del LLM: {exc}") from exc

    if response_id:
        yield {"type": "response_id", "value": response_id}


# --------------------------------------------------------------------------- ficha del agente


def get_agent_info(db: Session) -> dict[str, Any]:
    """Ficha del agente para la página /agente del frontend."""
    docs = rag.list_documents(db)
    return {
        "name": settings.agent_name,
        "version": "0.4",
        "kind": "langgraph",
        "model": settings.llm_model,
        "provider": provider_name(settings.llm_base_url),
        "modelBaseUrl": settings.llm_base_url,
        "instructions": load_instructions(),
        "tools": [
            {
                "type": "file_search",
                "files": [
                    {"id": str(d.id), "filename": d.filename, "status": d.status}
                    for d in docs
                ],
            },
            {
                "type": "web_search",
                "provider": "SearXNG" if settings.searxng_url else "DuckDuckGo",
            },
        ],
        "description": (
            "Agente Guía Local con LangGraph: grafo agent ⇄ tools sobre un modelo "
            "compatible con OpenAI, RAG local con pgvector y búsqueda web self-hosted."
        ),
    }
