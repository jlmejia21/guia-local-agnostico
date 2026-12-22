"""API del backend de Guía Local (Paso 1: login y crear cuenta).

Expone:
  GET    /api/health
  POST   /api/auth/register   -> crea la cuenta y devuelve un JWT
  POST   /api/auth/login      -> valida email + contraseña y devuelve un JWT
  GET    /api/me              -> usuario de la sesión (requiere Bearer token)

Ejecutar en local:
  cd backend && ../.venv/bin/uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

import logging
import re
from typing import Any

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .auth import (
    authenticate_user,
    create_access_token,
    get_current_user,
    hash_password,
    normalize_email,
)
from .config import settings
from .db import get_db
from .models import User, utcnow

logger = logging.getLogger("guia-local")
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

app = FastAPI(title="Guía Local API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


# --------------------------------------------------------------------------- modelos de entrada


class RegisterRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=128)
    displayName: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=128)


def _public_user(user: User) -> dict[str, Any]:
    return {"id": str(user.id), "email": user.email, "displayName": user.display_name}


# --------------------------------------------------------------------------- rutas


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
    return JSONResponse({"status": "ok", "database": "ok", "step": "auth"})


@app.post("/api/auth/register", status_code=201)
def register(payload: RegisterRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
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
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Inicia sesión: comprueba el hash scrypt y devuelve un JWT."""
    user = authenticate_user(db, payload.email, payload.password)
    if user is None:
        raise HTTPException(status_code=401, detail="Email o contraseña incorrectos.")
    return {"token": create_access_token(user), "user": _public_user(user)}


@app.get("/api/me")
def get_me(user: User = Depends(get_current_user)) -> dict[str, Any]:
    """Usuario autenticado. Si el token falta/caduca/está mal firmado -> 401."""
    return _public_user(user)


@app.get("/api/conversations")
def get_conversations(user: User = Depends(get_current_user)) -> list[dict[str, Any]]:
    """Todavía no hay conversaciones: se implementan en el siguiente paso."""
    return []
