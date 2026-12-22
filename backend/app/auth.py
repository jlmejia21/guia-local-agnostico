"""Autenticación propia: email + contraseña (scrypt) y JWT HS256.

La contraseña se guarda como hash scrypt con sal aleatoria en `users.password_hash`
y la sesión es un JWT firmado con `AUTH_SECRET` que el frontend envía como
`Authorization: Bearer <token>`.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import User, utcnow

_SCRYPT_N = 2**14
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 32

_bearer = HTTPBearer(auto_error=False)


# --------------------------------------------------------------------------- contraseñas


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text.encode("ascii"))


def hash_password(password: str) -> str:
    """Genera `scrypt$n$r$p$salt$hash` (sal aleatoria de 16 bytes)."""
    if len(password) < 8:
        raise ValueError("La contraseña debe tener al menos 8 caracteres.")
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    )
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        scheme, n, r, p, salt_b64, hash_b64 = stored.split("$")
        if scheme != "scrypt":
            return False
        salt = _unb64(salt_b64)
        expected = _unb64(hash_b64)
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except Exception:  # noqa: BLE001
        return False


# --------------------------------------------------------------------------- JWT


def create_access_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": str(user.id),
        "email": user.email,
        "iat": now,
        "exp": now + timedelta(hours=settings.auth_token_ttl_hours),
    }
    return jwt.encode(payload, settings.auth_secret, algorithm="HS256")


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _decode_token(token: str) -> dict[str, Any]:
    try:
        claims: dict[str, Any] = jwt.decode(
            token,
            settings.auth_secret,
            algorithms=["HS256"],
            options={"require": ["exp", "iat", "sub"]},
            leeway=30,
        )
    except jwt.ExpiredSignatureError as exc:
        raise _unauthorized("Tu sesión ha caducado. Vuelve a iniciar sesión.") from exc
    except jwt.PyJWTError as exc:
        raise _unauthorized("Token inválido.") from exc
    return claims


# --------------------------------------------------------------------------- usuarios


def normalize_email(email: str) -> str:
    return email.strip().lower()


def authenticate_user(db: Session, email: str, password: str) -> User | None:
    user = db.scalar(select(User).where(User.email == normalize_email(email)))
    if user is None or not verify_password(password, user.password_hash):
        return None
    user.last_login_at = utcnow()
    db.commit()
    db.refresh(user)
    return user


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    """Dependencia de FastAPI: exige `Authorization: Bearer <JWT>` válido."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _unauthorized("Falta el token Bearer.")
    claims = _decode_token(credentials.credentials)
    try:
        user_id = uuid.UUID(str(claims.get("sub")))
    except (ValueError, TypeError, AttributeError) as exc:
        raise _unauthorized("Token inválido.") from exc
    user = db.get(User, user_id)
    if user is None:
        raise _unauthorized("El usuario de la sesión ya no existe.")
    return user
