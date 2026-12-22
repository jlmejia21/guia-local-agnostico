"""RAG local y agnóstico: PDF → chunks → embeddings ONNX (CPU) → pgvector.

No depende de ningún proveedor cloud: fastembed descarga un modelo ONNX pequeño
la primera vez y lo ejecuta en CPU; los vectores viven en PostgreSQL (pgvector).
La guía local es la base de conocimiento fija del agente (se indexa una vez).
"""

from __future__ import annotations

import hashlib
import logging
import re
import threading
from pathlib import Path
from typing import Any

import pymupdf as fitz  # PyMuPDF
from fastembed import TextEmbedding
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import settings
from .db import SessionLocal
from .models import Document, DocumentChunk, new_uuid, utcnow

logger = logging.getLogger("guia-local.rag")

_embedder: TextEmbedding | None = None
_embedder_lock = threading.Lock()
_ingest_lock = threading.Lock()

# Modelos E5 esperan prefijos "query: " / "passage: "
_E5_LIKE = ("e5-", "multilingual-e5", "bge-m3")


def _is_e5(model_name: str) -> bool:
    low = model_name.lower()
    return any(token in low for token in _E5_LIKE)


def _get_embedder() -> TextEmbedding:
    global _embedder
    with _embedder_lock:
        if _embedder is None:
            Path(settings.embeddings_cache_dir).mkdir(parents=True, exist_ok=True)
            logger.info("Cargando modelo de embeddings %s…", settings.embeddings_model)
            _embedder = TextEmbedding(
                model_name=settings.embeddings_model,
                cache_dir=settings.embeddings_cache_dir,
            )
        return _embedder


def _embed(texts: list[str], *, query: bool = False) -> list[list[float]]:
    if not texts:
        return []
    model = _get_embedder()
    prefix = ""
    if _is_e5(settings.embeddings_model):
        prefix = "query: " if query else "passage: "
    vectors = model.embed([f"{prefix}{t}" for t in texts])
    return [[float(x) for x in vec] for vec in vectors]


# --------------------------------------------------------------------------- extracción / chunking


def extract_pdf_pages(path: Path) -> list[tuple[int, str]]:
    """Devuelve [(nº de página, texto)] de un PDF con capa de texto."""
    pages: list[tuple[int, str]] = []
    with fitz.open(path) as doc:
        for index, page in enumerate(doc, start=1):
            text = page.get_text("text") or ""
            text = text.replace("\x00", " ")
            text = re.sub(r"[ \t]+", " ", text)
            text = re.sub(r"\n{3,}", "\n\n", text).strip()
            if text:
                pages.append((index, text))
    return pages


def _split_long(text: str, size: int, overlap: int) -> list[str]:
    parts: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            cut = max(text.rfind(" ", start, end), text.rfind("\n", start, end))
            if cut > start + size // 2:
                end = cut
        piece = text[start:end].strip()
        if piece:
            parts.append(piece)
        if end >= len(text):
            break
        start = max(end - overlap, start + 1)
    return parts


def chunk_page(page: int, text: str, size: int, overlap: int) -> list[dict[str, Any]]:
    """Agrupa párrafos en chunks de ~size caracteres con solape."""
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
    chunks: list[dict[str, Any]] = []
    buffer = ""
    for para in paragraphs:
        pieces = [para] if len(para) <= size else _split_long(para, size, overlap)
        for piece in pieces:
            if buffer and len(buffer) + len(piece) + 2 > size:
                chunks.append({"page": page, "content": buffer.strip()})
                buffer = buffer[-overlap:] if overlap else ""
            buffer = f"{buffer}\n\n{piece}".strip() if buffer else piece
    if buffer.strip():
        chunks.append({"page": page, "content": buffer.strip()})
    return chunks


# --------------------------------------------------------------------------- ingesta


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(65536), b""):
            digest.update(block)
    return digest.hexdigest()


