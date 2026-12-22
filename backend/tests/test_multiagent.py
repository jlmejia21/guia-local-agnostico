"""Tests unitarios del supervisor multiagente y de los prompts por especialista."""

from langchain_core.messages import AIMessage, HumanMessage

from app import agent


def test_heuristic_intent_clima_guia_ruta_mixto():
    assert agent.heuristic_intent([HumanMessage(content="¿Qué clima hará este fin de semana en Lima?")]) == "actualidad"
    assert agent.heuristic_intent([HumanMessage(content="¿Va a llover mañana en Miraflores?")]) == "actualidad"
    assert agent.heuristic_intent([HumanMessage(content="¿Dónde desayunar en el centro según la guía local?")]) == "guia"
    assert agent.heuristic_intent([HumanMessage(content="Arma una ruta gastronómica de un día en Lima.")]) == "ruta"
    assert (
        agent.heuristic_intent(
            [HumanMessage(content="¿Dónde desayunar cerca de Miraflores y qué clima hará mañana?")]
        )
        == "mixto"
    )
    assert agent.heuristic_intent([HumanMessage(content="¿Qué playas me recomiendas en Cancún?")]) is None


def test_heuristic_intent_followup_uses_context():
    msgs = [
        HumanMessage(content="¿Qué clima hará este fin de semana en Lima?"),
        AIMessage(content="El sábado estará nublado y el domingo con sol."),
        HumanMessage(content="¿Y el domingo?"),
    ]
    assert agent.heuristic_intent(msgs) == "actualidad"
    assert agent.heuristic_intent([HumanMessage(content="¿Y el domingo?")]) is None


def test_parse_intent_reads_valid_json():
    assert agent.parse_intent('{"intent":"actualidad"}') == "actualidad"
    assert agent.parse_intent('Claro: {"intent": "ruta"}') == "ruta"
    assert agent.parse_intent('{"intent":"mixto"}') == "mixto"
    assert agent.parse_intent('{"intent":"guia"}') == "guia"


def test_parse_intent_falls_back_to_keywords_and_default():
    assert agent.parse_intent("Creo que esto es actualidad") == "actualidad"
    assert agent.parse_intent("respuesta sin json ni palabras clave") == "guia"
    assert agent.parse_intent("") == "guia"


def test_intent_routing_tables():
    assert agent._route_from_supervisor({"agent": "guia"}) == "guia_agent"
    assert agent._route_from_supervisor({"agent": "actualidad"}) == "actualidad_agent"
    assert agent._route_from_supervisor({"agent": "ruta"}) == "rutas_investigador"
    assert agent._route_from_supervisor({"agent": "mixto"}) == "mixto_agent"
    assert agent._route_from_supervisor({"agent": "desconocido"}) == "guia_agent"
    assert agent._route_back_to_specialist({"agent": "ruta"}) == "rutas_investigador"


def test_tool_budgets_are_bounded():
    assert agent.TOOL_BUDGETS["guia_agent"] == 1
    assert agent.TOOL_BUDGETS["actualidad_agent"] == 1
    assert agent.TOOL_BUDGETS["mixto_agent"] <= 2
    assert agent.TOOL_BUDGETS["rutas_investigador"] <= 3


def test_get_agent_info_exposes_all_agent_prompts(monkeypatch):
    from app import rag

    monkeypatch.setattr(rag, "list_documents", lambda db: [])
    info = agent.get_agent_info(None)  # type: ignore[arg-type]
    assert info["kind"] == "langgraph-multiagent"
    names = {a["name"] for a in info["agents"]}
    assert names == {
        "supervisor",
        "guia_agent",
        "actualidad_agent",
        "mixto_agent",
        "rutas_investigador",
        "rutas_redactor",
    }
    for item in info["agents"]:
        assert len(item.get("prompt", "")) > 40
        assert item.get("role")


def test_specialist_prompts_exist_and_load():
    for name in ("supervisor.md", "guia.md", "actualidad.md", "mixto.md", "ruta_investigador.md", "ruta_redactor.md"):
        text = agent._load_prompt(name)
        assert len(text) > 40
    # La fecha fija de los prompts se sustituye por la fecha actual
    assert "21 de diciembre de 2026" not in agent._load_prompt("guia.md")
