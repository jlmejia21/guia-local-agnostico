"""Agente agnóstico de proveedor con LangGraph (Paso 3: LLM en streaming).

El grafo es un `StateGraph` de LangGraph:

    START ──► agent ──► END

- El estado (`MessagesState`) es una lista de mensajes.
- El nodo `agent` llama al modelo (ChatOpenAI) apuntando a cualquier API
  compatible con OpenAI: Ollama, OpenRouter, vLLM, Groq, DeepSeek…
- `graph.stream(..., stream_mode="messages")` emite los tokens del modelo según
  se generan; el backend los reenvía por SSE y los guarda en PostgreSQL.

En el Paso 4 el grafo crecerá con una tool node y aristas condicionales:

    START ──► agent ──(¿tool calls?)──► tools ──► agent ──► END
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from typing import Any

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, MessagesState, StateGraph
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .models import Message

logger = logging.getLogger("guia-local.agent")

# Prompt de sistema de este paso. En el Paso 4/5 se ampliará con las tools y el
# contrato del bloque `itinerario`.
SYSTEM_PROMPT = (
    "Eres Guía Local, un guía de viaje experto en Lima, Perú. Conoces el Centro "
    "Histórico, Barranco, Miraflores, Surquillo y los rincones que enamoran a quien "
    "visita la ciudad. Hablas como un amigo limeño culto y relajado: cercano, concreto "
    "y sin exagerar. Responde siempre en español. Si no sabes algo con certeza, dilo "
    "con claridad y no lo inventes. Solo respondes sobre Lima y viajar a Lima."
)


class AgentError(RuntimeError):
    """Error controlado del agente (configuración, cuota, red…)."""


def provider_name(base_url: str) -> str:
    low = base_url.lower()
    if "openrouter.ai" in low:
        return "OpenRouter"
    if "deepseek.com" in low:
        return "DeepSeek"
    if "ollama" in low or ":11434" in low:
        return "Ollama"
    if "localhost" in low or "127.0.0.1" in low:
        return "API local compatible con OpenAI"
    return "API compatible con OpenAI"


# --------------------------------------------------------------------------- modelo


def _build_model() -> ChatOpenAI:
    if not settings.llm_base_url or not settings.llm_model:
        raise AgentError(
            "Falta configurar el modelo en backend/.env (LLM_BASE_URL y LLM_MODEL)."
        )
    if "openrouter.ai" in settings.llm_base_url and not settings.llm_api_key:
        raise AgentError("Falta LLM_API_KEY para OpenRouter en backend/.env.")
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


def _call_model(state: MessagesState, model: ChatOpenAI) -> dict[str, Any]:
    """Nodo `agent`: manda los mensajes al modelo y añade su respuesta al estado."""
    response = model.invoke(state["messages"])
    return {"messages": [response]}


def build_graph(model: ChatOpenAI):
    """Construye y compila el grafo del agente.

    Paso 3: un solo nodo (agent). En el Paso 4 se añade el nodo `tools` y la
    arista condicional `tools_condition`.
    """
    workflow = StateGraph(MessagesState)
    workflow.add_node("agent", lambda state: _call_model(state, model))
    workflow.add_edge(START, "agent")
    workflow.add_edge("agent", END)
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


def _system_message() -> SystemMessage:
    return SystemMessage(content=SYSTEM_PROMPT)


# --------------------------------------------------------------------------- streaming


def stream_chat(db: Session, conversation_id) -> Iterator[dict[str, Any]]:
    """Ejecuta el grafo en streaming y emite eventos para el backend:

    - {"type": "token", "value": "..."}       un trozo de texto del modelo
    - {"type": "response_id", "value": "..."} id de la respuesta (si el modelo lo da)
    """
    try:
        model = _build_model()
        graph = build_graph(model)
    except AgentError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise AgentError(f"No pude inicializar el agente: {exc}") from exc

    initial_messages = [_system_message(), *history_messages(db, conversation_id)]

    response_id: str | None = None
    try:
        # stream_mode="messages" emite (chunk, metadata) de cada token del LLM
        for chunk, metadata in graph.stream(
            {"messages": initial_messages},
            stream_mode="messages",
        ):
            if metadata.get("langgraph_node") != "agent":
                continue
            if getattr(chunk, "id", None) and not response_id:
                response_id = str(chunk.id)
            text = _chunk_text(chunk)
            if text:
                yield {"type": "token", "value": text}
    except Exception as exc:  # noqa: BLE001
        raise AgentError(f"Se cortó la respuesta del LLM: {exc}") from exc

    if response_id:
        yield {"type": "response_id", "value": response_id}


# --------------------------------------------------------------------------- ficha del agente


def get_agent_info() -> dict[str, Any]:
    """Ficha del agente para la página /agente del frontend."""
    return {
        "name": settings.agent_name,
        "version": "0.3",
        "kind": "langgraph",
        "model": settings.llm_model,
        "provider": provider_name(settings.llm_base_url),
        "modelBaseUrl": settings.llm_base_url,
        "instructions": SYSTEM_PROMPT,
        "tools": [],
        "description": (
            "Agente Guía Local con LangGraph: grafo StateGraph (agent) sobre un modelo "
            "compatible con OpenAI. Las tools file_search y web_search llegan en el Paso 4."
        ),
    }
