import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { AuthResponse, MeResponse } from "@app/shared";
import { query } from "../lib/db.ts";
import { conflict, unauthorized } from "../lib/errors.ts";
import { requireAuth, getUserId } from "./middleware.ts";
import { authLimiter } from "../lib/limits.ts";
import { clearSessionCookie, setSessionCookie } from "./session.ts";

const BCRYPT_COST = 12;

const emailField = z.string().trim().toLowerCase().max(254).email();

export const authSchema = z.object({
  email: emailField,
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(200)
    // bcrypt silently ignores bytes past 72, so longer passwords would be weaker than they look.
    .refine((p) => Buffer.byteLength(p) <= 72, "Password must be at most 72 bytes (long or non-ASCII passwords count more)."),
});

// No length rules: a wrong login must always be a 401, never a 400 that hints at the password policy.
export const loginSchema = z.object({
  email: emailField,
  password: z.string().max(200),
});

// Compared against when the email is unknown so both login failures cost about the same.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= bcrypt.hash("not-a-real-password", BCRYPT_COST));

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
}

export const authRouter = Router();

authRouter.post("/signup", authLimiter, async (req, res) => {
  const { email, password } = authSchema.parse(req.body);
  const hash = await bcrypt.hash(password, BCRYPT_COST);
  try {
    const { rows } = await query<{ id: string; email: string }>(
      "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email",
      [email, hash],
    );
    const user = rows[0]!;
    setSessionCookie(res, user.id);
    const body: AuthResponse = { user: { id: user.id, email: user.email } };
    res.status(201).json(body);
  } catch (err) {
    // Unique violation; catching beats a pre-check, which races.
    if ((err as { code?: string }).code === "23505") {
      throw conflict("An account with this email already exists.");
    }
    throw err;
  }
});

authRouter.post("/login", authLimiter, async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const { rows } = await query<UserRow>(
    "SELECT id, email, password_hash FROM users WHERE email = $1",
    [email],
  );
  const row = rows[0];
  const ok = await bcrypt.compare(password, row?.password_hash ?? (await getDummyHash()));
  if (!row || !ok) throw unauthorized("Invalid email or password.");
  setSessionCookie(res, row.id);
  const body: AuthResponse = { user: { id: row.id, email: row.email } };
  res.json(body);
});

authRouter.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const { rows } = await query<{ id: string; email: string }>(
    "SELECT id, email FROM users WHERE id = $1",
    [getUserId(req)],
  );
  const user = rows[0];
  if (!user) {
    clearSessionCookie(res);
    throw unauthorized();
  }
  const body: MeResponse = { user: { id: user.id, email: user.email } };
  res.json(body);
});
