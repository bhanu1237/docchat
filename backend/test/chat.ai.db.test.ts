import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { db } from "./helpers/pglitePg.ts";

vi.hoisted(() => {
  process.env.GEMINI_API_KEY = "test-key";
  process.env.JWT_SECRET = "test-secret-for-db-tests-at-least-32-chars";
});
vi.mock("pg", async () => (await import("./helpers/pglitePg.ts")).pgMock);

import { createApp } from "../src/app.ts";
import { signSession } from "../src/auth/session.ts";
import { geminiTuning } from "../src/lib/gemini.ts";

const original = { ...geminiTuning };
beforeEach(() => {
  Object.assign(geminiTuning, { timeoutMs: 50, backoffBaseMs: 1, maxWaitMs: 10 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  Object.assign(geminiTuning, original);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/chat when Gemini is failing", () => {
  it("returns 503 AI_UNAVAILABLE after retries are exhausted", async () => {
    const { rows } = await db.query<{ id: string }>(
      "INSERT INTO users (email, password_hash) VALUES ('ai@example.test', 'x') RETURNING id",
    );
    const cookie = `session=${signSession(rows[0]!.id)}`;
    const fetchMock = vi.fn(async () => new Response("{}", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await request(createApp()).post("/api/chat").set("Cookie", cookie).send({ question: "anything?" });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("AI_UNAVAILABLE");
    expect(fetchMock).toHaveBeenCalledTimes(2); // chat budget: 1 retry
  });
});
