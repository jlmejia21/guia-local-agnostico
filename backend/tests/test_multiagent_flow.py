"""Tests de integración del grafo multiagente con un LLM falso (sin red ni DeepSeek).

Cubren los 4 caminos del supervisor (guia, actualidad, ruta, mixto), el pipeline
investigador → redactor, el presupuesto de tools y las citas (artifacts).
"""

from __future__ import annotations

import json
from typing import Any

from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

from app import agent, tools as app_tools

GUIDE_PROMPT_MARK = "Tienes SOLO la herramienta `file_search`"
WEATHER_PROMPT_MARK = "Tienes SOLO la herramienta `web_search`"
MIXED_PROMPT_MARK = "En esta respuesta combinas"
INVESTIGATOR_PROMPT_MARK = "Eres el investigador del equipo"
WRITER_PROMPT_MARK = "Recibes las notas de un investigador"

SAMPLE_ROUTE = {
    "id": "ruta-test",
    "title": "Ruta de prueba",
    "subtitle": "Un día por Lima",
    "budget": "≈ S/ 100",
    "tags": ["A pie"],
    "intro": "Intro.",
    "days": [
        {
            "day": 1,
            "title": "Día uno",
            "summary": "Resumen.",
            "places": [
                {
                    "name": "Mercado de Surquillo",
                    "category": "market",
                    "description": "Rico.",
                    "tip": "Ve temprano.",
                    "time": "08:30",
                    "duration": "45 min",
                    "cost": "$",
                    "lat": -12.1124,
                    "lng": -77.0231,
                }
            ],
        }
    ],
}


def _tool_call(name: str, call_id: str, **args: Any) -> dict[str, Any]:
    return {"name": name, "args": args, "id": call_id, "type": "tool_call"}


class ScriptedModel:
    """LLM falso: responde según el prompt de sistema y el nº de ToolMessages."""

    def __init__(self, intent: str) -> None:
        self.intent = intent
        self.calls: list[str] = []

    # ChatOpenAI.bind_tools(...) -> runnable con invoke(messages)
    def bind_tools(self, bound_tools: list[Any], tool_choice: str | None = None) -> "ScriptedModel":
        self.bound_tool_names = [getattr(t, "name", str(t)) for t in bound_tools]
        return self

    def invoke(self, messages: list[Any]) -> AIMessage:
        system = str(messages[0].content) if messages else ""
        tool_msgs = [m for m in messages if isinstance(m, ToolMessage)]

        if "Eres el supervisor" in system:
            self.calls.append("supervisor")
            return AIMessage(content=json.dumps({"intent": self.intent}))

        if GUIDE_PROMPT_MARK in system:
            self.calls.append("guia")
            if not tool_msgs:
                return AIMessage(
                    content="",
                    tool_calls=[_tool_call("file_search", "call_f1", query="desayuno centro")],
                )
            return AIMessage(content="Respuesta de guía local.")

        if WEATHER_PROMPT_MARK in system:
            self.calls.append("actualidad")
            if not tool_msgs:
                # Pide la misma tool dos veces en paralelo: el grafo debe dejar solo una
                return AIMessage(
                    content="",
                    tool_calls=[
                        _tool_call("web_search", "call_w1", query="clima lima sábado"),
                        _tool_call("web_search", "call_w2", query="clima lima domingo"),
                    ],
                )
            return AIMessage(content="Respuesta de actualidad.")

        if MIXED_PROMPT_MARK in system:
            self.calls.append("mixto")
            if not tool_msgs:
                return AIMessage(
                    content="",
                    tool_calls=[
                        _tool_call("file_search", "call_m1", query="desayuno miraflores"),
                        _tool_call("web_search", "call_m2", query="clima lima mañana"),
                    ],
                )
            return AIMessage(content="Respuesta mixta.")

        if INVESTIGATOR_PROMPT_MARK in system:
            self.calls.append("investigador")
            if not tool_msgs:
                return AIMessage(
                    content="",
                    tool_calls=[
                        _tool_call("file_search", "call_r1", query="ruta gastronómica"),
                        _tool_call("web_search", "call_r2", query="clima lima"),
                    ],
                )
            # Notas para el redactor (sin JSON ni bloque itinerario)
            return AIMessage(content="NOTAS: Surquillo, Miraflores y Barranco; 6 paradas.")

        if WRITER_PROMPT_MARK in system:
            self.calls.append("redactor")
            fenced = "```itinerario\n" + json.dumps(SAMPLE_ROUTE, ensure_ascii=False) + "\n```"
            return AIMessage(content="Intro práctica de la ruta.\n" + fenced)

        self.calls.append("desconocido")
        return AIMessage(content="No sé qué responder.")


def _setup(monkeypatch, intent: str) -> ScriptedModel:
    """Sin red, sin DeepSeek y sin PostgreSQL."""
    model = ScriptedModel(intent)

    monkeypatch.setattr(agent, "_build_model", lambda: model)
    monkeypatch.setattr(
        agent, "history_messages", lambda db, conversation_id: [HumanMessage(content="pregunta")]
    )

    class DummySession:
        def close(self) -> None:
            pass

    monkeypatch.setattr(app_tools, "SessionLocal", lambda: DummySession())
    monkeypatch.setattr(
        app_tools,
        "_file_search_hits",
        lambda db, query: (
            "[1] guia-local-lima.pdf (pág. 3): Mercado de Surquillo",
            {
                "citations": [
                    {"type": "file_citation", "filename": "guia-local-lima.pdf", "title": "guia-local-lima.pdf"}
                ]
            },
        ),
    )
    monkeypatch.setattr(
        app_tools,
        "_web_search_results",
        lambda query: (
            "[1] Clima en Lima — Soleado",
            {
                "citations": [
                    {"type": "url_citation", "url": "https://example.com/clima", "title": "Clima en Lima"}
                ]
            },
        ),
    )
    return model


