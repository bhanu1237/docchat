import type { Request, RequestHandler } from "express";
import { HttpError } from "./errors.ts";

/**
 * Tiny in-memory fixed-window rate limiter. Fine for a single backend process;
 * a multi-instance deployment would need a shared store (Redis).
 */
export function rateLimit(opts: { windowMs: number; max: number; key: (req: Request) => string; message: string }): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }, opts.windowMs).unref();

  return (req, _res, next) => {
    const now = Date.now();
    const k = opts.key(req);
    let entry = hits.get(k);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + opts.windowMs };
      hits.set(k, entry);
    }
    entry.count++;
    if (entry.count > opts.max) return next(new HttpError(429, "RATE_LIMITED", opts.message));
    next();
  };
}

const ip = (req: Request) => req.ip ?? "unknown";

/** Login/signup: per IP. Slows password guessing. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: 30,
  key: ip,
  message: "Too many attempts. Please wait a few minutes and try again.",
});

/** Chat: per user. Each question costs an embedding + an LLM call. */
export const chatLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  key: (req) => req.userId ?? ip(req),
  message: "You're asking questions too quickly. Please wait a moment.",
});

/** Uploads/replaces: per user. */
export const uploadLimiter = rateLimit({
  windowMs: 60 * 60_000,
  max: 60,
  key: (req) => req.userId ?? ip(req),
  message: "Upload limit reached. Please try again later.",
});

export interface Semaphore {
  <T>(fn: () => Promise<T>): Promise<T>;
  /** Tasks currently running. */
  active(): number;
  /** Tasks waiting for a slot. */
  queued(): number;
  /** True when running + waiting + reserved work has reached capacity (max + maxQueued). */
  full(): boolean;
  /**
   * Claims a place synchronously, before any await, so concurrent callers can't all pass a capacity
   * check and then overshoot. Returns null when full. The holder must call exactly one of
   * `run` (start the task in the claimed place) or `release` (give the place back, e.g. a DB error).
   */
  reserve(): Reservation | null;
  /** Resolves true once nothing is running, queued or reserved; false if `timeoutMs` passes first. */
  idle(timeoutMs: number): Promise<boolean>;
}

export interface Reservation {
  run<T>(fn: () => Promise<T>): Promise<T>;
  release(): void;
}

/**
 * Caps how many documents are extracted/embedded at once, so a burst of uploads can't exhaust memory.
 * At most `max` tasks run and at most `maxQueued` more wait (reservations count as waiting).
 */
export function semaphore(max: number, opts: { maxQueued?: number } = {}): Semaphore {
  const capacity = max + (opts.maxQueued ?? Infinity);
  let active = 0;
  let reserved = 0;
  const waiting: Array<() => void> = [];
  const idleWaiters: Array<() => void> = [];
  const isIdle = () => active === 0 && waiting.length === 0 && reserved === 0;
  const notifyIfIdle = () => {
    if (isIdle()) idleWaiters.splice(0).forEach((r) => r());
  };

  async function run<T>(fn: () => Promise<T>): Promise<T> {
    // A finishing task hands its slot straight to the next waiter (active is not decremented), so a
    // newcomer can't slip in between the wake-up and the waiter resuming and exceed `max`.
    if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else {
        active--;
        notifyIfIdle();
      }
    }
  }

  function reserve(): Reservation | null {
    if (active + waiting.length + reserved >= capacity) return null;
    reserved++;
    let used = false;
    const settle = () => {
      if (used) throw new Error("reservation already used");
      used = true;
      reserved--;
    };
    return {
      run: (fn) => {
        settle(); // synchronous hand-over: run() enqueues or starts before anything else can observe
        return run(fn);
      },
      release: () => {
        settle();
        notifyIfIdle();
      },
    };
  }

  return Object.assign(run, {
    active: () => active,
    queued: () => waiting.length,
    full: () => active + waiting.length + reserved >= capacity,
    reserve,
    idle: (timeoutMs: number) =>
      new Promise<boolean>((resolve) => {
        if (isIdle()) return resolve(true);
        const timer = setTimeout(() => {
          const k = idleWaiters.indexOf(onIdle);
          if (k >= 0) idleWaiters.splice(k, 1);
          resolve(false);
        }, timeoutMs);
        const onIdle = () => {
          clearTimeout(timer);
          resolve(true);
        };
        idleWaiters.push(onIdle);
      }),
  });
}

export const MAX_DOCUMENTS_PER_USER = 100;
