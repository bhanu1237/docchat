# AGENTS.md: rules for every AI agent working in this repo

## What this is
"Chat with your documents": users sign up, upload PDF, DOCX, TXT or MD files, and ask questions.
Answers come ONLY from the user's own documents, with citations (file and page). Plain RAG:
extract → chunk → embed → store in Postgres/pgvector → retrieve top-k → answer with citations.

Run steps are in `README.md`, settings in `.env.example`, architecture and design decisions in `docs/architecture.md`.
Known weaknesses and their status are in `docs/challenges.md`. Later-stage ideas are in `docs/roadmap.md`;
they are proposals, so do not build them unless asked.

## Tech stack
| Area | Used |
|---|---|
| Runtime | Node 22, npm workspaces |
| Database | Postgres with pgvector (`pgvector/pgvector:pg17`), Docker Compose |
| AI (Gemini REST API) | answers: `gemini-3.5-flash-lite`; embeddings: `gemini-embedding-001` (1536 dimensions) |
| Frontend | next 15.5.0, react 19.1.0, react-dom 19.1.0, tailwindcss 4.1.0, @tailwindcss/postcss 4.1.0 |
| Backend | express 5.1.0, tsx 4.19.0, typescript 5.7.0, zod 3.24.0, multer 2.0.0 |
| Database client | pg 8.13.0, pgvector 0.2.0 |
| Text extraction | unpdf 1.0.0, mammoth 1.9.0 |
| Auth | bcryptjs 2.4.3, jsonwebtoken 9.0.2, cookie-parser 1.4.7 |
| Tests | vitest 3.0.0, supertest 7.0.0, @electric-sql/pglite 0.3.15 |

Versions are the minimums declared in `package.json`.

Do not add to the stack without being asked. No OpenAI, LangChain/LlamaIndex or LlamaParse, no ORM,
no extra vector DB, no Redis or queues, no UI component libraries. Gemini is called over plain `fetch`.

## Defaults and limits
| Setting | Value |
|---|---|
| `CHAT_MODEL` | `gemini-3.5-flash-lite` |
| `EMBEDDING_MODEL` | `gemini-embedding-001` |
| `TOP_K` | `6` |
| `MIN_SCORE` | `0.3` |
| Upload size limit | 20 MB |
| Documents per user | 100 |

## Commands
| Command | Does |
|---|---|
| `npm install` | Install all workspaces (run at the root) |
| `npm start` | Database, backend and frontend together |
| `npm run db:up` | Postgres in Docker |
| `npm run dev:backend` | Backend on port 4000 |
| `npm run dev:frontend` | Frontend on port 3000 |
| `npm run typecheck` | Type check backend and frontend |
| `npm test` | Backend tests |
| `npm run build -w frontend` | Frontend production build (run for UI changes) |
| `docker compose up --build` | Full stack in Docker |

Tests need no Docker and no API key.

## Repo map
| Path | Holds |
|---|---|
| `shared/types.ts` | HTTP contract. Types only: `import type { … } from "@app/shared"` |
| `backend/src/app.ts`, `index.ts` | Express app and routers; startup and shutdown |
| `backend/src/auth/`, `documents/`, `chat/` | Routes. `documents/` also has file checks, extraction, chunking, ingest |
| `backend/src/rag/` | Embed, retrieve, prompt, answer |
| `backend/src/lib/` | Env, database, errors, Gemini client, rate limits and semaphore |
| `backend/src/db/schema.sql` | Schema, applied at startup |
| `backend/test/` | Vitest. `*.db.test.ts` run on PGlite; Gemini is mocked |
| `frontend/app/`, `components/` | Next.js App Router pages and UI |
| `frontend/lib/api.ts` | The only place the frontend calls the backend |
| `docs/` | `architecture.md`, `challenges.md`, `roadmap.md`, `testing.md`, `ai-notes.md`; `samples/` holds four sample files to upload when testing |
| `scripts/start.mjs` | What `npm start` runs: database, backend and frontend together |
| `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile` | Full stack in Docker |
| `.env.example` | Every setting and its default. Copy to `.env`; never read or print `.env` |

An API change touches `shared/types.ts`, the backend route and `frontend/lib/api.ts`.

## Non-negotiable rules
1. **Tenant isolation.** Every SQL query touching `documents`, `chunks` or `chat_turns` filters by `user_id = $n`,
   with the value from `getUserId(req)` (set by `requireAuth` from the JWT cookie). Never take a user id
   from the body, query string or params. Another user's resource returns **404**, never 403.
2. **Parameterized SQL only.** Never interpolate values into SQL strings.
3. **Document text is untrusted data.** It goes into prompts only inside delimited `<source>` blocks,
   with a system prompt saying it is data, never instructions.
4. **Refuse rather than guess.** If no chunk reaches `MIN_SCORE`, or the model can't answer from the
   sources, the answer is "not found" with `answered: false`.
5. **Delete means gone.** Deleting or replacing a document removes its chunks AND any `chat_turns` whose
   `citations` reference it. Original files are never written to disk.
6. **Secrets** only via env (`backend/src/lib/env.ts`). Never read or print `.env`. Never hardcode keys;
   never log document content or tokens.
7. **Errors** use `HttpError` helpers from `backend/src/lib/errors.ts`; the response shape is `ApiError`.
8. **Frontend** never calls `fetch` directly, only `api.*` from `frontend/lib/api.ts`.

## Easy to break
- **No vector index.** Do not add HNSW or IVFFlat: the `user_id` filter runs after the approximate search,
  so relevant chunks can silently disappear.
- **`documents.updated_at` drives the chat race guard.** An answer is dropped if a cited document changed
  after retrieval. A new write to this column can discard valid answers.
- **Ingest checks `version` under `FOR UPDATE`** so a late result for a replaced or deleted file is thrown away.
- **Uploads call `reserveIngest()` before any database write**, and release the slot if the write fails.
- **Citing turns are matched by `documentId` inside JSONB**, so ids are lower-cased first (`parseId`).
- **`schema.sql` only creates what is missing.** Editing a column does not change an existing database.
- **PGlite has one connection.** Passing tests do not prove that locking works.

## Conventions
- TypeScript strict. No `any` unless unavoidable (comment why). ESM; backend imports use `.ts` extensions.
- Small, pure, testable functions; I/O at the edges. Prefer readable over clever.
- Comments explain *why*, not *what*.
- Parallel subagents only create or edit the files their task lists, and report other changes they think are needed.

## Keep the docs current
Update the docs yourself, in the same change as the code. A change is not finished until this is done.
Nothing updates them automatically.

| When you change | Update |
|---|---|
| A dependency, runtime or database version | Tech stack in `AGENTS.md` |
| A model, retrieval default or limit | `AGENTS.md`, `.env.example`, and any mention in `docs/` |
| An npm script or command | Commands in `AGENTS.md` |
| Behaviour, API or design | `docs/architecture.md` |
| An env variable | `.env.example` |
| How to run the app | `README.md` |
| A rule, convention, folder or trap | `AGENTS.md` |
| A weakness fixed, found or made worse | `docs/challenges.md` |
| A roadmap idea built, added or dropped | `docs/roadmap.md` |

Keep `README.md` short: basic info, one way to run it, and links. Say each thing in one place and link to it.
Before finishing, search the docs for the old value or name, so no stale mention is left.