def _run(monkeypatch, intent: str) -> tuple[ScriptedModel, list[dict[str, Any]]]:
    model = _setup(monkeypatch, intent)
    events = list(agent.stream_chat(None, "conv-test"))
    return model, events


def _of_type(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [e for e in events if e.get("type") == kind]


def _text(events: list[dict[str, Any]]) -> str:
    return "".join(str(e.get("value") or "") for e in _of_type(events, "token"))


def test_guia_route_uses_only_file_search(monkeypatch):
    model, events = _run(monkeypatch, "guia")
    assert model.calls[0] == "supervisor"
    assert [e["tool"] for e in _of_type(events, "tool_start")] == ["file_search"]
    assert [e["tool"] for e in _of_type(events, "tool_done")] == ["file_search"]
    assert {e["agent"] for e in _of_type(events, "token")} == {"guia_agent"}
    assert "Respuesta de guía local." in _text(events)
    citations = [c for e in _of_type(events, "citations") for c in e["items"]]
    assert citations[0]["filename"] == "guia-local-lima.pdf"
    assert "actualidad" not in model.calls


def test_actualidad_route_uses_one_web_search_even_if_model_asks_two(monkeypatch):
    model, events = _run(monkeypatch, "actualidad")
    # El LLM falso pidió 2 web_search en paralelo; el presupuesto deja solo 1
    assert [e["tool"] for e in _of_type(events, "tool_start")] == ["web_search"]
    assert len(_of_type(events, "tool_done")) == 1
    assert {e["agent"] for e in _of_type(events, "token")} == {"actualidad_agent"}
    assert "Respuesta de actualidad." in _text(events)
    citations = [c for e in _of_type(events, "citations") for c in e["items"]]
    assert citations[0]["url"] == "https://example.com/clima"
    assert "guia" not in model.calls


def test_mixto_route_uses_both_tools(monkeypatch):
    model, events = _run(monkeypatch, "mixto")
    started = [e["tool"] for e in _of_type(events, "tool_start")]
    assert sorted(started) == ["file_search", "web_search"]
    assert {e["agent"] for e in _of_type(events, "token")} == {"mixto_agent"}
    assert "Respuesta mixta." in _text(events)
    citations = [c for e in _of_type(events, "citations") for c in e["items"]]
    assert {c.get("filename") or c.get("url") for c in citations} == {
        "guia-local-lima.pdf",
        "https://example.com/clima",
    }


def test_ruta_pipeline_investigator_then_writer(monkeypatch):
    model, events = _run(monkeypatch, "ruta")
    assert "investigador" in model.calls and "redactor" in model.calls
    started = sorted(e["tool"] for e in _of_type(events, "tool_start"))
    assert started == ["file_search", "web_search"]
    assert len(_of_type(events, "tool_done")) == 2

    # Los tokens visibles son SOLO los del redactor (no los del investigador ni supervisor)
    token_agents = {e["agent"] for e in _of_type(events, "token")}
    assert token_agents == {"rutas_redactor"}
    text = _text(events)
    assert "NOTAS:" not in text
    assert "Intro práctica de la ruta." in text
    assert "```itinerario" in text
    assert '"ruta-test"' in text

    citations = [c for e in _of_type(events, "citations") for c in e["items"]]
    assert {c.get("filename") or c.get("url") for c in citations} == {
        "guia-local-lima.pdf",
        "https://example.com/clima",
    }


def test_tool_budget_forces_final_answer(monkeypatch):
    """Si un especialista ya agotó su presupuesto, el siguiente nodo no vuelve a pedir tools."""
    # actualidad_agent tiene presupuesto 1: tras 1 ToolMessage el modelo falso respondería
    # igualmente texto final, así que verificamos el estado que llega al nodo.
    seen_tool_counts: list[int] = []
    original = agent._make_specialist_node

    def spy_make(node_name, model, **kwargs):
        node = original(node_name, model, **kwargs)

        def wrapped(state):
            seen_tool_counts.append(
                sum(1 for m in state.get("messages", []) if isinstance(m, ToolMessage))
            )
            return node(state)

        return wrapped

    monkeypatch.setattr(agent, "_make_specialist_node", spy_make)
    _run(monkeypatch, "actualidad")
    # 1ª llamada a actualidad_agent (0 tools usadas) y 2ª (1 tool usada)
    assert seen_tool_counts == [0, 1]


def test_node_to_public_agent_mapping_and_labels():
    from app.main import AGENT_LABELS, NODE_TO_AGENT

    assert NODE_TO_AGENT["guia_agent"] == "guia"
    assert NODE_TO_AGENT["actualidad_agent"] == "actualidad"
    assert NODE_TO_AGENT["mixto_agent"] == "mixto"
    assert NODE_TO_AGENT["rutas_investigador"] == NODE_TO_AGENT["rutas_redactor"] == "ruta"
    assert AGENT_LABELS["actualidad"] == "Actualidad"
    assert AGENT_LABELS["ruta"] == "Rutas"
