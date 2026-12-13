import { z } from "zod";

// Empty strings count as unset so `TOP_K=` in a .env file falls back to the default
// instead of silently becoming 0 (Number("") === 0).
const unsetIfEmpty = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

function num(rule: string, schema: z.ZodNumber, def: number) {
  // Non-numeric strings must fail rather than coerce to NaN/0.
  return z.preprocess(
    (v) => {
      v = unsetIfEmpty(v);
      return typeof v === "string" ? (/^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : v) : v;
    },
    schema.default(def).describe(rule),
  );
}

const bool = z.preprocess(
  (v) => {
    v = unsetIfEmpty(v);
    if (typeof v !== "string") return v;
    const s = v.trim().toLowerCase();
    if (s === "true" || s === "1") return true;
    if (s === "false" || s === "0") return false;
    return v;
  },
  z.boolean().optional(),
);

const str = (def: string) => z.preprocess(unsetIfEmpty, z.string().default(def));

const schema = z.object({
  NODE_ENV: z.preprocess(unsetIfEmpty, z.string().optional()),
  DATABASE_URL: z.preprocess(unsetIfEmpty, z.string().optional()),
  EMBEDDING_MODEL: str("gemini-embedding-001"),
  CHAT_MODEL: str("gemini-3.5-flash-lite"),
  TOP_K: num("an integer from 1 to 20", z.number().int().min(1).max(20), 6),
  MIN_SCORE: num("a number from 0 to 1", z.number().min(0).max(1), 0.3),
  BACKEND_PORT: num("an integer from 1 to 65535", z.number().int().min(1).max(65535), 4000),
  COOKIE_SECURE: bool,
});

export interface ParsedEnv {
  DATABASE_URL: string;
  EMBEDDING_MODEL: string;
  CHAT_MODEL: string;
  TOP_K: number;
  MIN_SCORE: number;
  PORT: number;
  IS_PROD: boolean;
  COOKIE_SECURE: boolean;
  MAX_UPLOAD_BYTES: number;
  EMBEDDING_DIMENSIONS: number;
}

const COOKIE_SECURE_RULE = 'must be "true", "false", "1" or "0"';
const RULES: Record<string, string> = {
  TOP_K: "must be an integer from 1 to 20",
  MIN_SCORE: "must be a number from 0 to 1",
  BACKEND_PORT: "must be an integer from 1 to 65535",
  COOKIE_SECURE: COOKIE_SECURE_RULE,
};

/**
 * Pure: validates the non-secret config. Error messages name the variable and the rule only,
 * never the offending value, in case someone pastes a secret into the wrong variable.
 * Secrets (GEMINI_API_KEY, JWT_SECRET) stay lazy in `env` below.
 */
export function parseEnv(source: NodeJS.ProcessEnv): ParsedEnv {
  const r = schema.safeParse(source);
  if (!r.success) {
    const lines = r.error.issues.map((i) => {
      const name = String(i.path[0] ?? "env");
      return `${name} ${RULES[name] ?? "is invalid"}`;
    });
    throw new Error(`Invalid configuration (see .env.example): ${[...new Set(lines)].join("; ")}`);
  }
  const d = r.data;
  const IS_PROD = d.NODE_ENV === "production";
  if (IS_PROD && !d.DATABASE_URL) {
    throw new Error("Invalid configuration (see .env.example): DATABASE_URL is required when NODE_ENV=production");
  }
  return {
    DATABASE_URL: d.DATABASE_URL ?? "postgres://rag:rag@localhost:5432/rag",
    EMBEDDING_MODEL: d.EMBEDDING_MODEL,
    CHAT_MODEL: d.CHAT_MODEL,
    TOP_K: d.TOP_K,
    MIN_SCORE: d.MIN_SCORE,
    PORT: d.BACKEND_PORT,
    IS_PROD,
    COOKIE_SECURE: d.COOKIE_SECURE ?? IS_PROD,
    MAX_UPLOAD_BYTES: 20 * 1024 * 1024,
    EMBEDDING_DIMENSIONS: 1536,
  };
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name} (see .env.example)`);
  return v;
}

const parsed = parseEnv(process.env);

export const env = {
  // Secrets are read lazily so tests can set them after import.
  get GEMINI_API_KEY() {
    return required("GEMINI_API_KEY");
  },
  get JWT_SECRET() {
    const s = required("JWT_SECRET");
    if (s.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
    return s;
  },
  ...parsed,
};
