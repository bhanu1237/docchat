import { describe, it, expect, beforeAll } from "vitest";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "test-secret-for-unit-tests-32chars-min";

let signSession: typeof import("../src/auth/session.ts").signSession;
let verifySession: typeof import("../src/auth/session.ts").verifySession;
let authSchema: typeof import("../src/auth/routes.ts").authSchema;
let loginSchema: typeof import("../src/auth/routes.ts").loginSchema;

beforeAll(async () => {
  // Dynamic import so the secret is set first; routes.ts imports db.ts, which only builds a lazy pool.
  ({ signSession, verifySession } = await import("../src/auth/session.ts"));
  ({ authSchema, loginSchema } = await import("../src/auth/routes.ts"));
});

describe("session tokens", () => {
  it("round-trips the user id", () => {
    expect(verifySession(signSession("user-1"))).toBe("user-1");
  });

  it("rejects a tampered token", () => {
    const t = signSession("user-1");
    const tampered = t.slice(0, -2) + (t.endsWith("aa") ? "bb" : "aa");
    expect(verifySession(tampered)).toBeNull();
  });

  it("rejects a token signed with another secret", () => {
    const t = jwt.sign({ sub: "u" }, "other-secret", { algorithm: "HS256" });
    expect(verifySession(t)).toBeNull();
  });

  it("rejects an expired token", () => {
    const t = jwt.sign({ sub: "u" }, process.env.JWT_SECRET!, { algorithm: "HS256", expiresIn: -10 });
    expect(verifySession(t)).toBeNull();
  });

  it("rejects alg=none and non-string input", () => {
    const none = jwt.sign({ sub: "u" }, "", { algorithm: "none" });
    expect(verifySession(none)).toBeNull();
    expect(verifySession(undefined)).toBeNull();
    expect(verifySession("")).toBeNull();
  });

  it("rejects a token without sub", () => {
    const t = jwt.sign({}, process.env.JWT_SECRET!, { algorithm: "HS256" });
    expect(verifySession(t)).toBeNull();
  });
});

describe("authSchema", () => {
  it("trims and lowercases email", () => {
    const r = authSchema.parse({ email: "  Foo@Example.COM ", password: "password1" });
    expect(r.email).toBe("foo@example.com");
  });

  it("rejects invalid email", () => {
    expect(authSchema.safeParse({ email: "nope", password: "password1" }).success).toBe(false);
  });

  it("rejects overlong email", () => {
    const email = "a".repeat(250) + "@x.io";
    expect(authSchema.safeParse({ email, password: "password1" }).success).toBe(false);
  });

  it("enforces password length 8-72 bytes (and 200 chars max)", () => {
    expect(authSchema.safeParse({ email: "a@b.co", password: "short" }).success).toBe(false);
    expect(authSchema.safeParse({ email: "a@b.co", password: "x".repeat(201) }).success).toBe(false);
    expect(authSchema.safeParse({ email: "a@b.co", password: "x".repeat(8) }).success).toBe(true);
    expect(authSchema.safeParse({ email: "a@b.co", password: "x".repeat(72) }).success).toBe(true);
  });

  it("rejects passwords over 72 bytes", () => {
    expect(authSchema.safeParse({ email: "a@b.co", password: "x".repeat(72) }).success).toBe(true);
    expect(authSchema.safeParse({ email: "a@b.co", password: "x".repeat(73) }).success).toBe(false);
    // 37 two-byte chars = 74 bytes but only 37 characters.
    expect(authSchema.safeParse({ email: "a@b.co", password: "é".repeat(37) }).success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("has no minimum password length", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
  });
});
