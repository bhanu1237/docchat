import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { db } from "./helpers/pglitePg.ts";
import { createApp } from "../src/app.ts";
import { signSession } from "../src/auth/session.ts";
import { semaphore } from "../src/lib/limits.ts";
import { HttpError } from "../src/lib/errors.ts";
import { geminiPost } from "../src/lib/gemini.ts";

vi.hoisted(() => {
  process.env.JWT_SECRET = "test-secret-for-db-tests-at-least-32-chars";
});

vi.mock("pg", async () => (await import("./helpers/pglitePg.ts")).pgMock);

// Document embedding never resolves, so accepted uploads stay in the ingest slots/queue.
vi.mock("../src/lib/gemini.ts", () => ({
  CHAT_RETRIES: 1,
  INGEST_RETRIES: 1,
  geminiPost: vi.fn(() => new Promise(() => {})),
  generateText: vi.fn(async () => ({ text: "x", complete: true })),
}));

const app = createApp();
let cookie: string;
let userId: string;

beforeEach(async () => {
  await db.exec("TRUNCATE users CASCADE");
  const { rows } = await db.query<{ id: string }>(
    "INSERT INTO users (email, password_hash) VALUES ('u@example.test', 'x') RETURNING id",
  );
  userId = rows[0]!.id;
  cookie = `session=${signSession(userId)}`;
});

afterAll(async () => {
  await db.close();
});

const post = (text: string) =>
  request(app).post("/api/documents").set("Cookie", cookie).attach("file", Buffer.from(text), "d.txt");

// Runs before the backpressure test, whose never-resolving ingests occupy the slots for the rest of the file.
describe("ingest failure", () => {
  it("marks the document failed with a friendly message when Gemini is unavailable", async () => {
    vi.mocked(geminiPost).mockRejectedValueOnce(new HttpError(503, "AI_UNAVAILABLE", "busy"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post("some text to embed")).status).toBe(202);

    type Doc = { status: string; error: string | null };
    let doc: Doc | undefined;
    for (let i = 0; i < 50; i++) {
      const res = await request(app).get("/api/documents").set("Cookie", cookie);
      doc = (Array.isArray(res.body) ? res.body : res.body.documents)?.[0];
      if (doc && doc.status !== "processing") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(doc?.status).toBe("failed");
    expect(doc?.error).toBe("The AI service was busy. Please upload the file again in a moment.");
  });
});

describe("upload backpressure", () => {
  it("answers 503 BUSY when the ingest queue is full, without creating a document", async () => {
    // 2 running + 20 queued = 22 accepted; the next one is refused.
    for (let i = 0; i < 22; i++) expect((await post(`alpha ${i}`)).status).toBe(202);

    const res = await post("alpha one too many");
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("BUSY");

    const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM documents WHERE user_id = $1", [userId]);
    expect(rows[0]!.n).toBe(22);
  });
});

describe("advisory lock", () => {
  it("pg_advisory_xact_lock(hashtext(..)) works in a transaction", async () => {
    await expect(db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [userId])).resolves.toBeDefined();
  });
});

describe("semaphore", () => {
  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
  };

  it("reports full() once maxQueued tasks are waiting", async () => {
    const run = semaphore(1, { maxQueued: 2 });
    const gate = deferred();
    const tasks = [run(() => gate.promise), run(() => gate.promise), run(() => gate.promise)];
    expect(run.active()).toBe(1);
    expect(run.queued()).toBe(2);
    expect(run.full()).toBe(true);
    gate.resolve();
    await Promise.all(tasks);
    expect(run.active()).toBe(0);
    expect(run.queued()).toBe(0);
    expect(run.full()).toBe(false);
  });

  it("idle() resolves true when work drains and false on timeout", async () => {
    const run = semaphore(1);
    expect(await run.idle(10)).toBe(true);

    const gate = deferred();
    const task = run(() => gate.promise);
    expect(await run.idle(20)).toBe(false);

    const waiter = run.idle(1000);
    gate.resolve();
    await task;
    expect(await waiter).toBe(true);
  });

  it("reserve() is synchronous, so concurrent callers can't overshoot capacity", async () => {
    const run = semaphore(1, { maxQueued: 2 }); // capacity 3
    const slots = Array.from({ length: 5 }, () => run.reserve()); // a burst before any await
    expect(slots.filter(Boolean)).toHaveLength(3);
    expect(run.full()).toBe(true);

    const gate = deferred();
    const tasks = slots.filter((s) => s !== null).map((s) => s.run(() => gate.promise));
    expect(run.active()).toBe(1);
    expect(run.queued()).toBe(2);
    expect(run.reserve()).toBeNull();
    gate.resolve();
    await Promise.all(tasks);
    expect(await run.idle(10)).toBe(true);
  });

  it("release() gives a reserved place back and counts toward idle()", async () => {
    const run = semaphore(1, { maxQueued: 0 }); // capacity 1
    const slot = run.reserve()!;
    expect(run.reserve()).toBeNull();
    expect(await run.idle(10)).toBe(false); // a request holding a place is still in flight
    slot.release();
    expect(() => slot.release()).toThrow(); // each place is settled exactly once
    expect(await run.idle(10)).toBe(true);
    expect(run.reserve()).not.toBeNull();
  });

  it("hands a finished slot to the next waiter, so a newcomer can't exceed max", async () => {
    const run = semaphore(1);
    let concurrent = 0;
    let peak = 0;
    const task = async () => {
      concurrent++;
      peak = Math.max(peak, concurrent);
      await new Promise((r) => setTimeout(r, 5));
      concurrent--;
    };
    const first = run(task);
    const second = run(task); // waiting
    await first; // first's finally wakes second; a newcomer arrives in the same tick
    const third = run(task);
    await Promise.all([second, third]);
    expect(peak).toBe(1);
  });

  it("keeps running queued tasks after one fails", async () => {
    const run = semaphore(1);
    const failing = run(() => Promise.reject(new Error("boom")));
    const ok = run(async () => "ok");
    await expect(failing).rejects.toThrow("boom");
    await expect(ok).resolves.toBe("ok");
  });
});
