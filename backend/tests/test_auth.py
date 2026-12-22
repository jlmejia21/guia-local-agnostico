"""Tests unitarios del hash scrypt y del JWT (no necesitan base de datos)."""

import uuid

import jwt
import pytest

from app.auth import create_access_token, hash_password, verify_password
from app.config import settings
from app.models import User


def test_hash_password_uses_scrypt_and_verifies():
    stored = hash_password("secreto123")
    assert stored.startswith("scrypt$")
    assert "secreto123" not in stored
    assert verify_password("secreto123", stored) is True
    assert verify_password("otra-cosa", stored) is False
    assert verify_password("", stored) is False


def test_hash_password_rejects_short_password():
    with pytest.raises(ValueError):
        hash_password("corta")


def test_jwt_roundtrip_and_tampering():
    user = User(id=uuid.uuid4(), email="test@example.com", display_name="Test", password_hash="x")
    token = create_access_token(user)
    claims = jwt.decode(
        token,
        settings.auth_secret,
        algorithms=["HS256"],
        options={"require": ["exp", "iat", "sub"]},
    )
    assert claims["sub"] == str(user.id)
    assert claims["email"] == "test@example.com"

    with pytest.raises(jwt.PyJWTError):
        jwt.decode(token + "x", settings.auth_secret, algorithms=["HS256"])
