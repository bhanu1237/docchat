# Roadmap: good-to-have features

Everything here is a proposal. None of it is implemented. Current weaknesses are in `challenges.md`.
Size: **S** small, **M** medium, **L** large. ⚠ means it conflicts with a current rule in `AGENTS.md`.

## Next

| Idea | Why it helps | Touches | Size |
|---|---|---|---|
| Ask within selected documents | Fewer wrong-file answers | `ChatRequest`, `rag/retrieve.ts`, chat page | M |
| Stream the answer | Less waiting on a blank screen. Text must be held back or withdrawn if citation checks fail | `lib/gemini.ts`, `chat/routes.ts`, `lib/api.ts` | M |
| Thumbs up/down on answers | Shows which questions fail, and gives data for tuning `MIN_SCORE` | `schema.sql`, chat route, `TurnView` | S |
| Retrieval evaluation set | Catches accuracy drops when the model or chunking changes | new test script, `docs/samples/` | M |
| Duplicate upload warning (content hash) | Avoids repeated sources and wasted embedding calls | `documents` table, `documents/routes.ts` | S |
| Ingest progress and retry message | Users see why a large file is slow | `ingest.ts`, `DocumentDTO`, documents page | S |
| Export a conversation (Markdown) | Answers and sources can be shared | chat page | S |
| Search and sort the document list | Needed well before the per-user document limit | documents page | S |

## Later

| Idea | Why it helps | Touches | Size |
|---|---|---|---|
| Separate conversations | Keeps topics apart and makes follow-up support cleaner | new table, chat routes, shared types, UI | M |
| Open the cited passage in context | Users can check an answer without finding the file | new route filtered by `user_id`, `CitationCard` | M |
| Folders or tags | Organises documents and narrows search | schema, documents and chat routes, UI | M |
| Re-ranking retrieved chunks | Better passages reach the model, at an extra call per question | `rag/answer.ts` | M |
| More file types (CSV, XLSX, PPTX, HTML) | Covers more of what users keep. Likely needs new parsers ⚠ | `filetype.ts`, `extract.ts` | M |
| Usage view and per-user budgets | Shows API use and stops one user using the whole quota | `lib/limits.ts`, new table, UI | M |
| Password reset and email verification | Account recovery. Needs an email service ⚠ | `auth/`, schema | M |
| Answer in the user's language | Helps non-English documents and questions; needs testing | `rag/prompt.ts`, chunk sizing | S |

## Much later

| Idea | Why it helps | Touches | Size |
|---|---|---|---|
| Shared workspaces with roles | Teams can query common documents. Changes the tenant isolation rule ⚠ | every query, schema, auth | L |
| Connectors (Drive, email, and similar) | Documents stay in sync without manual upload. Likely needs background jobs ⚠ | new module, ingest | L |
| Encrypt chunk text at rest | Limits damage from a database leak | `ingest.ts`, `retrieve.ts`, key management | L |
| Audit log of access and deletion | Evidence for privacy requests. Must not log document content | new table, routes | M |
| Pluggable or local models | Keeps text on your own server. Changes the Gemini-only stack ⚠ | `lib/gemini.ts`, `rag/`, re-embedding | L |

## Hardening
| Item | Why it matters |
|---|---|
| Keep version history and switch over only when a replace succeeds | A failed replace loses the old version |
| Short-lived tokens with refresh and revocation | A session stays valid for 7 days, even after logout |
| Send the best-matching passage with each citation | Snippets can miss the relevant part of a chunk |
| Versioned migrations, shared queue and rate limits | Needed to run more than one backend |
| Login lockout; signup that doesn't reveal registered emails | Slows account attacks |
| Sharper stale-answer detection, random prompt delimiters | Lower-risk safety gaps |
| Section labels for DOCX, TXT and MD citations | They all show page 1 |
| Accessibility pass and shared signed-in layout | Usability |
| Account deletion | Users can't remove their account |
| Concurrency tests on real Postgres, frontend tests | Locking and UI are untested |
| Compiled backend, CI, linting | Safer releases |
| Structured logs, metrics, `MIN_SCORE` tuning, CJK chunk sizing | Needed to run it well in production |
