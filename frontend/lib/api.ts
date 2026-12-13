/**
 * The ONLY place the frontend talks to the backend. Pages import from here, never call fetch directly.
 * All calls are same-origin (/api/*, proxied to Express by next.config.ts), cookies included.
 */
import type {
  ApiError,
  AuthRequest,
  AuthResponse,
  ChatHistoryResponse,
  ChatResponse,
  DocumentDTO,
  ListDocumentsResponse,
  MeResponse,
  UploadDocumentResponse,
  User,
  ChatTurn,
} from "@app/shared";

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public code: ApiError["error"]["code"],
    message: string,
  ) {
    super(message);
  }
}

const NO_REDIRECT_ON_401 = ["/auth/login", "/auth/signup", "/auth/me"];

function redirectToLogin(): void {
  if (typeof window === "undefined") return; // SSR
  if (window.location.pathname === "/login") return; // avoid a redirect loop
  window.location.assign("/login");
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, { credentials: "same-origin", ...init });
  if (res.status === 204) return undefined as T;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON response
  }
  if (!res.ok) {
    // Expired/invalid session: send the user to /login. Excluded paths handle 401 themselves
    // (bad credentials; /auth/me returning 401 just means "not logged in" and callers/AuthGuard decide).
    if (res.status === 401 && !NO_REDIRECT_ON_401.includes(path)) redirectToLogin();
    const err = (body as ApiError | null)?.error;
    throw new ApiRequestError(res.status, err?.code ?? "INTERNAL", err?.message ?? `Request failed (${res.status})`);
  }
  return body as T;
}

const json = (data: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

// ---------- Auth ----------
export const api = {
  async signup(data: AuthRequest): Promise<User> {
    return (await request<AuthResponse>("/auth/signup", json(data))).user;
  },
  async login(data: AuthRequest): Promise<User> {
    return (await request<AuthResponse>("/auth/login", json(data))).user;
  },
  async logout(): Promise<void> {
    await request<void>("/auth/logout", { method: "POST" });
  },
  /** Returns null when not logged in. */
  async me(): Promise<User | null> {
    try {
      return (await request<MeResponse>("/auth/me")).user;
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 401) return null;
      throw e;
    }
  },

  // ---------- Documents ----------
  async listDocuments(): Promise<DocumentDTO[]> {
    return (await request<ListDocumentsResponse>("/documents")).documents;
  },
  async uploadDocument(file: File): Promise<DocumentDTO> {
    const form = new FormData();
    form.append("file", file);
    return (await request<UploadDocumentResponse>("/documents", { method: "POST", body: form })).document;
  },
  async replaceDocument(id: string, file: File): Promise<DocumentDTO> {
    const form = new FormData();
    form.append("file", file);
    return (await request<UploadDocumentResponse>(`/documents/${id}`, { method: "PUT", body: form })).document;
  },
  async deleteDocument(id: string): Promise<void> {
    await request<void>(`/documents/${id}`, { method: "DELETE" });
  },

  // ---------- Chat ----------
  async ask(question: string): Promise<ChatTurn> {
    return (await request<ChatResponse>("/chat", json({ question }))).turn;
  },
  async history(): Promise<ChatTurn[]> {
    return (await request<ChatHistoryResponse>("/chat/history")).turns;
  },
  async clearHistory(): Promise<void> {
    await request<void>("/chat/history", { method: "DELETE" });
  },
};

export const ACCEPTED_FILE_TYPES = ".pdf,.docx,.txt,.md,.markdown";
export const MAX_UPLOAD_MB = 20;
