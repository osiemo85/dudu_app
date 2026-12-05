"""Tables for Mkulima AI knowledge. Embeddings are JSON float lists so the same
schema runs on SQLite and PostgreSQL without a vector extension."""

MKULIMA_SQL = """
CREATE TABLE IF NOT EXISTS mkulima_documents (
 id INTEGER PRIMARY KEY,
 title TEXT NOT NULL,
 filename TEXT NOT NULL,
 source_name TEXT NOT NULL,
 source_date TEXT NOT NULL,
 coverage TEXT NOT NULL,
 evidence_status TEXT NOT NULL CHECK(evidence_status IN ('verified','simulated','awaiting_validation')),
 pages INTEGER NOT NULL,
 chunk_count INTEGER NOT NULL,
 uploaded_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mkulima_chunks (
 id INTEGER PRIMARY KEY,
 document_id BIGINT NOT NULL REFERENCES mkulima_documents(id) ON DELETE CASCADE,
 page INTEGER NOT NULL,
 content TEXT NOT NULL,
 embedding TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS mkulima_chunks_document ON mkulima_chunks(document_id);
"""


def initialize_mkulima_schema(connection, *, postgres: bool) -> None:
    from app.data_access.database import _postgres_script, _split_sql

    for statement in (_postgres_script if postgres else _split_sql)(MKULIMA_SQL):
        connection.execute(statement)
