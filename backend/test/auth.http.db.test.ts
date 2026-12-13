import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { db } from "./helpers/pglitePg.ts";
import { createApp } from "../src/app.ts";

// Runs before the imports above, because env.ts reads some values at import time.
vi.hoisted(() => {
  process.env.JWT_SECRET = "test-secret-for-db-tests-at-least-32-chars";
});

vi.mock("pg", async () => (await import("./helpers/pglitePg.ts")).pgMock);

const app = createApp();
const creds = { email: "user@example.test", password: "correct-horse" };

beforeEach(async () => {
  await db.exec("TRUNCATE users CASCADE");
});

afterAll(async () => {
  await db.close();
});

describe("auth over HTTP", () => {
  it("signs up (201), sets a cookie, and rejects a duplicate (409)", async () => {
    const first = await request(app).post("/api/auth/signup").send(creds);
    expect(first.status).toBe(201);
    expect(first.body.user.email).toBe(creds.email);
    expect(String(first.headers["set-cookie"])).toContain("session=");

    const dup = await request(app).post("/api/auth/signup").send(creds);
    expect(dup.status).toBe(409);
  });

  it("logs in with the right password and returns 401 for wrong ones, long or short", async () => {
    await request(app).post("/api/auth/signup").send(creds);
    expect((await request(app).post("/api/auth/login").send(creds)).status).toBe(200);
    expect((await request(app).post("/api/auth/login").send({ ...creds, password: "wrong-password" })).status).toBe(401);
    expect((await request(app).post("/api/auth/login").send({ ...creds, password: "x" })).status).toBe(401);
    expect((await request(app).post("/api/auth/login").send({ email: "nobody@example.test", password: "x" })).status).toBe(401);
  });

  it("/me needs a cookie and works with one", async () => {
    expect((await request(app).get("/api/auth/me")).status).toBe(401);
    const signup = await request(app).post("/api/auth/signup").send(creds);
    const cookie = signup.headers["set-cookie"] as unknown as string[];
    const me = await request(app).get("/api/auth/me").set("Cookie", cookie);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(creds.email);
  });

  it("logout returns 204 and clears the cookie", async () => {
    const res = await request(app).post("/api/auth/logout");
    expect(res.status).toBe(204);
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toContain("session=;");
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it("rejects passwords over 72 bytes at signup", async () => {
    const res = await request(app).post("/api/auth/signup").send({ ...creds, password: "x".repeat(73) });
    expect(res.status).toBe(400);
    const { rows } = await db.query("SELECT 1 FROM users");
    expect(rows).toHaveLength(0);
  });
});
