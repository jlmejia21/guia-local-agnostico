"""Operaciones de base de datos para conversaciones y mensajes.

Todas las funciones que reciben `user_id` comprueban la propiedad: un usuario
nunca puede leer, renombrar ni borrar conversaciones de otro.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .models import Conversation, Itinerary, Message, utcnow


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt is not None else None


def conversation_to_dict(conv: Conversation) -> dict[str, Any]:
    return {
        "id": str(conv.id),
        "title": conv.title,
        "createdAt": _iso(conv.created_at),
        "updatedAt": _iso(conv.updated_at),
    }


def message_to_dict(msg: Message) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": str(msg.id),
        "role": msg.role,
        "content": msg.content,
        "status": msg.status,
        "tools": msg.tools or [],
        "citations": msg.citations or [],
        "itineraryId": msg.itinerary_id,
        "agent": msg.agent,
        "createdAt": _iso(msg.created_at),
    }
    if msg.itinerary is not None:
        data["itinerary"] = msg.itinerary.data
    return data


def get_owned_conversation(
    db: Session, user_id: uuid.UUID, conversation_id: str | uuid.UUID
) -> Conversation | None:
    """Devuelve la conversación solo si existe, no está borrada y es del usuario."""
    try:
        cid = (
            conversation_id
            if isinstance(conversation_id, uuid.UUID)
            else uuid.UUID(str(conversation_id))
        )
    except (ValueError, TypeError, AttributeError):
        return None
    conv = db.get(Conversation, cid)
    if conv is None or conv.user_id != user_id or conv.deleted_at is not None:
        return None
    return conv


def list_conversations(db: Session, user_id: uuid.UUID, limit: int = 100) -> list[Conversation]:
    return list(
        db.scalars(
            select(Conversation)
            .where(Conversation.user_id == user_id, Conversation.deleted_at.is_(None))
            .order_by(Conversation.updated_at.desc())
            .limit(limit)
        ).all()
    )


def create_conversation(db: Session, user_id: uuid.UUID, title: str | None = None) -> Conversation:
    conv = Conversation(user_id=user_id, title=(title or "Nueva conversación")[:200])
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


def conversation_detail(db: Session, conv: Conversation) -> dict[str, Any]:
    messages = db.scalars(
        select(Message)
        .where(Message.conversation_id == conv.id)
        .options(selectinload(Message.itinerary))
        .order_by(Message.created_at)
    ).all()
    return {
        "conversation": conversation_to_dict(conv),
        "messages": [message_to_dict(m) for m in messages],
    }


def soft_delete_conversation(db: Session, conv: Conversation) -> None:
    conv.deleted_at = utcnow()
    db.commit()


# --------------------------------------------------------------------------- itinerarios


def save_itinerary(
    db: Session,
    user_id: uuid.UUID,
    conversation_id: uuid.UUID | None,
    normalized: dict[str, Any] | None,
) -> Itinerary | None:
    """Guarda el itinerario normalizado con un id único (slug o slug-2, slug-3…)."""
    if normalized is None:
        return None

    base_id = normalized["id"]
    candidate = base_id
    suffix = 2
    while True:
        existing = db.get(Itinerary, candidate)
        if existing is None:
            break
        if (
            existing.user_id == user_id
            and existing.data.get("title") == normalized.get("title")
            and existing.data.get("days") == normalized.get("days")
        ):
            # Misma ruta regenerada: reutilizamos la existente
            return existing
        candidate = f"{base_id}-{suffix}"
        suffix += 1

    saved_data = {**normalized, "id": candidate}
    row = Itinerary(
        id=candidate,
        user_id=user_id,
        conversation_id=conversation_id,
        title=str(normalized.get("title") or ""),
        data=saved_data,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def get_owned_itinerary(db: Session, user_id: uuid.UUID, itinerary_id: str) -> Itinerary | None:
    row = db.get(Itinerary, itinerary_id)
    if row is None or row.user_id != user_id:
        return None
    return row


def list_itineraries(db: Session, user_id: uuid.UUID, limit: int = 100) -> list[Itinerary]:
    return list(
        db.scalars(
            select(Itinerary)
            .where(Itinerary.user_id == user_id)
            .order_by(Itinerary.created_at.desc())
            .limit(limit)
        ).all()
    )
