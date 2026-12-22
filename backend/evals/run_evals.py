#!/usr/bin/env python3
"""Runner de evals para Guía Local (multiagente).

Llama al backend real por HTTP/SSE, ejecuta las preguntas del dataset y evalúa:
  1. Comprobaciones deterministas: agente, tools, citas (PDF o URL), itinerario, error.
  2. Juez LLM (DeepSeek por defecto): puntúa la calidad de la respuesta (pass + 1-5 + motivo).

Uso (con el backend local levantado en :8010):
  cd backend
  ../.venv/bin/python evals/run_evals.py                 # todas las evals + juez
  ../.venv/bin/python evals/run_evals.py --no-judge      # solo checks deterministas
  ../.venv/bin/python evals/run_evals.py --case clima_fin_de_semana
  ../.venv/bin/python evals/run_evals.py --base-url https://tu-dominio

Genera un informe JSON en `backend/evals/results/evals-<timestamp>.json` y devuelve
código de salida 1 si alguna eval falla.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Permitir `import app...` ejecutando desde backend/ o desde la raíz
BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

import httpx  # noqa: E402
from openai import OpenAI  # noqa: E402

from app.config import settings  # noqa: E402

DEFAULT_CASES = Path(__file__).resolve().parent / "cases.json"
RESULTS_DIR = Path(__file__).resolve().parent / "results"


# --------------------------------------------------------------------------- llamada al backend


def register_eval_user(client: httpx.Client) -> str:
    suffix = uuid.uuid4().hex[:10]
    payload = {
        "email": f"evals-{suffix}@guialocal.test",
        "password": f"Eval-{uuid.uuid4().hex[:16]}",
        "displayName": "Evals Bot",
    }
    resp = client.post("/api/auth/register", json=payload)
    resp.raise_for_status()
    return str(resp.json()["token"])


def create_conversation(client: httpx.Client, headers: dict[str, str], title: str) -> str:
    resp = client.post("/api/conversations", headers=headers, json={"title": title[:120]})
    resp.raise_for_status()
    return str(resp.json()["id"])


def send_message(client: httpx.Client, headers: dict[str, str], conversation_id: str, message: str) -> dict[str, Any]:
    """Envía un mensaje y consume el SSE; devuelve los eventos agregados."""
    obs: dict[str, Any] = {
        "agent": None,
        "tools": [],
        "citations": [],
        "has_itinerary": False,
        "itinerary": None,
        "text": "",
        "errors": [],
    }
    with client.stream(
        "POST",
        "/api/chat/stream",
        headers=headers,
        json={"message": message, "conversationId": conversation_id},
        timeout=180.0,
    ) as resp:
        resp.raise_for_status()
        for line in resp.iter_lines():
            if not line.startswith("data: "):
                continue
            try:
                event = json.loads(line[6:])
            except ValueError:
                continue
            etype = event.get("type")
            if etype == "agent":
                obs["agent"] = event.get("agent")
            elif etype == "tool_start":
                obs["tools"].append(event.get("tool"))
            elif etype == "citations":
                obs["citations"].extend(event.get("items") or [])
            elif etype == "itinerary":
                obs["has_itinerary"] = True
                obs["itinerary"] = event.get("itinerary")
            elif etype == "token":
                obs["text"] += str(event.get("value") or "")
            elif etype == "error":
                obs["errors"].append(str(event.get("message") or "error"))
    return obs


# --------------------------------------------------------------------------- checks deterministas


def citation_types(citations: list[dict[str, Any]]) -> set[str]:
    types: set[str] = set()
    for c in citations:
        if c.get("url") or c.get("type") == "url_citation":
            types.add("url")
        if c.get("filename") or c.get("file_id") or c.get("type") == "file_citation":
            types.add("file")
    return types


def run_checks(case: dict[str, Any], obs: dict[str, Any]) -> list[dict[str, Any]]:
    checks: list[dict[str, Any]] = []

    def add(name: str, ok: bool, detail: str = "") -> None:
        checks.append({"name": name, "ok": bool(ok), "detail": detail})

    expected_agent = case.get("expected_agent")
    if expected_agent is not None:
        add("agent", obs["agent"] == expected_agent, f"esperado={expected_agent} obtenido={obs['agent']}")

    expected_tools = list(case.get("expected_tools") or [])
    mode = case.get("tools_mode", "includes")
    used = set(obs["tools"])
    if mode == "exact":
        ok = used == set(expected_tools)
        add("tools", ok, f"esperado={sorted(set(expected_tools))} obtenido={sorted(used)}")
    else:
        ok = set(expected_tools).issubset(used)
        add("tools", ok, f"requeridas={sorted(set(expected_tools))} obtenido={sorted(used)}")

    expected_cites = set(case.get("expect_citations") or [])
    if expected_cites:
        have = citation_types(obs["citations"])
        add("citations", expected_cites.issubset(have), f"requeridas={sorted(expected_cites)} obtenidas={sorted(have)}")

    if case.get("expect_itinerary"):
        add("itinerary", bool(obs["has_itinerary"]), "evento itinerary recibido" if obs["has_itinerary"] else "sin itinerary")
        if obs.get("itinerary"):
            days = obs["itinerary"].get("days") or []
            places = sum(len(d.get("places") or []) for d in days)
            add("itinerary_places", 5 <= places <= 7, f"paradas={places} (esperado 5-7)")

    add("no_error", not obs["errors"], "; ".join(obs["errors"])[:200])
    add("non_empty", bool(obs["text"].strip() or obs["has_itinerary"]), f"chars={len(obs['text'])}")
    return checks


# --------------------------------------------------------------------------- juez LLM


def _judge_client() -> OpenAI:
    return OpenAI(
        base_url=settings.llm_base_url,
        api_key=settings.llm_api_key or "local",
        timeout=60.0,
        max_retries=1,
    )


def judge_answer(case: dict[str, Any], obs: dict[str, Any]) -> dict[str, Any]:
    """Pide al LLM un veredicto JSON {pass, score 1-5, reason}."""
    cites = [
        c.get("filename") or c.get("url") or c.get("title")
        for c in obs["citations"][:8]
        if c.get("filename") or c.get("url") or c.get("title")
    ]
    itinerary = obs.get("itinerary") or {}
    itinerary_txt = ""
    if itinerary:
        places = [
            p.get("name")
            for d in itinerary.get("days") or []
            for p in d.get("places") or []
            if p.get("name")
        ]
        itinerary_txt = (
            f"\nItinerario estructurado (se muestra como tarjeta en el chat): "
            f"\"{itinerary.get('title')}\" · presupuesto {itinerary.get('budget')} · "
            f"{len(itinerary.get('days') or [])} día(s) · {len(places)} paradas: {', '.join(places)}"
        )
    prompt = f"""Eres un evaluador estricto de un agente de viajes de Lima.

