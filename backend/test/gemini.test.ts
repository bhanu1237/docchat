import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.GEMINI_API_KEY = "test-key";
  process.env.JWT_SECRET = "test-secret-for-gemini-tests-at-least-32-chars";
});

import { geminiPost, geminiTuning } from "../src/lib/gemini.ts";
import { HttpError } from "../src/lib/errors.ts";

const original = { ...geminiTuning };

beforeEach(() => {
  Object.assign(geminiTuning, { timeoutMs: 50, backoffBaseMs: 1, maxWaitMs: 50 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  Object.assign(geminiTuning, original);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ok = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });

describe("geminiPost resilience", () => {
  it("times out a fetch that never resolves and reports AI_UNAVAILABLE", async () => {
    const fetchMock = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => init?.signal?.addEventListener("abort", () => rej(init.signal!.reason))),
    );
    vi.stubGlobal("fetch", fetchMock);
    const started = Date.now();
    const err = await geminiPost("models/m:generateContent", {}, 1).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
    expect(fetchMock).toHaveBeenCalledTimes(2); // first try + one retry
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("times out even when fetch ignores the abort signal", async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {})); // never settles, signal ignored
    vi.stubGlobal("fetch", fetchMock);
    const started = Date.now();
    await expect(geminiPost("models/m:generateContent", {}, 1)).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("retries a network error and then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(ok({ fine: true }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(geminiPost("models/m:generateContent", {}, 1)).resolves.toEqual({ fine: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up with 503 once retries are exhausted", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(geminiPost("models/m:generateContent", {}, 2)).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("honours Retry-After (capped)", async () => {
    geminiTuning.backoffBaseMs = 1;
    geminiTuning.maxWaitMs = 80;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 429, headers: { "retry-after": "3600" } }))
      .mockResolvedValueOnce(ok({ fine: true }));
    vi.stubGlobal("fetch", fetchMock);
    const started = Date.now();
    await expect(geminiPost("models/m:generateContent", {}, 1)).resolves.toEqual({ fine: true });
    // Waited roughly the cap (not 1 ms backoff, not an hour).
    expect(Date.now() - started).toBeGreaterThanOrEqual(70);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("does not retry other 4xx errors", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(geminiPost("models/m:generateContent", {}, 3)).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
