# AI build log

Running notes on how AI agents were used, and where they were wrong.

## Agent setup
- Orchestrator: Claude (Opus) — wrote contracts (schema, shared types, CLAUDE.md, API client), integrated, reviewed.
- Sonnet subagents — auth, ingestion, RAG pipeline, routes, tests, security review.
- Haiku subagents — frontend pages, README draft.

## Where the AI was wrong (and how it was caught)

### 1. Approximate vector index + tenant filter (caught in review of the plan)
- **What the AI proposed:** the initial plan (written by the orchestrator AI) put an HNSW index on `chunks.embedding` and filtered by `user_id` in the same query.
- **Why it's wrong:** pgvector's HNSW search returns the ~40 nearest neighbours across *all* users first, then applies `WHERE user_id = …`. With many users, one user's relevant chunks may not be in that candidate set, so the app would answer "not found" even though the answer is in their document — silently, and worse the more users sign up.
- **How it was caught:** reviewing Agent C's retrieval query against the schema and asking "what does the index actually do with the WHERE clause?"
- **Fix:** dropped the approximate index; exact search over the user's own chunks via the `user_id` index. Correct by construction, fast enough at this scale. Revisit with `hnsw.iterative_scan` or per-tenant partitioning if it grows.

### 2. Race: chat answer saved from a document deleted mid-answer (caught by an independent reviewer agent)
- **What the AI wrote:** the chat route retrieved chunks, waited several seconds for the LLM, then inserted the turn. Delete/replace cleans up turns that cite a document — but only turns that already exist.
- **Failure:** delete a document while a question about it is being answered → the answer (with quoted snippets) is saved *after* the cleanup and survives forever. Breaks "when I delete something it's gone" and "no answers from the old version".
- **How it was caught:** a separate Sonnet agent that hadn't written the code was asked to review the backend against the product's promises.
- **Fix:** record the DB clock at retrieval; at insert time lock the cited documents `FOR SHARE` and drop the answer if any were deleted or updated since.

### 3. DOCX zip bomb (same review)
- mammoth inflates the whole archive in memory; a 20 MB upload could expand to GBs and kill the server for everyone. First fixed by reading the zip central directory and rejecting archives that declare >100 MB uncompressed. PDFs are capped at 1000 pages. That first fix was itself wrong (see 4).

### 4. Zip guard trusted the archive's own numbers (caught by the production-readiness audit)
- **What the AI wrote:** the zip-bomb guard summed the uncompressed sizes *declared* in the central directory.
- **Why it's wrong:** an attacker controls those numbers. An entry can declare 1 KB and inflate to 200 MB.
- **Fix:** each entry is actually inflated with `zlib.inflateRawSync(..., { maxOutputLength })` against a shared 100 MB budget; unknown compression methods and malformed offsets are rejected. A test builds a 1 KB-declared, 200 MB-real archive and checks it is rejected with low memory.

### 5. Upload queue check could be raced (caught by an independent reviewer agent)
- **What the AI wrote:** the "queue full → 503 BUSY" check ran before the database insert, but the job was only queued after the insert finished, so simultaneous uploads could all pass the check.
- **Fix:** uploads claim a queue place synchronously (`semaphore.reserve()`) and give it back if the database step fails.