def ingest_pdf(
    db: Session,
    path: Path,
    *,
    filename: str | None = None,
    force: bool = False,
) -> Document | None:
    """Indexa la guía local si no está ya indexada (mismo sha256)."""
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(f"No existe el PDF: {path}")
    name = filename or path.name
    digest = _sha256(path)

    existing = db.scalar(select(Document).where(Document.sha256 == digest))
    if existing is not None and not force:
        return existing

    pages = extract_pdf_pages(path)
    if not pages:
        logger.warning("El PDF %s no tiene texto extraíble (¿escaneado?)", name)
        return None

    chunks: list[dict[str, Any]] = []
    for page_no, text in pages:
        chunks.extend(
            chunk_page(page_no, text, settings.rag_chunk_chars, settings.rag_chunk_overlap)
        )
    if not chunks:
        return None

    logger.info("Indexando %s: %s páginas, %s chunks…", name, len(pages), len(chunks))
    vectors = _embed([c["content"] for c in chunks])

    # Reindexado: borra versiones anteriores del mismo fichero
    previous = db.scalars(select(Document).where(Document.filename == name)).all()
    for old in previous:
        db.delete(old)
    db.flush()

    document = Document(
        filename=name,
        sha256=digest,
        pages=len(pages),
        chunks=len(chunks),
        status="ready",
        created_at=utcnow(),
    )
    db.add(document)
    db.flush()
    db.add_all(
        [
            DocumentChunk(
                id=new_uuid(),
                document_id=document.id,
                chunk_index=index,
                page=chunk["page"],
                content=chunk["content"],
                embedding=vector,
            )
            for index, (chunk, vector) in enumerate(zip(chunks, vectors, strict=True))
        ]
    )
    db.commit()
    db.refresh(document)
    logger.info("PDF %s indexado correctamente (%s chunks)", name, len(chunks))
    return document


def ensure_guide_ingested(force: bool = False) -> Document | None:
    """Indexa la guía local configurada si aún no está en pgvector (idempotente)."""
    with _ingest_lock:
        path = settings.guide_pdf_path
        if not path.is_file():
            logger.warning("No encuentro la guía local en %s (file_search no tendrá datos)", path)
            return None
        db = SessionLocal()
        try:
            return ingest_pdf(db, path, filename=path.name, force=force)
        except Exception:  # noqa: BLE001
            db.rollback()
            raise
        finally:
            db.close()


def list_documents(db: Session) -> list[Document]:
    return list(
        db.scalars(
            select(Document)
            .where(Document.status == "ready")
            .order_by(Document.created_at)
        ).all()
    )


# --------------------------------------------------------------------------- búsqueda


def search(
    db: Session,
    query: str,
    *,
    top_k: int | None = None,
    min_score: float = 0.15,
) -> list[dict[str, Any]]:
    """Busca chunks relevantes en la guía local (distancia coseno en pgvector)."""
    query = query.strip()
    if not query:
        return []

    # Si aún no hay nada indexado (p. ej. primer arranque), intenta indexar la guía.
    has_docs = db.scalar(select(func.count()).select_from(Document)) or 0
    if not has_docs:
        try:
            ensure_guide_ingested()
        except Exception:  # noqa: BLE001
            logger.exception("No se pudo indexar la guía local automáticamente")

    qvec = _embed([query], query=True)[0]
    distance = DocumentChunk.embedding.cosine_distance(qvec).label("distance")
    stmt = (
        select(DocumentChunk, Document, distance)
        .join(Document, Document.id == DocumentChunk.document_id)
        .where(Document.status == "ready")
        .order_by(distance)
        .limit(top_k or settings.rag_top_k)
    )

    out: list[dict[str, Any]] = []
    for chunk, document, dist in db.execute(stmt).all():
        score = 1.0 - float(dist)
        if score < min_score:
            continue
        out.append(
            {
                "filename": document.filename,
                "page": chunk.page,
                "chunk_index": chunk.chunk_index,
                "content": chunk.content,
                "score": round(score, 4),
            }
        )
    return out
