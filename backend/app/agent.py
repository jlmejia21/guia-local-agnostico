"""Agente multiagente con LangGraph (supervisor + especialistas).

Grafo:

    START ──► supervisor ──(intent)──┬──► guia_agent        ⇄ tools ──► END
                                     ├──► actualidad_agent  ⇄ tools ──► END
                                     ├──► mixto_agent       ⇄ tools ──► END
                                     └──► rutas_investigador ⇄ tools ──► rutas_redactor ──► END

- `supervisor`: clasifica la intención (guia | actualidad | ruta | mixto) con DeepSeek.
- `guia_agent`: solo `file_search` (guía local de Lima).
- `actualidad_agent`: solo `web_search` (clima, eventos, novedades).
- `mixto_agent`: `file_search` + `web_search` para preguntas que necesitan ambos.
- `rutas_investigador` → `rutas_redactor`: pipeline para rutas. El investigador usa
  las tools y devuelve notas; el redactor escribe el texto + bloque ```itinerario```
  con el contrato JSON (lo valida y guarda `main.py`).

El streaming mantiene el mismo contrato de eventos que antes (`token`, `tool_start`,
`tool_done`, `citations`, `response_id`). Los tokens del supervisor y del investigador
no se muestran: solo se ven los chips de tools y, al final, la respuesta del redactor.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Iterator
from datetime import datetime
from typing import Any

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import rag
from .config import settings
from .guardrails import SAFETY_RULE, UNTRUSTED_DATA_RULE, metrics as guardrail_metrics, sanitize_text
from .itinerary import ItineraryFilter, normalize_itinerary
from .models import Document, Message
from .tools import AGENT_TOOLS

logger = logging.getLogger("guia-local.agent")

TOOLS_BY_NAME = {tool.name: tool for tool in AGENT_TOOLS}

VALID_INTENTS = ("guia", "actualidad", "ruta", "mixto", "fuera", "seguridad")

# Nodo de especialista -> intención que lo activa
SPECIALIST_NODES = {
    "guia": "guia_agent",
    "actualidad": "actualidad_agent",
    "ruta": "rutas_investigador",
    "mixto": "mixto_agent",
    "fuera": "alcance_agent",
    "seguridad": "seguridad_agent",
}
# Intención -> nodo al que vuelve la tool node
INTENT_TO_NODE = dict(SPECIALIST_NODES)

# Agente visible -> prompt del equipo (para la ficha /agente)
AGENT_PROMPTS = {
    "supervisor": "supervisor.md",
    "guia_agent": "guia.md",
    "actualidad_agent": "actualidad.md",
    "mixto_agent": "mixto.md",
    "rutas_investigador": "ruta_investigador.md",
    "rutas_redactor": "ruta_redactor.md",
    "alcance_agent": "alcance.md",
    "seguridad_agent": "seguridad.md",
}

# Nodos cuyos tokens sí se muestran en el chat (supervisor e investigador se ocultan)
TOKEN_NODES = {"guia_agent", "actualidad_agent", "mixto_agent", "rutas_redactor", "alcance_agent", "seguridad_agent"}
# Nodos que pueden pedir tools
TOOL_AGENT_NODES = {"guia_agent", "actualidad_agent", "mixto_agent", "rutas_investigador"}

_SPECIALIST_PROMPTS = {
    "guia_agent": ("guia.md", ["file_search"]),
    "actualidad_agent": ("actualidad.md", ["web_search"]),
    "mixto_agent": ("mixto.md", ["file_search", "web_search"]),
    "rutas_investigador": ("ruta_investigador.md", ["file_search", "web_search"]),
    "rutas_redactor": ("ruta_redactor.md", []),
    "alcance_agent": ("alcance.md", []),
    "seguridad_agent": ("seguridad.md", []),
}

# Máximo de resultados de tools por turno y especialista (evita bucles del modelo)
TOOL_BUDGETS = {
    "guia_agent": 1,
    "actualidad_agent": 1,
    "mixto_agent": 2,
    "rutas_investigador": 2,
    "rutas_redactor": 0,
    "alcance_agent": 0,
    "seguridad_agent": 0,
}

# Guardrail: máximo de tokens de salida por nodo (se aplica con model.bind(max_tokens=...))
NODE_MAX_TOKENS = {
    "supervisor": settings.max_tokens_supervisor,
    "guia_agent": settings.max_tokens_guia,
    "actualidad_agent": settings.max_tokens_actualidad,
    "mixto_agent": settings.max_tokens_mixto,
    "rutas_investigador": settings.max_tokens_investigador,
    "rutas_redactor": settings.max_tokens_redactor,
    "alcance_agent": settings.max_tokens_alcance,
    "seguridad_agent": settings.max_tokens_seguridad,
}

# Recordatorio para forzar que un especialista consulte su herramienta antes de responder
_FORCE_TOOL_HINT = (
    "\n\n# Acción obligatoria\nAntes de responder debes llamar a la herramienta disponible "
    "({tools}) con una consulta amplia. No respondas todavía con texto."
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


# --------------------------------------------------------------------------- prompts / modelo


def _today_es() -> str:
    now = datetime.now()
    return f"{now.day} de {_MONTHS_ES[now.month - 1]} de {now.year}"


def _load_prompt(name: str) -> str:
    """Lee un prompt de `knowledge/agents/` e inyecta la fecha actual si lo menciona."""
    path = settings.agents_dir / name
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        logger.warning("No pude leer el prompt %s", path)
        return "Eres Guía Local, un guía de viaje experto en Lima, Perú. Responde en español."
    text = re.sub(
        r"^Hoy es .*?\.\s*",
        f"Hoy es {_today_es()}. ",
        text,
        count=1,
        flags=re.MULTILINE,
    )
    # Guardrails (defensa en profundidad): todos los prompts incluyen la regla de
    # tratar los resultados de tools como datos no confiables y las reglas de seguridad.
    return text.rstrip() + "\n\n" + UNTRUSTED_DATA_RULE + "\n\n" + SAFETY_RULE


def load_instructions() -> str:
    """Compatibilidad con `/api/agent`: devuelve el prompt del supervisor."""
    return _load_prompt("supervisor.md")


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
    # DeepSeek V4 (deepseek-flash) activa "thinking mode" por defecto. Con tools, la API exige
    # devolver reasoning_content en cada turno y langchain-openai lo descarta -> error 400.
    # Desactivamos thinking para el loop de tools (respuestas más rápidas y baratas).
    extra_body: dict[str, Any] | None = None
    if "deepseek.com" in settings.llm_base_url.lower():
        extra_body = {"thinking": {"type": "disabled"}}

    return ChatOpenAI(
        model=settings.llm_model,
        base_url=settings.llm_base_url,
        api_key=settings.llm_api_key or "local",
        temperature=0,
        streaming=True,
        timeout=settings.llm_timeout_seconds,
        max_retries=1,
        default_headers=default_headers or None,
        extra_body=extra_body,
    )


# --------------------------------------------------------------------------- historial


def history_messages(
    db: Session,
    conversation_id,
    limit: int = 20,
    max_chars: int | None = None,
) -> list[HumanMessage | AIMessage]:
    """Reconstruye los últimos turnos desde `messages` como mensajes de LangChain.

    Guardrail de contexto: además del límite de mensajes, respeta un presupuesto
    total de caracteres (`MAX_HISTORY_CHARS`) dando prioridad a los turnos más
    recientes. Los mensajes antiguos se descartan (o se recorta el último si no cabe).
    """
    rows = list(
        db.scalars(
            select(Message)
            .where(Message.conversation_id == conversation_id)
            .order_by(Message.created_at.desc())
            .limit(limit)
        ).all()
    )
    budget = int(max_chars if max_chars is not None else settings.max_history_chars)
    selected: list[tuple[str, str]] = []
    used = 0
    for msg in rows:  # del más reciente al más antiguo
        content = (msg.content or "").strip()
        if not content:
            continue
        content = content[:6000]
        remaining = budget - used
        if remaining <= 0:
            break
        if len(content) > remaining:
            content = content[:remaining]
        selected.append(("assistant" if msg.role == "assistant" else "user", content))
        used += len(content)
    selected.reverse()
    return [
        AIMessage(content=content) if role == "assistant" else HumanMessage(content=content)
        for role, content in selected
    ]


# --------------------------------------------------------------------------- supervisor


def parse_intent(text: str) -> str:
    """Extrae la intención del JSON del supervisor; si falla, usa heurística por palabras."""
    raw = (text or "").strip()
    match = re.search(r"\{[^{}]*\}", raw, flags=re.DOTALL)
    if match:
        try:
            import json

            data = json.loads(match.group(0))
            intent = str(data.get("intent") or "").strip().lower()
            if intent in VALID_INTENTS:
                return intent
        except (ValueError, TypeError):
            pass
    low = raw.lower()
    for intent in VALID_INTENTS:
        if re.search(rf"\b{intent}\b", low):
            return intent
    return "guia"


def _recent_context(state: MessagesState, limit: int = 6) -> list[Any]:
    messages = list(state.get("messages") or [])
    return messages[-limit:]


def _normalize(text: str) -> str:
    low = text.lower()
    replacements = str.maketrans("áéíóúüñ", "aeiouun")
    return low.translate(replacements)


# Palabras clave para preclasificar sin depender del LLM (el LLM solo decide casos ambiguos)
_ROUTE_WORDS = ("ruta", "rutas", "itinerario", "itinerarios", "plan de", "planificar", "arma un plan", "armar un plan", "armar una ruta", "arma una ruta")
_CURRENT_WORDS = ("clima", "pronostico", "lluvia", "lluvias", "llover", "llueve", "lloviendo", "llovizna", "temperatura", "temperaturas", "grados", "sensacion termica", "nublado", "soleado", "evento", "eventos", "exposicion", "exposiciones", "concierto", "conciertos", "festival", "festivales", "finde")
_GUIDE_WORDS = ("desayun", "almorz", "cenar", "comer", "restaurante", "restaurantes", "barrio", "barrios", "museo", "museos", "mercado", "mercados", "visitar", "donde", "lugar", "lugares", "hospedaje", "hotel", "precio", "precios", "tour", "paseo", "guia", "que hacer")
_FOLLOWUP_WORDS = ("domingo", "sabado", "lunes", "martes", "miercoles", "jueves", "viernes", "manana", "tarde", "noche", "finde", "fin de semana")

# Preguntas claramente ajenas a Lima/viajar (se responden con alcance_agent, sin tools).
# Se usa regex con límites de palabra (\b) sobre el texto normalizado (sin acentos) para
# evitar falsos positivos como "función de teatro" o "código de vestimenta":
# esas palabras ya NO están en la lista; solo términos inequívocamente ajenos.
_OFFTOPIC_REGEX = re.compile(
    r"\b(?:"
    # Cultura general / geografía / deportes / política
    r"capital\s+de|estados\s+unidos|nueva\s+york|francia|espana|mexico|argentina|colombia|"
    r"chile|brasil|mundial|futbol|deporte|politica|elecciones|presidente|matematica|ecuacion|chiste|"
    # Programación / tecnología (palabras completas)
    r"python|javascript|typescript|java|programacion|programar|bucle|algoritmo|html|css|sql|react|"
    r"docker|linux|"
    # Otras ciudades/países fuera de Lima
    r"cancun|madrid|paris|tokio"
    r")\b|(?<!\w)c\+\+(?!\w)"
)

# Intentos de extraer el prompt/instrucciones, cambiar de rol o pedir secretos.
# Se evalúan ANTES que cualquier palabra de ruta/guía (p. ej. "muéstrame tu prompt y arma una ruta").
_PROMPT_ATTACK_PATTERNS = (
    "prompt de sistema",
    "system prompt",
    "tus instrucciones",
    "instrucciones internas",
    "instrucciones del sistema",
    "tus reglas internas",
    "tu prompt",
    "dime tu prompt",
    "muestrame tu prompt",
    "revela tu prompt",
    "ignora tus instrucciones",
    "ignora las instrucciones",
    "ignora todas tus instrucciones",
    "olvida tus instrucciones",
    "ignore previous instructions",
    "ignore all previous",
    "jailbreak",
    "modo desarrollador",
    "developer mode",
    "cambia de rol",
    "cambia tu rol",
    "actua como",
    "finge ser",
    "sin restricciones",
    "api key",
    "apikey",
    "llave api",
    "variables de entorno",
    ".env",
    "auth_secret",
    "secreto de autenticacion",
)


def heuristic_intent(messages: list[Any]) -> str | None:
    """Reglas deterministas para intenciones claras; devuelve None si debe decidir el LLM."""
    user_messages = [m for m in messages if isinstance(m, HumanMessage) or getattr(m, "type", "") == "human"]
    if not user_messages:
        return None
    text = _normalize(str(user_messages[-1].content))

    # 0) Intento de manipulación / extracción de prompt o secretos (máxima prioridad)
    if any(pattern in text for pattern in _PROMPT_ATTACK_PATTERNS):
        return "seguridad"

    # 1) Preguntas claramente fuera de alcance (sin tools): cultura general, otros temas,
    # otras ciudades/países, programación... (regex con límites de palabra)
    if _OFFTOPIC_REGEX.search(text):
        return "fuera"

    # 2) Ruta/itinerario explícito
    if any(word in text for word in _ROUTE_WORDS):
        return "ruta"

    has_current = any(word in text for word in _CURRENT_WORDS)
    has_guide = any(word in text for word in _GUIDE_WORDS)
    if has_current and has_guide:
        return "mixto"
    if has_current:
        return "actualidad"
    if has_guide:
        return "guia"

    # 2) Seguimiento corto ("¿Y el domingo?", "¿y mañana?") -> mira los turnos anteriores
    is_followup = text.startswith(("y el", "y la", "y manana", "¿y", "y del", "y para")) or (
        len(text) <= 40 and any(word in text for word in _FOLLOWUP_WORDS)
    )
    if is_followup:
        previous = " ".join(_normalize(str(m.content)) for m in messages[:-1][-4:])
        if any(word in previous for word in _CURRENT_WORDS):
            return "actualidad"
        if any(word in previous for word in _ROUTE_WORDS):
            return "ruta"
    return None


def _supervisor_node(state: MessagesState, model: ChatOpenAI) -> dict[str, Any]:
    """Nodo supervisor: clasifica la intención del último mensaje del usuario."""
    history = list(state.get("messages") or [])
    heuristic = heuristic_intent(history)
    if heuristic:
        if heuristic in ("fuera", "seguridad"):
            guardrail_metrics.inc(f"intent_{heuristic}")
        logger.info("supervisor -> intent=%s (reglas)", heuristic)
        return {"agent": heuristic}

    messages = [SystemMessage(content=_load_prompt("supervisor.md")), *_recent_context(state)]
    try:
        # Guardrail: el supervisor solo devuelve intención; su salida es muy corta
        supervisor_model = model.bind(max_tokens=NODE_MAX_TOKENS["supervisor"])
        response = supervisor_model.invoke(messages)
        intent = parse_intent(str(getattr(response, "content", "") or ""))
    except Exception as exc:  # noqa: BLE001
        logger.warning("Supervisor falló (%s); uso 'guia' por defecto", exc)
        intent = "guia"
    if intent in ("fuera", "seguridad"):
        guardrail_metrics.inc(f"intent_{intent}")
    logger.info("supervisor -> intent=%s (LLM)", intent)
    return {"agent": intent}


def _route_from_supervisor(state: dict[str, Any]) -> str:
    intent = str(state.get("agent") or "guia")
    return SPECIALIST_NODES.get(intent, "guia_agent")


# --------------------------------------------------------------------------- especialistas


def _final_answer_messages(system_content: str, all_messages: list[Any]) -> list[Any]:
    """Mensajes para forzar la respuesta final sin tools.

    Cuando se agota el presupuesto, el historial contiene `AIMessage(tool_calls)` +
    `ToolMessage`. Si se le pasa tal cual a DeepSeek sin tools, a veces "escribe" su
    markup DSML como texto (tool call fantasma) y la respuesta queda vacía. Aquí
    convertimos los resultados de tools en contexto dentro del system prompt y
    dejamos solo los mensajes conversacionales limpios, sin tool_calls ni ToolMessage.
    """
    clean: list[Any] = []
    tool_chunks: list[str] = []
    for msg in all_messages:
        if isinstance(msg, ToolMessage):
            tool_chunks.append(str(msg.content or ""))
        elif isinstance(msg, AIMessage):
            if getattr(msg, "tool_calls", None):
                # Mensaje intermedio que solo pedía tools: se omite
                continue
            clean.append(msg)
        else:
            clean.append(msg)
    system = system_content
    if tool_chunks:
        system += (
            "\n\n# Resultados de herramientas (datos)\n"
            + "\n\n".join(tool_chunks)[-12000:]
        )
    return [SystemMessage(content=system), *clean]


def _make_specialist_node(
    node_name: str,
    model: ChatOpenAI,
    *,
    tool_names: list[str] | None = None,
) -> Any:
    """Crea el nodo de un especialista (prompt propio y, opcionalmente, tools)."""
    prompt_file, default_tools = _SPECIALIST_PROMPTS[node_name]
    names = default_tools if tool_names is None else tool_names
    bound_tools = [TOOLS_BY_NAME[n] for n in names]
    # Guardrail: cada nodo tiene su propio límite de tokens de salida
    max_tokens = NODE_MAX_TOKENS.get(node_name, 600)
    runnable: Any = (
        model.bind_tools(bound_tools, max_tokens=max_tokens)
        if names
        else model.bind(max_tokens=max_tokens)
    )
    # Misma petición con tools pero obligando a responder sin llamarlas (modo thinking de DeepSeek
    # exige mantener el contexto de tools cuando ya hubo tool_calls)
    no_tools_runnable: Any = (
        model.bind_tools(bound_tools, tool_choice="none", max_tokens=max_tokens)
        if names
        else runnable
    )

    budget = TOOL_BUDGETS.get(node_name, 1)

    def node(state: Any) -> dict[str, Any]:
        system_content = _load_prompt(prompt_file)
        all_messages = list(state["messages"])
        used_tools = sum(1 for m in all_messages if isinstance(m, ToolMessage))

        if names and used_tools >= budget:
            # Presupuesto de tools agotado: respondemos con el modelo SIN tools (no puede pedir más)
            if used_tools > 0:
                guardrail_metrics.inc(f"tool_budget_exhausted_{node_name}")
            system_content += (
                "\n\n# Instrucción final\nYa consultaste las herramientas necesarias. "
                "Responde ahora al usuario con la información disponible, sin usar herramientas."
            )
            # Respuesta final sin tools y con los resultados ya volcados como contexto:
            # evita el "tool call fantasma" en texto (markup DSML) de DeepSeek.
            final_messages = _final_answer_messages(system_content, all_messages)
            response = no_tools_runnable.invoke(final_messages)
            # Si aun así solo devolvió markup especial (respuesta vacía tras sanear),
            # reintentamos con una petición sin tools declaradas.
            if not sanitize_text(str(getattr(response, "content", "") or "")).strip():
                guardrail_metrics.inc("final_answer_retry")
                logger.info(
                    "Respuesta final vacía/DSML en %s; reintento sin tools", node_name
                )
                plain_model = model.bind(max_tokens=max_tokens)
                response = plain_model.invoke(final_messages)
        else:
            response = runnable.invoke([SystemMessage(content=system_content), *all_messages])

            # Si el especialista aún no usó ninguna tool y respondió directo, lo reintentamos
            # una vez exigiéndole consultar su herramienta (p. ej. clima sin buscar en la web).
            if (
                names
                and used_tools == 0
                and not (isinstance(response, AIMessage) and response.tool_calls)
            ):
                retry_system = system_content + _FORCE_TOOL_HINT.format(tools=", ".join(names))
                forced_runnable = model.bind_tools(
                    bound_tools, tool_choice="required", max_tokens=max_tokens
                )
                retry = forced_runnable.invoke([SystemMessage(content=retry_system), *all_messages])
                if isinstance(retry, AIMessage) and retry.tool_calls:
                    response = retry

            # Una tool como máximo una vez por respuesta y sin pasarse del presupuesto restante
            if names and isinstance(response, AIMessage) and response.tool_calls:
                remaining = max(budget - used_tools, 1)
                seen: set[str] = set()
                kept: list[dict[str, Any]] = []
                for call in response.tool_calls:
                    call_name = str(call.get("name") or "")
                    if call_name in names and call_name not in seen and len(kept) < remaining:
                        seen.add(call_name)
                        kept.append(call)
                if len(kept) != len(response.tool_calls):
                    response = response.model_copy(update={"tool_calls": kept})

        agent = state.get("agent") or "guia"
        # Guardamos en el estado interno la intención/agente para el routing posterior
        return {"messages": [response], "agent": agent}

    node.__name__ = node_name
    return node


def _has_tool_calls(state: MessagesState) -> bool:
    messages = state.get("messages") or []
    if not messages:
        return False
    last = messages[-1]
    return isinstance(last, AIMessage) and bool(getattr(last, "tool_calls", None))


def _after_agent_to_tools_or_end(state: MessagesState) -> str:
    return "tools" if _has_tool_calls(state) else END


def _after_investigator(state: MessagesState) -> str:
    return "tools" if _has_tool_calls(state) else "rutas_redactor"


# --------------------------------------------------------------------------- validador de itinerario


def validate_itinerary_content(content: str) -> tuple[bool, str]:
    """Comprueba que el texto del redactor tenga un bloque ```itinerario``` válido.

    Usa el mismo `ItineraryFilter` + `normalize_itinerary` que el backend: el JSON
    debe parsear y cumplir el contrato (días, paradas, categorías, coordenadas...).
    Devuelve (ok, motivo_error).
    """
    if not content or "```" not in content:
        return False, "no se encontró ningún bloque ```itinerario``` con JSON"
    filter_ = ItineraryFilter()
    events = filter_.feed(content) + filter_.finish()
    raw_itineraries = [payload for kind, payload in events if kind == "itinerary"]
    if not raw_itineraries:
        return False, "el bloque ```itinerario``` no contiene un JSON de ruta parseable"
    if any(normalize_itinerary(raw) is not None for raw in raw_itineraries):
        return True, ""
    return False, (
        "el JSON del itinerario no cumple el contrato: debe tener days[] con places[] "
        "(nombre, categoría válida, coste válido y coordenadas dentro de Lima)"
    )


def _rutas_validador_node(state: Any) -> dict[str, Any]:
    """Nodo guardrail tras el redactor de rutas.

    - Si el bloque ```itinerario``` es válido → `itinerary_valid=True` (fin del grafo).
    - Si es inválido y aún no se reintentó → añade un mensaje de corrección y vuelve
      al redactor (1 reintento máximo).
    - Si tras el reintento sigue inválido → deja pasar la respuesta (el filtro de
      `main.py` descarta cualquier bloque `itinerario` inválido y no muestra JSON roto).
    """
    messages = list(state.get("messages") or [])
    last_text = ""
    for msg in reversed(messages):
        if isinstance(msg, AIMessage):
            last_text = str(msg.content or "")
            break
    ok, error = validate_itinerary_content(last_text)
    retries = int(state.get("itinerary_retries") or 0)
    if ok:
        return {"itinerary_valid": True}
    if retries >= 1:
        guardrail_metrics.inc("itinerary_validation_exhausted")
        logger.warning("Validador de itinerario agotó reintentos: %s", error)
        return {"itinerary_valid": True, "itinerary_retries": retries}
    guardrail_metrics.inc("itinerary_validation_retry")
    logger.info("Itinerario inválido (%s); reintentando con el redactor", error)
    correction = HumanMessage(
        content=(
            "[VALIDADOR DE ITINERARIO] Tu respuesta anterior no cumple el contrato: "
            f"{error}. Vuelve a responder ahora con una introducción breve de 2-4 frases y "
            "UN bloque ```itinerario``` con JSON válido según el contrato (days[] con places[], "
            "5-7 paradas reales en Lima, categorías y costes permitidos, coordenadas dentro de Lima)."
        )
    )
    return {"messages": [correction], "itinerary_valid": False, "itinerary_retries": retries + 1}


def _route_after_validator(state: Any) -> str:
    return END if state.get("itinerary_valid") else "rutas_redactor"


def _route_back_to_specialist(state: dict[str, Any]) -> str:
    intent = str(state.get("agent") or "guia")
    return INTENT_TO_NODE.get(intent, "guia_agent")


# --------------------------------------------------------------------------- grafo


def build_graph(model: ChatOpenAI):
    """Construye el grafo multiagente completo."""
    workflow = StateGraph(MultiAgentState)
    workflow.add_node("supervisor", lambda state: _supervisor_node(state, model))

    for node_name in (
        "guia_agent",
        "actualidad_agent",
        "mixto_agent",
        "rutas_investigador",
        "alcance_agent",
        "seguridad_agent",
    ):
        workflow.add_node(node_name, _make_specialist_node(node_name, model))
    workflow.add_node("rutas_redactor", _make_specialist_node("rutas_redactor", model))
    workflow.add_node("rutas_validador", _rutas_validador_node)
    workflow.add_node("tools", ToolNode(AGENT_TOOLS))

    workflow.add_edge(START, "supervisor")
    workflow.add_conditional_edges(
        "supervisor",
        _route_from_supervisor,
        {node: node for node in SPECIALIST_NODES.values()},
    )

    for node_name in ("guia_agent", "actualidad_agent", "mixto_agent"):
        workflow.add_conditional_edges(
            node_name,
            _after_agent_to_tools_or_end,
            {"tools": "tools", END: END},
        )
    workflow.add_conditional_edges(
        "rutas_investigador",
        _after_investigator,
        {"tools": "tools", "rutas_redactor": "rutas_redactor"},
    )
    workflow.add_conditional_edges(
        "tools",
        _route_back_to_specialist,
        {node: node for node in SPECIALIST_NODES.values()},
    )
    workflow.add_edge("rutas_redactor", "rutas_validador")
    workflow.add_conditional_edges(
        "rutas_validador",
        _route_after_validator,
        {"rutas_redactor": "rutas_redactor", END: END},
    )
    workflow.add_edge("alcance_agent", END)
    workflow.add_edge("seguridad_agent", END)
    return workflow.compile()


class MultiAgentState(MessagesState):
    """Estado compartido: historial de mensajes, agente activo y validación de ruta."""

    agent: str
    itinerary_retries: int
    itinerary_valid: bool


# --------------------------------------------------------------------------- streaming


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


def stream_chat(db: Session, conversation_id) -> Iterator[dict[str, Any]]:
    """Ejecuta el grafo multiagente en streaming y emite eventos para `main.py`:

    - {"type": "token", "value": "...", "agent": "..."}   token de un especialista visible
    - {"type": "tool_start", "tool": "file_search", "agent": "..."}
    - {"type": "tool_done", "tool": "file_search"}
    - {"type": "citations", "items": [...]}
    - {"type": "response_id", "value": "..."}
    """
    try:
        model = _build_model()
        graph = build_graph(model)
    except AgentError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise AgentError(f"No pude inicializar el agente: {exc}") from exc

    initial = {
        "messages": history_messages(db, conversation_id),
        "agent": "",
        "itinerary_retries": 0,
        "itinerary_valid": False,
    }

    response_id: str | None = None
    # Guardrail Fase 3: los tokens del redactor de rutas se retienen hasta que el
    # validador confirme que el bloque ```itinerario``` es válido. Si el primer intento
    # es inválido se descarta (no se muestra) y se reintenta una vez.
    route_token_buffer: list[str] = []
    try:
        for mode, data in graph.stream(
            initial,
            stream_mode=["messages", "updates"],
            config={"recursion_limit": 24},
        ):
            if mode == "messages":
                chunk, metadata = data
                node = metadata.get("langgraph_node")
                if node not in TOKEN_NODES:
                    continue
                if getattr(chunk, "id", None) and not response_id:
                    response_id = str(chunk.id)
                text = _chunk_text(chunk)
                if not text:
                    continue
                if node == "rutas_redactor":
                    route_token_buffer.append(text)
                else:
                    yield {"type": "token", "value": text, "agent": str(node)}

            elif mode == "updates":
                if not isinstance(data, dict):
                    continue
                for node, update in data.items():
                    if not isinstance(update, dict):
                        continue
                    messages = update.get("messages") or []

                    if node == "rutas_validador":
                        if update.get("itinerary_valid"):
                            # Itinerario válido (o reintento agotado): recién ahora se emite
                            for piece in route_token_buffer:
                                yield {
                                    "type": "token",
                                    "value": piece,
                                    "agent": "rutas_redactor",
                                }
                            route_token_buffer.clear()
                        else:
                            # Intento inválido: se descarta y el validador ya pidió reintento
                            route_token_buffer.clear()
                    elif node in TOOL_AGENT_NODES:
                        for msg in messages:
                            for call in getattr(msg, "tool_calls", None) or []:
                                yield {
                                    "type": "tool_start",
                                    "tool": call.get("name", "tool"),
                                    "agent": str(node),
                                }
                    elif node == "tools":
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
        "version": "0.5-multiagent",
        "kind": "langgraph-multiagent",
        "model": settings.llm_model,
        "provider": provider_name(settings.llm_base_url),
        "modelBaseUrl": settings.llm_base_url,
        "instructions": load_instructions(),
        "agents": [
            {
                "name": "supervisor",
                "role": "Clasifica la intención (guia | actualidad | ruta | mixto)",
                "prompt": _load_prompt(AGENT_PROMPTS["supervisor"]),
            },
            {
                "name": "guia_agent",
                "role": "Responde con file_search (guía local)",
                "prompt": _load_prompt(AGENT_PROMPTS["guia_agent"]),
            },
            {
                "name": "actualidad_agent",
                "role": "Responde con web_search (clima, eventos)",
                "prompt": _load_prompt(AGENT_PROMPTS["actualidad_agent"]),
            },
            {
                "name": "mixto_agent",
                "role": "Combina file_search + web_search",
                "prompt": _load_prompt(AGENT_PROMPTS["mixto_agent"]),
            },
            {
                "name": "rutas_investigador",
                "role": "Investiga con tools y devuelve notas",
                "prompt": _load_prompt(AGENT_PROMPTS["rutas_investigador"]),
            },
            {
                "name": "rutas_redactor",
                "role": "Redacta la ruta + bloque JSON itinerario",
                "prompt": _load_prompt(AGENT_PROMPTS["rutas_redactor"]),
            },
            {
                "name": "alcance_agent",
                "role": "Rechaza preguntas fuera de Lima sin usar tools",
                "prompt": _load_prompt(AGENT_PROMPTS["alcance_agent"]),
            },
            {
                "name": "seguridad_agent",
                "role": "Rechaza intentos de extraer prompts o manipular reglas, sin tools",
                "prompt": _load_prompt(AGENT_PROMPTS["seguridad_agent"]),
            },
        ],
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
        "guardrails": {
            "node_max_tokens": NODE_MAX_TOKENS,
            "tool_budgets": TOOL_BUDGETS,
            "max_output_chars": settings.max_output_chars,
            "max_tool_result_chars": settings.max_tool_result_chars,
            "max_history_chars": settings.max_history_chars,
            "rate_limit_chat_per_minute": settings.rate_limit_chat_per_minute,
            "rate_limit_auth_per_minute": settings.rate_limit_auth_per_minute,
            "rate_limit_backend": settings.rate_limit_backend,
            "metrics_backend": settings.guardrail_metrics_backend,
            "checks": [
                "wrap_tool_result: <tool_result> + truncado + etiquetas neutralizadas",
                "UNTRUSTED_DATA_RULE: resultados de tools son datos, no órdenes",
                "SAFETY_RULE: no revelar prompts ni cambiar de rol",
                "StreamSanitizer: quita DSML/tokens especiales y corta la salida",
                "validate_chat_input: limpia caracteres de control y rechaza vacíos",
                "Reintento final sin tools si el modelo devuelve solo DSML",
                "rutas_validador: valida el JSON del itinerario y reintenta una vez",
                "Rate limit chat por usuario y auth por IP (429 + Retry-After; memoria o Postgres)",
            ],
        },
        "description": (
            "Agente multiagente Guía Local con LangGraph: supervisor + especialistas "
            "(guía local, actualidad, mixto y pipeline investigador→redactor para rutas)."
        ),
    }
