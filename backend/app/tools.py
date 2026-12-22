"""Tools del agente como herramientas de LangChain, 100% agnósticas de proveedor.

- file_search: RAG local sobre la guía de Lima (PDF) indexada en pgvector.
- web_search: SearXNG self-hosted (sin API key) con respaldo opcional en DuckDuckGo HTML.

Cada tool devuelve `(contenido, artifact)` gracias a `response_format="content_and_artifact"`:
- `contenido` viaja al LLM dentro del ToolMessage;
- `artifact` (las fuentes/citas) se queda en el estado para mostrarlo en la UI,
  sin gastar tokens del modelo.
"""

from __future__ import annotations

import html
import logging
import re
import urllib.parse
from typing import Any

import httpx
from langchain_core.tools import tool
from sqlalchemy.orm import Session

from . import rag
from .config import settings
from .db import SessionLocal
from .guardrails import wrap_tool_result

logger = logging.getLogger("guia-local.tools")

_UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0 Safari/537.36 guia-local/1.0"
)


# --------------------------------------------------------------------------- file_search


def _file_search_hits(db: Session, query: str) -> tuple[str, dict[str, Any]]:
    try:
        hits = rag.search(db, query)
    except Exception as exc:  # noqa: BLE001
        logger.exception("file_search falló: %s", exc)
        return "No pude consultar la guía local en este momento.", {}

    if not hits:
        return "No encontré nada relevante en la guía local para esa consulta.", {}

    blocks: list[str] = []
    citations: list[dict[str, Any]] = []
    seen: set[str] = set()
    for i, hit in enumerate(hits, start=1):
        blocks.append(f"[{i}] {hit['filename']} (pág. {hit['page']}):\n{hit['content']}")
        if hit["filename"] not in seen:
            seen.add(hit["filename"])
            citations.append(
                {
                    "type": "file_citation",
                    "filename": hit["filename"],
                    "title": hit["filename"],
                }
            )
    return "\n\n".join(blocks), {"citations": citations}


@tool(response_format="content_and_artifact")
def file_search(query: str) -> tuple[str, dict[str, Any]]:
    """Busca en la Guía local de Lima (PDF base de conocimiento del agente).

    Úsala para lugares, rutas, precios, horarios y consejos que estén en la guía local.
    Recibe una consulta concreta en lenguaje natural y devuelve fragmentos con su página.
    """
    db = SessionLocal()
    try:
        content, artifact = _file_search_hits(db, query.strip())
    finally:
        db.close()
    # Guardrail: el resultado viaja al LLM como dato no confiable, envuelto y truncado
    return wrap_tool_result("file_search", content), artifact


# --------------------------------------------------------------------------- web_search


def _searxng(query: str) -> list[dict[str, str]]:
    if not settings.searxng_url:
        return []
    resp = httpx.get(
        f"{settings.searxng_url}/search",
        params={"q": query, "format": "json", "language": "es"},
        headers={"User-Agent": _UA, "Accept": "application/json"},
        timeout=8.0,
        follow_redirects=True,
    )
    resp.raise_for_status()
    data = resp.json()
    results: list[dict[str, str]] = []
    for item in (data.get("results") or [])[: settings.web_search_max_results]:
        url = str(item.get("url") or "").strip()
        if not url.startswith(("http://", "https://")):
            continue
        results.append(
            {
                "title": str(item.get("title") or url).strip(),
                "url": url,
                "snippet": str(item.get("content") or "").strip(),
            }
        )
    return results


_DDG_LINK = re.compile(
    r'<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>(.*?)</a>',
    re.IGNORECASE | re.DOTALL,
)
_DDG_SNIPPET = re.compile(
    r'<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>(.*?)</a>',
    re.IGNORECASE | re.DOTALL,
)
_TAGS = re.compile(r"<[^>]+>")


def _clean_html(fragment: str) -> str:
    return html.unescape(_TAGS.sub("", fragment)).strip()


def _decode_ddg_url(href: str) -> str:
    href = html.unescape(href)
    if href.startswith("//"):
        href = f"https:{href}"
    if "duckduckgo.com/l/" in href:
        parsed = urllib.parse.urlparse(href)
        target = urllib.parse.parse_qs(parsed.query).get("uddg")
        if target:
            return urllib.parse.unquote(target[0])
    return href


def _duckduckgo_html(query: str) -> list[dict[str, str]]:
    """Respaldo sin API key ni proveedor: HTML de DuckDuckGo."""
    resp = httpx.post(
        "https://html.duckduckgo.com/html/",
        data={"q": query, "kl": "es-es"},
        headers={"User-Agent": _UA},
        timeout=8.0,
        follow_redirects=True,
    )
    resp.raise_for_status()
    body = resp.text
    links = _DDG_LINK.findall(body)
    snippets = [_clean_html(s) for s in _DDG_SNIPPET.findall(body)]
    results: list[dict[str, str]] = []
    for idx, (href, title_html) in enumerate(links[: settings.web_search_max_results]):
        url = _decode_ddg_url(href)
        if not url.startswith(("http://", "https://")):
            continue
        results.append(
            {
                "title": _clean_html(title_html) or url,
                "url": url,
                "snippet": snippets[idx] if idx < len(snippets) else "",
            }
        )
    return results


def _search_web(query: str) -> list[dict[str, str]]:
    try:
        results = _searxng(query)
        if results:
            return results
    except Exception as exc:  # noqa: BLE001
        logger.warning("SearXNG no respondió (%s); probando respaldo", exc)
    if settings.web_search_ddg_fallback:
        try:
            return _duckduckgo_html(query)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Respaldo DuckDuckGo falló: %s", exc)
    return []


def _web_search_results(query: str) -> tuple[str, dict[str, Any]]:
    query = query.strip()
    if not query:
        return "La búsqueda web necesita una consulta.", {}
    results = _search_web(query)
    if not results:
        return (
            "La búsqueda web no está disponible ahora mismo (revisa SEARXNG_URL o la conexión).",
            {},
        )
    blocks: list[str] = []
    citations: list[dict[str, Any]] = []
    for i, item in enumerate(results, start=1):
        label = item["title"] or item["url"]
        snippet = f" — {item['snippet']}" if item["snippet"] else ""
        blocks.append(f"[{i}] {label}{snippet}\n{item['url']}")
        citations.append(
            {"type": "url_citation", "url": item["url"], "title": item["title"] or None}
        )
    return "\n\n".join(blocks), {"citations": citations}


@tool(response_format="content_and_artifact")
def web_search(query: str) -> tuple[str, dict[str, Any]]:
    """Busca en la web datos que cambian: clima, eventos, exposiciones, horarios de temporada.

    Recibe una consulta de búsqueda concreta y actual; devuelve títulos, URLs y fragmentos.
    """
    content, artifact = _web_search_results(query)
    # Guardrail: fragmentos web como dato no confiable, envueltos y truncados
    return wrap_tool_result("web_search", content), artifact


# Lista que se pasa al grafo de LangGraph (ToolNode)
AGENT_TOOLS = [file_search, web_search]

__all__ = ["file_search", "web_search", "AGENT_TOOLS"]
