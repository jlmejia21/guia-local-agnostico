"""Extracción del bloque `itinerario` del texto del agente y normalización del JSON.

El agente responde con texto normal y, cuando el usuario pide una ruta, incrusta
un bloque de código con un JSON. Aquí:
  1. `ItineraryFilter` va filtrando el stream de texto: lo que está fuera del
     bloque se emite como tokens normales; el bloque se captura y se convierte
     en un evento `itinerary` (no se muestra como texto crudo en el chat).
  2. `normalize_itinerary` limpia y valida el JSON para que encaje exactamente
     con el contrato del frontend (Itinerary / DayPlan / Place).
"""

from __future__ import annotations

import json
import re
import unicodedata
from typing import Any, Literal

# ```itinerario\n ... ```   (también aceptamos ```json o ``` a secas si el contenido parece un itinerario)
_FENCE_OPEN = re.compile(r"```[ \t]*([A-Za-z0-9_-]*)[ \t]*\r?\n")

CATEGORIES = {"food", "market", "culture", "nature", "night", "walk"}
COSTS = {"Gratis", "$", "$$", "$$$"}
LIMA_CENTER = (-12.0464, -77.0299)
LIMA_BOUNDS = (-18.5, -11.0, -81.5, -76.0)  # lat_min, lat_max, lng_min, lng_max

FilterEvent = tuple[Literal["text", "itinerary"], Any]


# --------------------------------------------------------------------------- filtro


class ItineraryFilter:
    """Separa texto normal de bloques de código itinerario dentro de un stream."""

    MAX_BLOCK_CHARS = 30_000

    def __init__(self) -> None:
        self._pending = ""
        self._in_block = False
        self._lang = ""
        self.itineraries_emitted = 0
        # Bloques marcados como ```itinerario``` que no parsearon (se descartan, no se muestran)
        self.itineraries_discarded = 0
        # Cuántos bloques con pinta de itinerario han empezado (para avisar "cargando ruta")
        self.itinerary_blocks_started = 0

    # -- API pública ---------------------------------------------------------
    def feed(self, delta: str) -> list[FilterEvent]:
        out: list[FilterEvent] = []
        self._pending += delta
        while True:
            if not self._in_block:
                match = _FENCE_OPEN.search(self._pending)
                if match:
                    before = self._pending[: match.start()]
                    if before:
                        out.append(("text", before))
                    self._lang = (match.group(1) or "").lower()
                    self._pending = self._pending[match.end() :]
                    self._in_block = True
                    if self._lang in ("itinerario", "json", ""):
                        self.itinerary_blocks_started += 1
                    continue
                # Sin apertura completa: emitimos todo menos una posible cola de ``` pendiente
                hold = self._partial_fence_tail(self._pending)
                emit = self._pending[: len(self._pending) - hold]
                if emit:
                    out.append(("text", emit))
                self._pending = self._pending[len(self._pending) - hold :]
                break
            # Dentro de un bloque: buscamos el cierre ```
            close = self._pending.find("```")
            if close != -1:
                content = self._pending[:close]
                rest = self._pending[close + 3 :]
                if rest.startswith("\r\n"):
                    rest = rest[2:]
                elif rest.startswith("\n"):
                    rest = rest[1:]
                self._pending = rest
                self._in_block = False
                itinerary = (
                    try_parse_itinerary(content)
                    if self._lang in ("itinerario", "json", "")
                    else None
                )
                if itinerary is not None:
                    out.append(("itinerary", itinerary))
                    self.itineraries_emitted += 1
                elif self._lang == "itinerario":
                    # Bloque explícitamente de itinerario pero inválido: se descarta para
                    # no mostrar JSON roto al usuario (el validador del grafo reintenta).
                    self.itineraries_discarded += 1
                else:
                    # Un bloque ```json``` o genérico que no era itinerario: se muestra tal cual
                    out.append(("text", f"```{self._lang}\n{content}```"))
                continue
            # Bloque sin cerrar demasiado grande: lo soltamos como texto para no bloquear el chat
            if len(self._pending) > self.MAX_BLOCK_CHARS:
                out.append(("text", f"```{self._lang}\n{self._pending}"))
                self._pending = ""
                self._in_block = False
            break
        return out

    def finish(self) -> list[FilterEvent]:
        out: list[FilterEvent] = []
        if self._in_block:
            # El modelo abrió un bloque y nunca lo cerró: se muestra como texto
            out.append(("text", f"```{self._lang}\n{self._pending}"))
        elif self._pending:
            out.append(("text", self._pending))
        self._pending = ""
        self._in_block = False
        return out

    # -- helpers -------------------------------------------------------------
    @staticmethod
    def _partial_fence_tail(text: str) -> int:
        """Cuántos caracteres finales hay que retener por si empieza un ``` aquí."""
        idx = text.rfind("```")
        if idx != -1 and "\n" not in text[idx:]:
            # ``` o ```lenguaje sin salto de línea todavía: esperamos
            return len(text) - idx
        trailing = 0
        for ch in reversed(text):
            if ch == "`" and trailing < 3:
                trailing += 1
            else:
                break
        return trailing