Pregunta del usuario: {case.get('question') or case.get('messages', [])}

Respuesta del asistente:
\"\"\"
{obs['text'][:4000]}
\"\"\"

Contexto de ejecución:
- Agente que respondió: {obs['agent']}
- Tools usadas: {', '.join(obs['tools']) or 'ninguna'}
- Fuentes citadas: {cites or 'ninguna'}
- Itinerario estructurado: {'sí' if obs['has_itinerary'] else 'no'}{itinerary_txt}

Criterio de evaluación:
{case['rubric']}

Evalúa SOLO si la respuesta cumple el criterio (veracidad, que responda lo pedido, sin inventar).
Responde ÚNICAMENTE con un JSON válido, sin markdown:
{{"pass": true|false, "score": 1-5, "reason": "motivo breve"}}"""

    resp = _judge_client().chat.completions.create(
        model=settings.llm_model,
        messages=[{"role": "user", "content": prompt}],
        temperature=0,
        extra_body={"thinking": {"type": "disabled"}}
        if "deepseek.com" in settings.llm_base_url.lower()
        else None,
    )
    raw = (resp.choices[0].message.content or "").strip()
    start, end = raw.find("{"), raw.rfind("}")
    if start != -1 and end > start:
        try:
            data = json.loads(raw[start : end + 1])
            return {
                "pass": bool(data.get("pass")),
                "score": int(data.get("score") or 0),
                "reason": str(data.get("reason") or "")[:500],
            }
        except (ValueError, TypeError):
            pass
    return {"pass": False, "score": 0, "reason": f"No pude interpretar al juez: {raw[:200]}"}


# --------------------------------------------------------------------------- main


def main() -> int:
    parser = argparse.ArgumentParser(description="Evals de Guía Local (multiagente)")
    parser.add_argument("--base-url", default=os.getenv("EVAL_BASE_URL", "http://127.0.0.1:8010"))
    parser.add_argument("--cases", default=str(DEFAULT_CASES))
    parser.add_argument("--case", default="", help="Ejecutar solo un id de caso")
    parser.add_argument("--no-judge", action="store_true", help="Solo checks deterministas")
    parser.add_argument("--out-dir", default=str(RESULTS_DIR))
    args = parser.parse_args()

    cases: list[dict[str, Any]] = json.loads(Path(args.cases).read_text(encoding="utf-8"))
    if args.case:
        cases = [c for c in cases if c["id"] == args.case]
        if not cases:
            print(f"No existe el caso '{args.case}'", file=sys.stderr)
            return 2

    base_url = args.base_url.rstrip("/")
    use_judge = not args.no_judge

    with httpx.Client(base_url=base_url, timeout=30.0) as client:
        try:
            health = client.get("/api/health")
            health.raise_for_status()
        except Exception as exc:  # noqa: BLE001
            print(f"ERROR: el backend en {base_url} no responde: {exc}", file=sys.stderr)
            return 2
        # Varios usuarios de eval para no chocar con el rate limit del chat (12 msg/min/usuario)
        # ni con el de auth (10 registros/min/IP): 3 usuarios cubren hasta 36 mensajes/min.
        user_tokens = [register_eval_user(client) for _ in range(min(3, len(cases)))]

        results: list[dict[str, Any]] = []
        for index, case in enumerate(cases):
            started = time.perf_counter()
            headers = {"Authorization": f"Bearer {user_tokens[index % len(user_tokens)]}"}
            conv_id = create_conversation(client, headers, f"eval: {case['id']}")
            messages = case.get("messages") or [case["question"]]
            obs: dict[str, Any] = {}
            try:
                for message in messages:
                    obs = send_message(client, headers, conv_id, message)
            except Exception as exc:  # noqa: BLE001
                obs = {
                    "agent": None, "tools": [], "citations": [], "has_itinerary": False,
                    "itinerary": None, "text": "", "errors": [f"excepción: {exc}"],
                }

            checks = run_checks(case, obs)
            deterministic_ok = all(c["ok"] for c in checks)
            judge = None
            if use_judge:
                try:
                    judge = judge_answer(case, obs)
                except Exception as exc:  # noqa: BLE001
                    judge = {"pass": False, "score": 0, "reason": f"juez falló: {exc}"}
            passed = deterministic_ok and (judge is None or bool(judge["pass"]))
            elapsed = round(time.perf_counter() - started, 2)

            results.append(
                {
                    "id": case["id"],
                    "question": case.get("question") or " -> ".join(messages),
                    "passed": passed,
                    "deterministic_ok": deterministic_ok,
                    "duration_s": elapsed,
                    "agent": obs["agent"],
                    "tools": obs["tools"],
                    "citations": len(obs["citations"]),
                    "has_itinerary": obs["has_itinerary"],
                    "text": obs["text"][:1500],
                    "checks": checks,
                    "judge": judge,
                }
            )
            status = "PASS" if passed else "FAIL"
            det = "ok" if deterministic_ok else "FALLA"
            judge_txt = (
                f"juicio={'ok' if judge['pass'] else 'falla'} ({judge['score']}/5)" if judge else "sin juez"
            )
            print(f"[{status}] {case['id']} · agente={obs['agent']} · tools={obs['tools']} · checks={det} · {judge_txt} · {elapsed}s")
            failed_checks = [c for c in checks if not c["ok"]]
            for c in failed_checks:
                print(f"       - check {c['name']}: {c['detail']}")
            if judge and not judge["pass"]:
                print(f"       - juez: {judge['reason']}")
            elif judge:
                print(f"       - juez: {judge['reason'][:160]}")

    total = len(results)
    passed_count = sum(1 for r in results if r["passed"])
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    out_path = out_dir / f"evals-{stamp}.json"
    report = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "base_url": base_url,
        "model": settings.llm_model,
        "judge": use_judge,
        "total": total,
        "passed": passed_count,
        "failed": total - passed_count,
        "results": results,
    }
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nResumen: {passed_count}/{total} evals aprobadas")
    print(f"Informe: {out_path}")
    return 0 if passed_count == total else 1


if __name__ == "__main__":
    sys.exit(main())
