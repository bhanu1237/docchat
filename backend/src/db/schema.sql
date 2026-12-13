-- Applied automatically on backend startup (idempotent).
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS documents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL,
  mime_type   TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('processing', 'ready', 'failed')),
  error       TEXT,
  page_count  INT,
  chunk_count INT,
  version     INT NOT NULL DEFAULT 1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS documents_user_idx ON documents(user_id);

-- user_id is duplicated here on purpose: every vector search filters on it directly.
CREATE TABLE IF NOT EXISTS chunks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chunk_index INT NOT NULL,
  page_number INT NOT NULL,
  content     TEXT NOT NULL,
  embedding   VECTOR(1536) NOT NULL
);
CREATE INDEX IF NOT EXISTS chunks_user_idx ON chunks(user_id);
CREATE INDEX IF NOT EXISTS chunks_document_idx ON chunks(document_id);
-- Deliberately NO approximate (HNSW/IVFFlat) index: pgvector applies the WHERE user_id filter
-- after the approximate search, so a user's relevant chunks can be silently dropped when many
-- users share the table. An exact scan over one user's chunks (via chunks_user_idx) is fast at
-- this scale (tens of thousands of chunks) and always correct.
DROP INDEX IF EXISTS chunks_embedding_idx;

-- One row per question/answer exchange. citations holds snippets copied from documents,
-- so deleting or replacing a document must also delete turns that cite it.
CREATE TABLE IF NOT EXISTS chat_turns (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question   TEXT NOT NULL,
  answer     TEXT NOT NULL,
  answered   BOOLEAN NOT NULL,
  citations  JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_turns_user_idx ON chat_turns(user_id, created_at);
CREATE INDEX IF NOT EXISTS chat_turns_citations_idx ON chat_turns USING gin (citations jsonb_path_ops);
