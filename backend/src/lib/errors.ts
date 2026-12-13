import type { ErrorRequestHandler } from "express";
import type { ApiError } from "@app/shared";
import { ZodError } from "zod";

type Code = ApiError["error"]["code"];

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: Code,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string) => new HttpError(400, "VALIDATION", msg);
export const unauthorized = (msg = "Please log in.") => new HttpError(401, "UNAUTHORIZED", msg);
export const notFound = (msg = "Not found.") => new HttpError(404, "NOT_FOUND", msg);
export const conflict = (msg: string) => new HttpError(409, "CONFLICT", msg);

/** "Email: Invalid email." — readable sentences instead of dotted paths and raw issue dumps. */
function friendlyIssue(i: ZodError["issues"][number]): string {
  const field = String(i.path[i.path.length - 1] ?? "");
  const label = field.charAt(0).toUpperCase() + field.slice(1).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const text = i.message.endsWith(".") ? i.message : `${i.message}.`;
  return label ? `${label}: ${text}` : text;
}

/** Final Express error handler. Never leaks internals or document content in messages. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    const body: ApiError = { error: { code: err.code, message: err.message } };
    res.status(err.status).json(body);
    return;
  }
  if (err instanceof ZodError) {
    const msg = err.issues.map(friendlyIssue).join(" ");
    const body: ApiError = { error: { code: "VALIDATION", message: msg } };
    res.status(400).json(body);
    return;
  }
  // body-parser and similar errors carry an HTTP status; they're client errors, not crashes.
  const status = (err as { status?: unknown })?.status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    // Only JSON bodies reach here; oversized uploads are mapped to FILE_TOO_LARGE in documents/routes.ts.
    const body: ApiError = { error: { code: "VALIDATION", message: status === 413 ? "Request is too large." : "Invalid request." } };
    res.status(status).json(body);
    return;
  }
  // Log only name/message/stack — never request bodies (could contain passwords or document text).
  console.error(err instanceof Error ? (err.stack ?? `${err.name}: ${err.message}`) : "non-Error thrown");
  const body: ApiError = { error: { code: "INTERNAL", message: "Something went wrong." } };
  res.status(500).json(body);
};
