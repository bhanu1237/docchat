import { env } from "./env.ts";
import { HttpError } from "./errors.ts";

/**
 * Minimal Gemini REST client (no SDK). Used for both embeddings (rag/embed.ts) and answers.
 * The API key goes in a header, never the URL, so it can't leak into logs.
 */
export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
/** Retry budgets: a person is waiting on chat, so fail fast; ingestion runs in the background and can wait out rate limits. */
export const CHAT_RETRIES = 1;
export const INGEST_RETRIES = 5;

/** Mutable only so tests can shrink the waits; production code never touches it. */
export const geminiTuning = { timeoutMs: 20_000, backoffBaseMs: 1000, maxWaitMs: 10_000 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Thrown when Gemini refuses a request; `message` is safe to log (Google's error text, never our input). */
export class GeminiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const unavailable = () => new HttpError(503, "AI_UNAVAILABLE", "The AI service is busy. Please try again in a moment.");

/** Retry-After in seconds (the HTTP-date form is ignored); capped so one header can't stall a request. */
function retryAfterMs(res: Response): number | undefined {
  const secs = Number(res.headers.get("retry-after"));
  return Number.isFinite(secs) && secs > 0 ? Math.min(secs * 1000, geminiTuning.maxWaitMs) : undefined;
}

/**
 * POSTs JSON to a Gemini endpoint. Network errors, timeouts, 429 and 5xx are retried up to
 * `maxRetries` times (exponential backoff, or Retry-After when sent); once exhausted they become a
 * 503 AI_UNAVAILABLE. Other 4xx fail immediately with a GeminiError carrying Google's reason.
 */
export async function geminiPost<T>(path: string, body: unknown, maxRetries = CHAT_RETRIES): Promise<T> {
  const payload = JSON.stringify(body);
  const apiKey = env.GEMINI_API_KEY; // read outside the retry try/catch: a missing key is a config error, not a blip
  for (let attempt = 0; ; attempt++) {
    const backoff = Math.min(20_000, geminiTuning.backoffBaseMs * 2 ** attempt);
    let res: Response;
    // Explicit timer too: the abort signal only helps if fetch honours it, and a hung boot/ingest is worse than a retry.
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error("Gemini request timed out");
        err.name = "TimeoutError";
        reject(err);
        ac.abort(err); // also abort the real request
      }, geminiTuning.timeoutMs);
    });
    deadline.catch(() => {}); // never an unhandled rejection if the attempt wins the race
    try {
      // One race covers fetch and body read, so a stalled response can't hang us either.
      const attemptResult = await Promise.race([
        (async () => {
          const r = await fetch(`${GEMINI_API_BASE}/${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: payload,
            signal: ac.signal,
          });
          return r.ok ? { ok: true as const, data: (await r.json()) as T } : { ok: false as const, res: r };
        })(),
        deadline,
      ]);
      if (attemptResult.ok) return attemptResult.data;
      res = attemptResult.res;
    } catch (e) {
      // Network failure, timeout or abort (message only: never log the request).
      console.error(`Gemini ${path.split(":")[1] ?? path} network error: ${e instanceof Error ? e.name : "unknown"}`);
      if (attempt < maxRetries) {
        await sleep(backoff);
        continue;
      }
      throw unavailable();
    } finally {
      clearTimeout(timer);
    }

    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < maxRetries) {
      await sleep(retryAfterMs(res) ?? backoff);
      continue;
    }
    // Google's error body holds a status + explanation (e.g. "Quota exceeded … limit: 0"), not our input.
    let reason = "";
    try {
      const err = ((await res.json()) as { error?: { status?: string; message?: string } }).error;
      reason = [err?.status, err?.message].filter(Boolean).join(": ").slice(0, 400);
    } catch {
      // non-JSON body
    }
    const target = path.split(":")[0];
    const msg = `Gemini ${path.split(":")[1] ?? path} on ${target} failed: HTTP ${res.status}${reason ? ` (${reason})` : ""}`;
    console.error(msg);
    if (retryable) throw unavailable();
    throw new GeminiError(res.status, msg);
  }
}

interface GenerateResponse {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
}

export interface GenerateResult {
  text: string;
  /** true only when the model finished normally (not truncated, not blocked). */
  complete: boolean;
}

/** One-shot text generation with a system instruction. */
export async function generateText(system: string, user: string): Promise<GenerateResult> {
  const data = await geminiPost<GenerateResponse>(`models/${env.CHAT_MODEL}:generateContent`, {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    // Generous cap: on "thinking" models, reasoning tokens can count toward this limit,
    // and a truncated answer is discarded rather than shown.
    generationConfig: { maxOutputTokens: 4096 },
  });
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");
  return { text, complete: candidate?.finishReason === "STOP" && !data.promptFeedback?.blockReason };
}

interface ModelInfo {
  name: string; // "models/gemini-..."
  supportedGenerationMethods?: string[];
}

/**
 * Startup check: confirms CHAT_MODEL and EMBEDDING_MODEL exist for this API key, so a wrong
 * model name fails loudly at boot (with the valid options listed) instead of on the first question.
 */
export async function checkGeminiModels(): Promise<void> {
  const res = await fetch(`${GEMINI_API_BASE}/models?pageSize=1000`, {
    headers: { "x-goog-api-key": env.GEMINI_API_KEY },
    signal: AbortSignal.timeout(geminiTuning.timeoutMs), // errors propagate: main().catch exits instead of hanging boot
  });
  if (!res.ok) {
    throw new Error(`Could not list Gemini models (HTTP ${res.status}). Is GEMINI_API_KEY valid?`);
  }
  const { models = [] } = (await res.json()) as { models?: ModelInfo[] };
  const supports = (method: string) =>
    models.filter((m) => m.supportedGenerationMethods?.includes(method)).map((m) => m.name.replace(/^models\//, ""));

  const chatModels = supports("generateContent");
  const embedModels = supports("embedContent");
  const problems: string[] = [];
  if (!chatModels.includes(env.CHAT_MODEL)) {
    const flash = chatModels.filter((n) => n.includes("flash") && !/image|tts|live|audio/.test(n));
    problems.push(`CHAT_MODEL "${env.CHAT_MODEL}" is not available. Text models your key can use:\n  ${(flash.length ? flash : chatModels).join("\n  ")}`);
  }
  if (!embedModels.includes(env.EMBEDDING_MODEL)) {
    problems.push(`EMBEDDING_MODEL "${env.EMBEDDING_MODEL}" is not available. Embedding models:\n  ${embedModels.join("\n  ")}`);
  }
  if (problems.length) throw new Error(`Gemini model check failed. Fix .env:\n${problems.join("\n")}`);
  console.log(`gemini models ok: chat=${env.CHAT_MODEL} embeddings=${env.EMBEDDING_MODEL}`);
}
