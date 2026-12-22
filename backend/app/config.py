"""Configuración del backend, leída de variables de entorno (y de backend/.env)."""

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BASE_DIR.parent
load_dotenv(REPO_DIR / ".env")
load_dotenv(BASE_DIR / ".env", override=True)


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


@dataclass
class Settings:
    # --- Modelo (cualquier API compatible con OpenAI: OpenRouter, Ollama, vLLM…) ---
    llm_base_url: str = _env("LLM_BASE_URL", "https://openrouter.ai/api/v1")
    llm_api_key: str = _env("LLM_API_KEY")
    llm_model: str = _env("LLM_MODEL", "deepseek/deepseek-v4.1-flash-1214")
    llm_timeout_seconds: float = float(_env("LLM_TIMEOUT_SECONDS", "120") or "120")
    llm_app_name: str = _env("LLM_APP_NAME", "guia-local")
    llm_app_url: str = _env("LLM_APP_URL", "http://localhost:5174")
    agent_name: str = _env("AGENT_NAME", "guia-local")
    instructions_path: Path = Path(
        _env("INSTRUCTIONS_PATH") or str(REPO_DIR / "knowledge" / "instructions.md")
    ).expanduser()
    # Prompts por especialista del multiagente (guia.md, actualidad.md, ...).
    # En Docker el proyecto se copia a /app (REPO_DIR=/), así que si REPO_DIR/knowledge
    # no existe usamos BASE_DIR/knowledge (=/app/knowledge). AGENTS_DIR lo puede sobrescribir.
    agents_dir: Path = Path(
        _env("AGENTS_DIR")
        or str(
            (REPO_DIR / "knowledge" / "agents")
            if (REPO_DIR / "knowledge" / "agents").is_dir()
            else (BASE_DIR / "knowledge" / "agents")
        )
    ).expanduser()

    # --- Búsqueda web (SearXNG self-hosted; sin API key) ---
    searxng_url: str = _env("SEARXNG_URL", "http://localhost:8081").rstrip("/")
    web_search_max_results: int = int(_env("WEB_SEARCH_MAX_RESULTS", "5") or "5")
    # Si SearXNG falla, se intenta el HTML de DuckDuckGo antes de rendirse
    web_search_ddg_fallback: bool = _env("WEB_SEARCH_DDG_FALLBACK", "true").lower() != "false"

    # --- RAG local (PDF + embeddings ONNX en CPU, sin API externa) ---
    guide_pdf_path: Path = Path(
        _env("GUIDE_PDF_PATH") or str(REPO_DIR / "knowledge" / "guia-local-lima.pdf")
    ).expanduser()
    embeddings_model: str = _env(
        "EMBEDDINGS_MODEL", "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    )
    embeddings_cache_dir: str = _env("EMBEDDINGS_CACHE_DIR") or str(BASE_DIR / "data" / "fastembed")
    rag_top_k: int = int(_env("RAG_TOP_K", "6") or "6")
    rag_chunk_chars: int = int(_env("RAG_CHUNK_CHARS", "900") or "900")
    rag_chunk_overlap: int = int(_env("RAG_CHUNK_OVERLAP", "150") or "150")

    # --- Servidor ---
    host: str = _env("HOST", "127.0.0.1")
    port: int = int(_env("PORT", "8000") or "8000")
    cors_origins: list[str] = field(
        default_factory=lambda: [
            o.strip()
            for o in _env(
                "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"
            ).split(",")
            if o.strip()
        ]
    )

    # --- Frontend estático (en el contenedor: React compilado en /app/static) ---
    static_dir: Path = Path(_env("STATIC_DIR") or str(BASE_DIR / "static")).expanduser()

    # --- Base de datos ---
    database_url: str = _env(
        "DATABASE_URL", "postgresql+psycopg://guia:guia@localhost:5433/guia_local"
    )

    # --- Autenticación propia (email + contraseña, JWT HS256) ---
    auth_secret: str = _env("AUTH_SECRET", "cambia-este-secreto-en-produccion")
    auth_token_ttl_hours: int = int(_env("AUTH_TOKEN_TTL_HOURS", "168") or "168")

    # --- Guardrails: límites de tokens por agente, contexto, tools y salida ---
    max_tokens_supervisor: int = int(_env("MAX_TOKENS_SUPERVISOR", "80") or "80")
    max_tokens_guia: int = int(_env("MAX_TOKENS_GUIA", "450") or "450")
    max_tokens_actualidad: int = int(_env("MAX_TOKENS_ACTUALIDAD", "450") or "450")
    max_tokens_mixto: int = int(_env("MAX_TOKENS_MIXTO", "600") or "600")
    max_tokens_investigador: int = int(_env("MAX_TOKENS_INVESTIGADOR", "900") or "900")
    max_tokens_redactor: int = int(_env("MAX_TOKENS_REDACTOR", "2400") or "2400")
    max_tokens_alcance: int = int(_env("MAX_TOKENS_ALCANCE", "160") or "160")
    max_tokens_seguridad: int = int(_env("MAX_TOKENS_SEGURIDAD", "140") or "140")
    max_output_chars: int = int(_env("MAX_OUTPUT_CHARS", "8000") or "8000")
    max_tool_result_chars: int = int(_env("MAX_TOOL_RESULT_CHARS", "3500") or "3500")
    max_history_chars: int = int(_env("MAX_HISTORY_CHARS", "16000") or "16000")

    # --- Guardrails: rate limiting y métricas (memory | postgres) ---
    rate_limit_chat_per_minute: int = int(_env("RATE_LIMIT_CHAT_PER_MINUTE", "12") or "12")
    rate_limit_auth_per_minute: int = int(_env("RATE_LIMIT_AUTH_PER_MINUTE", "10") or "10")
    # "memory" (default local/tests) o "postgres" (varias réplicas / persistente)
    rate_limit_backend: str = (_env("RATE_LIMIT_BACKEND", "memory") or "memory").lower()
    guardrail_metrics_backend: str = (
        _env("GUARDRAIL_METRICS_BACKEND", "memory") or "memory"
    ).lower()

    @property
    def is_default_auth_secret(self) -> bool:
        return self.auth_secret == "cambia-este-secreto-en-produccion"


settings = Settings()
