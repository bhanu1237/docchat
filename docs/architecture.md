# Architecture

## Flow
```
Upload:   file → type check → extract text → chunk → embed → Postgres (pgvector)
Question: embed → top chunks for this user → score filter → Gemini → check citations → answer
```

- The browser talks only to Next.js, which proxies `/api/*` to Express.
- Upload returns at once. Processing runs in the background and the page polls for status.
- Chunks are about 800 tokens with 100 overlap and never cross pages. DOCX, TXT and MD count as one page.
- If no chunk scores high enough, the model isn't called and the answer is "not found".

The API is defined in [shared/types.ts](../shared/types.ts) and the tables in [schema.sql](../backend/src/db/schema.sql).

## Design decisions
| Decision | Reason |
|---|---|
| No vector index | The user filter runs after an approximate search and can silently drop results. Exact search per user is fast enough for now. |
| Refuse rather than guess | Uncited, truncated or badly cited replies become "not found". |
| Original files are not kept | Delete means gone. The cost is that a failed replace can't be undone. |
| Same-origin proxy | The session cookie works without CORS. |
| Gemini over plain `fetch` | No SDK; timeouts and retries live in one file. |
| Processing and rate limits in memory | Simple, but limited to a single backend instance. |

## Delete and replace
Both remove the document's chunks and every saved answer that cites it. A version check stops a late background job from restoring old content, and an answer is discarded if a cited document changes while it's being written.

## Security
- Every query is filtered by the signed-in user. Another user's document returns 404.
- Sessions are httpOnly cookies holding a 7-day JWT. Passwords are hashed with bcrypt.
- Login, chat and uploads are rate limited ([limits.ts](../backend/src/lib/limits.ts)).
- Document text is treated as untrusted data in prompts. This lowers prompt-injection risk but doesn't remove it.
- Logs hold method, path, status and timing, never content or keys.

## Before deploying
- Serve over HTTPS and set `COOKIE_SECURE=true` (`docker-compose.yml` sets it to `false`).
- Change the database password in `docker-compose.yml` and don't publish the database port.
- For HSTS, `ENABLE_HSTS=true` must be set when the frontend is built, so add it as a build argument in the frontend Dockerfile.
- Run `npm audit --omit=dev`. The last full audit reported 6 advisories (2 critical, 2 high) that haven't been triaged.
