"""PDF ingestion (extract, chunk, embed, store) and semantic search for Mkulima AI."""
import heapq
import io
import json
import math
import re
import threading
from array import array
from datetime import UTC, datetime
from operator import mul

from fastapi import HTTPException
from openai import OpenAI
from pypdf import PdfReader

from app.core.config import settings
from app.data_access.database import database
from app.mkulima.models import EvidenceStatus, KnowledgeDocument

EMBEDDING_MODEL = "text-embedding-3-small"
EMBEDDING_DIMENSIONS = 512
EMBEDDING_BATCH = 100
MAX_PDF_BYTES = 15 * 1024 * 1024
MAX_PAGES = 300
CHUNK_CHARS = 2400
CHUNK_OVERLAP = 300
MIN_CHUNK_CHARS = 20
SEARCH_LIMIT = 6

DOCUMENT_COLUMNS = ("id, title, filename, source_name, source_date, coverage, evidence_status, "
                    "pages, chunk_count, created_at")


def require_api_key() -> None:
    if not settings.openai_api_key:
        raise HTTPException(status_code=503, detail="Mkulima AI is not configured. Set OPENAI_API_KEY on the backend.")


def embed(texts: list[str]) -> list[array]:
    """Unit-length float32 vectors, so a dot product is the cosine similarity."""
    require_api_key()
    client = OpenAI(api_key=settings.openai_api_key, timeout=60, max_retries=2)
    vectors: list[array] = []
    for start in range(0, len(texts), EMBEDDING_BATCH):
        response = client.embeddings.create(model=EMBEDDING_MODEL, dimensions=EMBEDDING_DIMENSIONS,
                                            input=texts[start:start + EMBEDDING_BATCH])
        for item in response.data:
            norm = math.sqrt(sum(value * value for value in item.embedding)) or 1.0
            vectors.append(array("f", (value / norm for value in item.embedding)))
    return vectors


def extract_pages(data: bytes) -> list[str]:
    if not data.startswith(b"%PDF-"):
        raise HTTPException(status_code=422, detail="Upload a PDF file.")
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(status_code=413, detail="The PDF is larger than 15 MB.")
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            reader.decrypt("")
        if len(reader.pages) > MAX_PAGES:
            raise HTTPException(status_code=422, detail=f"The PDF has more than {MAX_PAGES} pages.")
        return [page.extract_text() or "" for page in reader.pages]
    except HTTPException:
        raise
    except Exception as exc:  # Untrusted file: any parser failure is a bad upload.
        raise HTTPException(status_code=422, detail="This PDF could not be read. It may be damaged or password-protected.") from exc


def chunk_pages(pages: list[str]) -> list[tuple[int, str]]:
    """Overlapping passages that never cross a page, so every citation has one page number."""
    chunks: list[tuple[int, str]] = []
    for number, raw in enumerate(pages, start=1):
        text = re.sub(r"\s+", " ", raw).strip()
        start = 0
        while start < len(text):
            end = min(start + CHUNK_CHARS, len(text))
            if end < len(text):
                space = text.rfind(" ", start + CHUNK_CHARS // 2, end)
                end = space if space > 0 else end
            passage = text[start:end].strip()
            if len(passage) >= MIN_CHUNK_CHARS:
                chunks.append((number, passage))
            if end >= len(text):
                break
            start = max(end - CHUNK_OVERLAP, start + 1)
    return chunks


def ingest(data: bytes, *, filename: str, title: str, source_name: str, source_date: str, coverage: str,
           evidence_status: EvidenceStatus, uploaded_by: int) -> KnowledgeDocument:
    pages = extract_pages(data)
    chunks = chunk_pages(pages)
    if not chunks:
        raise HTTPException(status_code=422, detail="No text was found in this PDF. Scanned PDFs need text recognition (OCR) before upload.")
    # The title gives each passage its document context in the embedding.
    vectors = embed([f"{title}\n{passage}" for _, passage in chunks])
    with database() as connection:
        document_id = connection.execute(
            """INSERT INTO mkulima_documents(title, filename, source_name, source_date, coverage, evidence_status,
               pages, chunk_count, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (title, filename[:200], source_name, source_date, coverage, evidence_status, len(pages), len(chunks),
             uploaded_by, datetime.now(UTC).isoformat()),
        ).lastrowid
        for (page, passage), vector in zip(chunks, vectors, strict=True):
            connection.execute("INSERT INTO mkulima_chunks(document_id, page, content, embedding) VALUES (?,?,?,?)",
                               (document_id, page, passage, json.dumps([round(value, 6) for value in vector])))
        row = connection.execute(f"SELECT {DOCUMENT_COLUMNS} FROM mkulima_documents WHERE id=?", (document_id,)).fetchone()
    return KnowledgeDocument(**dict(row))


def list_documents() -> list[KnowledgeDocument]:
    with database() as connection:
        rows = connection.execute(f"SELECT {DOCUMENT_COLUMNS} FROM mkulima_documents ORDER BY created_at DESC").fetchall()
    return [KnowledgeDocument(**dict(row)) for row in rows]


def delete_document(document_id: int) -> None:
    with database() as connection:  # Chunks go with it: ON DELETE CASCADE.
        if connection.execute("DELETE FROM mkulima_documents WHERE id=?", (document_id,)).rowcount == 0:
            raise HTTPException(status_code=404, detail="Document not found.")


# In-process copy of every chunk vector. The signature changes whenever a document
# is added or removed (in this or another process), which reloads the index.
_index_lock = threading.Lock()
_index: tuple[tuple, list[int], list[array]] = ((), [], [])


def _load_index() -> tuple[list[int], list[array]]:
    global _index
    with database() as connection:
        state = connection.execute("SELECT COUNT(*) AS documents, MAX(created_at) AS latest FROM mkulima_documents").fetchone()
        signature = (settings.database_url, state["documents"], state["latest"])
        with _index_lock:
            if _index[0] == signature:
                return _index[1], _index[2]
        rows = connection.execute("SELECT id, embedding FROM mkulima_chunks").fetchall()
    ids = [row["id"] for row in rows]
    vectors = [array("f", json.loads(row["embedding"])) for row in rows]
    with _index_lock:
        _index = (signature, ids, vectors)
    return ids, vectors


def search(query: str, limit: int = SEARCH_LIMIT) -> list[dict]:
    """The passages most similar to the query, best first, with their document provenance."""
    ids, vectors = _load_index()
    if not ids:
        return []
    target = embed([query])[0]
    best = heapq.nlargest(limit, zip((sum(map(mul, target, vector)) for vector in vectors), ids))
    if not best:
        return []
    scores = {chunk_id: score for score, chunk_id in best}
    with database() as connection:
        rows = connection.execute(
            f"""SELECT c.id, c.page, c.content, d.id AS document_id, d.title, d.source_name, d.source_date,
                d.coverage, d.evidence_status FROM mkulima_chunks c JOIN mkulima_documents d ON d.id=c.document_id
                WHERE c.id IN ({",".join("?" * len(scores))})""",
            tuple(scores),
        ).fetchall()
    hits = [{**dict(row), "score": round(scores[row["id"]], 3)} for row in rows]
    return sorted(hits, key=lambda hit: hit["score"], reverse=True)
