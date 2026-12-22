"""Configuración del backend, leída de variables de entorno (y de backend/.env)."""

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env", override=True)


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


@dataclass
class Settings:
    # --- Modelo (se usará en el paso del agente; todavía no se llama) ---
    llm_base_url: str = _env("LLM_BASE_URL", "https://openrouter.ai/api/v1")
    llm_api_key: str = _env("LLM_API_KEY")
    llm_model: str = _env("LLM_MODEL", "deepseek/deepseek-v4.1-flash-1214")
    agent_name: str = _env("AGENT_NAME", "guia-local")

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

    # --- Base de datos ---
    database_url: str = _env(
        "DATABASE_URL", "postgresql+psycopg://guia:guia@localhost:5433/guia_local"
    )

    # --- Autenticación propia (email + contraseña, JWT HS256) ---
    auth_secret: str = _env("AUTH_SECRET", "cambia-este-secreto-en-produccion")
    auth_token_ttl_hours: int = int(_env("AUTH_TOKEN_TTL_HOURS", "168") or "168")

    @property
    def is_default_auth_secret(self) -> bool:
        return self.auth_secret == "cambia-este-secreto-en-produccion"


settings = Settings()
