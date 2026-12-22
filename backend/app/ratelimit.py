"""Rate limiting para proteger login y chat.

Dos implementaciones con la misma interfaz `allow(key) -> (permitido, retry_after)`:

- `SlidingWindowLimiter` (memoria): rápida, por proceso; se reinicia al reiniciar la
  app y no se comparte entre réplicas. Es el default local/tests.
- `PostgresSlidingWindowLimiter`: persiste los hits en la tabla `rate_limit_hits`
  (migración 0006) y usa un advisory lock por clave para que varias réplicas de `app`
  compartan el mismo límite. Se activa con `RATE_LIMIT_BACKEND=postgres`.

`make_limiter(limit, window_seconds)` elige según `settings.rate_limit_backend`.
"""

from __future__ import annotations

import logging
import threading
import time
from collections import deque
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from typing import Any

from .config import settings

logger = logging.getLogger("guia-local.ratelimit")


class SlidingWindowLimiter:
    """Permite como máximo `limit` eventos por clave dentro de `window_seconds` (en memoria)."""

    def __init__(
        self,
        limit: int,
        window_seconds: float = 60.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.limit = max(int(limit), 1)
        self.window_seconds = float(window_seconds)
        self._clock = clock
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = {}

    def allow(self, key: str) -> tuple[bool, int]:
        """Devuelve (permitido, retry_after_seconds)."""
        now = self._clock()
        cutoff = now - self.window_seconds
        with self._lock:
            bucket = self._hits.get(key)
            if bucket is None:
                bucket = deque()
                self._hits[key] = bucket
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self.limit:
                retry_after = max(1, int(self.window_seconds - (now - bucket[0])) + 1)
                return False, retry_after
            bucket.append(now)
            # Limpieza oportunista para que el diccionario no crezca sin límite
            if len(self._hits) > 4096:
                stale = [k for k, dq in self._hits.items() if not dq or dq[-1] <= cutoff]
                for stale_key in stale:
                    self._hits.pop(stale_key, None)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


class PostgresSlidingWindowLimiter:
    """Ventana deslizante persistida en PostgreSQL (varias réplicas / reinicios)."""

    def __init__(self, limit: int, window_seconds: float = 60.0) -> None:
        self.limit = max(int(limit), 1)
        self.window_seconds = float(window_seconds)
        # Fallback en memoria si la tabla/BD falla (fail-open controlado + aviso)
        self._fallback = SlidingWindowLimiter(self.limit, self.window_seconds)
        self._cleanup_every = 300.0
        self._next_cleanup = time.monotonic() + self._cleanup_every
        self._cleanup_lock = threading.Lock()

    def _maybe_cleanup(self, conn: Any, now: datetime) -> None:
        current = time.monotonic()
        if current < self._next_cleanup:
            return
        with self._cleanup_lock:
            if current < self._next_cleanup:
                return
            # Limpia hits antiguos de todas las claves (más de 2 ventanas)
            conn.execute(
                text_sql("DELETE FROM rate_limit_hits WHERE hit_at < :cutoff"),
                {"cutoff": now - timedelta(seconds=self.window_seconds * 2)},
            )
            self._next_cleanup = current + self._cleanup_every

    def allow(self, key: str) -> tuple[bool, int]:
        from sqlalchemy import text

        from .db import engine

        now = datetime.now(timezone.utc)
        cutoff = now - timedelta(seconds=self.window_seconds)
        try:
            with engine.begin() as conn:
                # Serializa por clave para que dos réplicas no se cuelen a la vez
                conn.execute(
                    text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": key}
                )
                conn.execute(
                    text("DELETE FROM rate_limit_hits WHERE key = :key AND hit_at <= :cutoff"),
                    {"key": key, "cutoff": cutoff},
                )
                count = conn.execute(
                    text("SELECT count(*) FROM rate_limit_hits WHERE key = :key"), {"key": key}
                ).scalar_one()
                if int(count) >= self.limit:
                    oldest = conn.execute(
                        text("SELECT min(hit_at) FROM rate_limit_hits WHERE key = :key"),
                        {"key": key},
                    ).scalar_one()
                    retry_after = 60
                    if oldest is not None:
                        elapsed = (now - oldest).total_seconds()
                        retry_after = max(1, int(self.window_seconds - elapsed) + 1)
                    return False, retry_after
                conn.execute(
                    text("INSERT INTO rate_limit_hits (key, hit_at) VALUES (:key, :now)"),
                    {"key": key, "now": now},
                )
                self._maybe_cleanup(conn, now)
                return True, 0
        except Exception as exc:  # noqa: BLE001
            logger.warning("Rate limit Postgres falló (%s); uso fallback en memoria", exc)
            return self._fallback.allow(key)

    def reset(self) -> None:
        from sqlalchemy import text

        from .db import engine

        try:
            with engine.begin() as conn:
                conn.execute(text("DELETE FROM rate_limit_hits"))
        except Exception:  # noqa: BLE001
            logger.warning("No pude limpiar rate_limit_hits")
        self._fallback.reset()


def text_sql(sql: str) -> Any:
    """Import perezoso de sqlalchemy.text para no cargar SQLAlchemy al importar el módulo."""
    from sqlalchemy import text

    return text(sql)


def make_limiter(limit: int, window_seconds: float = 60.0) -> Any:
    """Crea el limiter según `RATE_LIMIT_BACKEND` (memory | postgres)."""
    if settings.rate_limit_backend == "postgres":
        logger.info("Rate limiting backend: postgres")
        return PostgresSlidingWindowLimiter(limit, window_seconds)
    return SlidingWindowLimiter(limit, window_seconds)
