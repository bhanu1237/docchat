# Known challenges

Status: **mitigated** (handled in code), **partly**, or **open**. "Possible fix" items are proposals and are
NOT implemented. Current model names and limits are listed in [AGENTS.md](../AGENTS.md).

## RAG and accuracy

### 1. Whole-document calculations and summaries (open)
- **Challenge:** only the top-k chunks reach the chat model (`gemini-3.5-flash-lite` by default), so it cannot
  reliably total expenses or summarise dozens of pages. LLMs also make arithmetic mistakes.
- **Now:** no full-document mode and no calculation step. A confident answer built from partial data is possible.
- **Possible fix:** detect these questions and say they are unsupported, or summarise in stages and do sums in code.
- **Code:** `rag/retrieve.ts`, `rag/answer.ts`

### 2. Exact keywords and IDs (open)
- **Challenge:** clause numbers (`Section 4.2(b)`), SKUs or invoice IDs (`INV-9042`) can rank poorly.
- **Now:** vector search only.
- **Possible fix:** hybrid search, adding Postgres full-text or exact matching and merging the two rankings.
- **Code:** `rag/retrieve.ts`

### 3. Context split across chunks (partly)
- **Challenge:** long tables, or a clause and its exception, can be cut in half.
- **Now:** chunks overlap and cuts prefer paragraph, line, sentence, then word boundaries. Chunks never cross
  pages, so text that runs over a page break is split with no overlap. `chunk_index` is stored, but neighbouring
  chunks are not fetched.
- **Possible fix:** also retrieve the chunks either side (±1) of each hit, filtered by the same `user_id`.
- **Code:** `documents/chunk.ts`, `rag/retrieve.ts`

### 4. Follow-up questions (open)
- **Challenge:** "Does that apply during probation?" means little on its own.
- **Now:** each question is embedded and answered alone. Chat history is stored but not used.
- **Possible fix:** rewrite the question using recent turns before embedding it. This costs one more model call.
- **Code:** `chat/routes.ts`, `rag/answer.ts`

### 5. Fixed similarity threshold (partly)
- **Challenge:** one cut-off (`MIN_SCORE`, default 0.3) can drop short or jargon-heavy questions and let weak
  matches through.
- **Now:** configurable, and the model can still refuse weak sources. It has not been calibrated on real data.
- **Possible fix:** build a small set of questions with expected answers and tune against it.
- **Code:** `rag/answer.ts`, `lib/env.ts`

### 6. Embedding model lock-in (open)
- **Challenge:** stored vectors only compare with vectors from the same model.
- **Now:** switching model or dimensions means re-embedding everything. Original files are not kept, and the
  embedding model is not recorded per chunk, so changing `EMBEDDING_MODEL` with data present degrades search.
- **Possible fix:** record the model per chunk and re-embed from the stored chunk text.
- **Code:** `rag/embed.ts`, `db/schema.sql`

## Infrastructure, privacy and Docker

### 7. Document text goes to a third party (open)
- **Challenge:** "my documents are private" conflicts with using a hosted AI service.
- **Now:** files are parsed locally (`unpdf`, `mammoth`) and Postgres separates users by `user_id`. Chunk text is
  still sent to Gemini for embedding; questions and retrieved chunks are sent for answers. LlamaParse is not used.
- **Possible fix:** tell users plainly, check the data terms for your API tier, or run models locally.
- **Code:** `rag/embed.ts`, `rag/prompt.ts`, `lib/gemini.ts`

### 8. Gemini rate limits (partly)
- **Challenge:** free-tier limits can cause `429` errors.
- **Now:** embeddings are sent in batches and calls are retried with backoff (more retries for ingestion than
  chat). Two questions at once have still been seen to take much longer (see `testing.md`).
- **Possible fix:** a shared request throttle, or a higher quota.
- **Code:** `lib/gemini.ts`, `rag/embed.ts`

### 9. `pgvector` index dimension limit (mitigated)
- **Challenge:** `gemini-embedding-001` returns 3,072 dimensions by default, above the 2,000 that an HNSW index
  on `vector` supports.
- **Now:** output is cut to 1536 dimensions. There is deliberately no HNSW or IVFFlat index: filtering by
  `user_id` happens after an approximate search and can silently drop results. Search is exact per user.
- **Possible fix (at much larger scale):** iterative index scans or per-tenant partitions.
- **Code:** `rag/embed.ts`, `db/schema.sql`

### 10. No durable background job queue (partly)
- **Challenge:** parsing and embedding large files inside Express can cause timeouts or memory spikes.
- **Now:** upload returns `202` and ingestion runs afterwards, so requests do not wait for it. Concurrency,
  queue length, file size and page count are capped. It is still in the same process and held in memory: a
  restart loses queued work, and those documents are marked `failed`.
- **Possible fix:** a separate worker with a durable queue and stored uploads. This changes the current rules
  (no queues, originals never written to disk).
- **Code:** `documents/routes.ts`, `documents/ingest.ts`, `lib/limits.ts`

### 11. Docker overhead and data persistence (partly)
- **Challenge:** Docker Desktop with WSL 2 adds RAM use on a 16 GB Windows laptop next to VS Code and Chrome.
- **Now:** the named volume `dbdata` keeps tables and vectors across container restarts.
  `docker compose down -v` deletes it. There are no backups.
- **Possible fix:** run only the database in Docker (`npm run db:up`), cap WSL memory in `.wslconfig`, or use a
  hosted Postgres with pgvector.
- **Code:** `docker-compose.yml`

### 12. API billing is separate (open, by design)
- **Challenge:** consumer Claude or Gemini subscriptions do not include an API key for the app.
- **Now:** it needs a Google AI Studio API key in `.env`.
- **Possible fix:** none in code; document the key setup (see `README.md`).
- **Code:** `lib/env.ts`, `.env.example`

## Also found in the code

These were not in the original list.

### 13. Citations are not checked against the text (open)
- **Challenge:** an answer can cite a real source that does not support the sentence.
- **Now:** `[n]` numbers must exist and at least one is required. Whether the source backs the claim is not checked,
  and not every sentence is forced to carry a citation.
- **Possible fix:** require a citation per sentence and check each against its chunk.
- **Code:** `rag/prompt.ts`

### 14. A failed replace loses the old version (open)
- **Challenge:** replacing a document with a file that then fails to process leaves nothing searchable.
- **Now:** old chunks and citing chat turns are deleted before the new file is ingested.
- **Possible fix:** process the new version alongside the old one and switch over only on success.
- **Code:** `documents/routes.ts`, `documents/ingest.ts`

### 15. Scanned PDFs cannot be read (open)
- **Challenge:** photos or scans of paper documents have no selectable text.
- **Now:** a PDF with almost no text is rejected. There is no OCR.
- **Possible fix:** add an OCR step. This adds to the stack, so it needs approval.
- **Code:** `documents/extract.ts`

Paths are under `backend/src/` unless they are in the repo root.
