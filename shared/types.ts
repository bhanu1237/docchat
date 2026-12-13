/**
 * API contract shared by backend and frontend.
 * TYPES ONLY — no runtime code. Always import with `import type { ... } from "@app/shared"`.
 * All routes are under /api. Auth is an httpOnly cookie named "session" (JWT).
 */

// ---------- Errors ----------
/** Every non-2xx response has this body. */
export interface ApiError {
  error: {
    code:
      | "VALIDATION"
      | "UNAUTHORIZED"
      | "NOT_FOUND"
      | "CONFLICT"
      | "UNSUPPORTED_FILE"
      | "FILE_TOO_LARGE"
      | "RATE_LIMITED"
      | "QUOTA_EXCEEDED"
      | "AI_UNAVAILABLE" // Gemini timed out or kept failing; retry later (503)
      | "BUSY" // ingest queue is full; retry later (503)
      | "INTERNAL";
    message: string; // safe to show to the user
  };
}

// ---------- Auth ----------
export interface User {
  id: string;
  email: string;
}

/** POST /api/auth/signup and POST /api/auth/login. Signup password: 8 to 200 characters and at most 72 bytes (bcrypt limit). Login only checks the 200 maximum. */
export interface AuthRequest {
  email: string;
  password: string;
}
/** 201 (signup) / 200 (login). Sets the session cookie. Signup with an existing email → 409 CONFLICT. Bad login → 401. */
export interface AuthResponse {
  user: User;
}
/** GET /api/auth/me → 200 MeResponse, or 401 if not logged in. */
export interface MeResponse {
  user: User;
}
// POST /api/auth/logout → 204, clears cookie.

// ---------- Documents ----------
export type DocumentStatus = "processing" | "ready" | "failed";

export interface DocumentDTO {
  id: string;
  filename: string;
  mimeType: string;
  status: DocumentStatus;
  error: string | null; // user-facing reason when status === "failed"
  pageCount: number | null;
  chunkCount: number | null;
  version: number; // increments on each replace
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

/** GET /api/documents → 200 */
export interface ListDocumentsResponse {
  documents: DocumentDTO[];
}

/**
 * POST /api/documents — multipart/form-data, field name "file".
 * Accepted: .pdf, .docx, .txt, .md, .markdown. Max 20 MB.
 * → 202 { document } with status "processing". Ingestion continues in the background;
 *   poll GET /api/documents until status is "ready" or "failed".
 *
 * PUT /api/documents/:id — same body. Replaces the document with a new version:
 *   old chunks AND chat turns citing this document are deleted immediately,
 *   version increments, status → "processing". → 202 { document }
 */
export interface UploadDocumentResponse {
  document: DocumentDTO;
}

// DELETE /api/documents/:id → 204. Hard-deletes document, chunks, and chat turns citing it.
// Any :id not owned by the caller → 404 NOT_FOUND (never 403, to avoid leaking existence).

// ---------- Chat ----------
/** POST /api/chat. question: 1–2000 chars. */
export interface ChatRequest {
  question: string;
}

export interface Citation {
  /** The [n] number used in the answer text, starting at 1. */
  n: number;
  documentId: string;
  filename: string;
  pageNumber: number;
  /** The chunk text (may be trimmed to ~600 chars for display). */
  snippet: string;
  /** Cosine similarity 0..1 */
  score: number;
}

export interface ChatTurn {
  id: string;
  question: string;
  /** Answer text containing [n] markers that refer to citations[].n */
  answer: string;
  /** false when the documents did not contain the answer ("I couldn't find…") */
  answered: boolean;
  citations: Citation[];
  createdAt: string; // ISO
}

/** POST /api/chat → 200 */
export interface ChatResponse {
  turn: ChatTurn;
}

/** GET /api/chat/history → 200, oldest first */
export interface ChatHistoryResponse {
  turns: ChatTurn[];
}
// DELETE /api/chat/history → 204
