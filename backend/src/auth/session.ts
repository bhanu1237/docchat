import type { Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../lib/env.ts";

export const COOKIE_NAME = "session";
export const SESSION_SECONDS = 7 * 24 * 60 * 60;

/** Signs a session token. Secret is read lazily so tests can set it before the first call. */
export function signSession(userId: string): string {
  return jwt.sign({ sub: userId }, env.JWT_SECRET, { algorithm: "HS256", expiresIn: SESSION_SECONDS });
}

/** Returns the user id from a valid token, or null for anything invalid/expired/tampered. */
export function verifySession(token: unknown): string | null {
  if (typeof token !== "string" || token.length === 0) return null;
  try {
    // Pinning the algorithm prevents alg=none / key-confusion downgrade attacks.
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    if (typeof payload === "string") return null;
    return typeof payload.sub === "string" && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

function cookieBase() {
  return { httpOnly: true, sameSite: "lax" as const, secure: env.COOKIE_SECURE, path: "/" };
}

export function setSessionCookie(res: Response, userId: string): void {
  res.cookie(COOKIE_NAME, signSession(userId), { ...cookieBase(), maxAge: SESSION_SECONDS * 1000 });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, cookieBase());
}
