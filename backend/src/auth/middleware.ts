import type { RequestHandler } from "express";
import { unauthorized } from "../lib/errors.ts";
import { verifySession } from "./session.ts";

/** Verifies the "session" cookie and sets req.userId, else 401. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  const userId = verifySession(req.cookies?.session);
  if (!userId) return next(unauthorized());
  req.userId = userId;
  next();
};

/** Returns req.userId or throws 401. Use in every handler instead of reading req.userId directly. */
export function getUserId(req: { userId?: string }): string {
  if (!req.userId) throw unauthorized();
  return req.userId;
}