# --------------------------------------------------------------------------- parseo


def try_parse_itinerary(content: str) -> dict[str, Any] | None:
    """Intenta leer un dict de itinerario del contenido de un bloque de código."""
    text = content.strip()
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        data = json.loads(text[start : end + 1])
    except (json.JSONDecodeError, ValueError):
        return None
    if not isinstance(data, dict):
        return None
    days = data.get("days")
    if not isinstance(days, list) or not days:
        return None
    if not any(isinstance(d, dict) and d.get("places") for d in days):
        return None
    return data


# --------------------------------------------------------------------------- normalización


def _slugify(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")
    return slug[:48] or "ruta"


def _to_float(value: Any, default: float) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _clean_cost(value: Any) -> str:
    raw = str(value or "").strip()
    if raw in COSTS:
        return raw
    if raw.lower() in ("gratis", "gratuito", "free", "0"):
        return "Gratis"
    return "$"


def _clean_coords(lat: Any, lng: Any) -> tuple[float, float]:
    la = _to_float(lat, LIMA_CENTER[0])
    ln = _to_float(lng, LIMA_CENTER[1])
    lat_min, lat_max, lng_min, lng_max = LIMA_BOUNDS
    if not (lat_min < la < lat_max and lng_min < ln < lng_max):
        la, ln = LIMA_CENTER
    return round(la, 4), round(ln, 4)


def normalize_itinerary(raw: dict[str, Any]) -> dict[str, Any] | None:
    """Convierte el JSON del agente en un Itinerary válido para el frontend."""
    if not isinstance(raw, dict):
        return None

    title = str(raw.get("title") or "Ruta por Lima").strip()
    base_id = _slugify(str(raw.get("id") or title))

    days_out: list[dict[str, Any]] = []
    raw_days = raw.get("days") if isinstance(raw.get("days"), list) else []
    for day in raw_days:
        if not isinstance(day, dict):
            continue
        raw_places = day.get("places") if isinstance(day.get("places"), list) else []
        places_out: list[dict[str, Any]] = []
        for place in raw_places:
            if not isinstance(place, dict):
                continue
            name = str(place.get("name") or "").strip()
            if not name:
                continue
            category = str(place.get("category") or "").strip().lower()
            if category not in CATEGORIES:
                category = "walk"
            lat, lng = _clean_coords(place.get("lat"), place.get("lng"))
            day_no = len(days_out) + 1
            places_out.append(
                {
                    "id": f"p{day_no}-{len(places_out) + 1}",
                    "name": name,
                    "category": category,
                    "description": str(place.get("description") or "").strip(),
                    "tip": str(place.get("tip") or "").strip(),
                    "time": str(place.get("time") or "").strip(),
                    "duration": str(place.get("duration") or "").strip(),
                    "cost": _clean_cost(place.get("cost")),
                    "lat": lat,
                    "lng": lng,
                }
            )
        if not places_out:
            continue
        days_out.append(
            {
                "day": len(days_out) + 1,
                "title": str(day.get("title") or f"Día {len(days_out) + 1}").strip(),
                "summary": str(day.get("summary") or "").strip(),
                "places": places_out,
            }
        )

    if not days_out:
        return None

    raw_tags = raw.get("tags") if isinstance(raw.get("tags"), list) else []
    tags = [str(t).strip() for t in raw_tags if str(t).strip()][:6]

    return {
        "id": base_id,
        "title": title,
        "subtitle": str(raw.get("subtitle") or "").strip(),
        "city": str(raw.get("city") or "Lima").strip() or "Lima",
        "region": str(raw.get("region") or "Lima, Perú").strip() or "Lima, Perú",
        "budget": str(raw.get("budget") or "").strip(),
        "tags": tags,
        "intro": str(raw.get("intro") or "").strip(),
        "days": days_out,
    }
