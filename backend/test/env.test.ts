import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/lib/env.ts";

describe("parseEnv", () => {
  it("uses defaults for an empty source", () => {
    const e = parseEnv({});
    expect(e).toMatchObject({ TOP_K: 6, MIN_SCORE: 0.3, PORT: 4000, IS_PROD: false });
  });

  it("treats empty strings as unset", () => {
    expect(parseEnv({ TOP_K: "", MIN_SCORE: "  ", BACKEND_PORT: "" }).TOP_K).toBe(6);
  });

  it.each(["abc", "1.5", "0", "21", "-1"])("rejects TOP_K=%s", (v) => {
    expect(() => parseEnv({ TOP_K: v })).toThrow(/TOP_K must be an integer from 1 to 20/);
  });

  it.each(["abc", "-0.1", "1.1", "NaN"])("rejects MIN_SCORE=%s", (v) => {
    expect(() => parseEnv({ MIN_SCORE: v })).toThrow(/MIN_SCORE must be a number from 0 to 1/);
  });

  it.each(["0", "65536", "http"])("rejects BACKEND_PORT=%s", (v) => {
    expect(() => parseEnv({ BACKEND_PORT: v })).toThrow(/BACKEND_PORT/);
  });

  it("parses valid values", () => {
    const e = parseEnv({ TOP_K: "20", MIN_SCORE: "1", BACKEND_PORT: "8080" });
    expect(e).toMatchObject({ TOP_K: 20, MIN_SCORE: 1, PORT: 8080 });
    expect(parseEnv({ MIN_SCORE: "0" }).MIN_SCORE).toBe(0);
  });

  it("does not echo the offending value", () => {
    expect(() => parseEnv({ TOP_K: "super-secret-xyz" })).not.toThrow(/super-secret-xyz/);
  });

  it("requires DATABASE_URL in production", () => {
    expect(() => parseEnv({ NODE_ENV: "production" })).toThrow(/DATABASE_URL/);
    expect(() => parseEnv({ NODE_ENV: "production", DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
    expect(parseEnv({ NODE_ENV: "production", DATABASE_URL: "postgres://x" }).IS_PROD).toBe(true);
  });

  it("defaults COOKIE_SECURE to IS_PROD and accepts overrides", () => {
    expect(parseEnv({}).COOKIE_SECURE).toBe(false);
    expect(parseEnv({ NODE_ENV: "production", DATABASE_URL: "postgres://x" }).COOKIE_SECURE).toBe(true);
    expect(parseEnv({ COOKIE_SECURE: "true" }).COOKIE_SECURE).toBe(true);
    expect(parseEnv({ COOKIE_SECURE: "1" }).COOKIE_SECURE).toBe(true);
    expect(parseEnv({ NODE_ENV: "production", DATABASE_URL: "x", COOKIE_SECURE: "0" }).COOKIE_SECURE).toBe(false);
    expect(parseEnv({ COOKIE_SECURE: "" }).COOKIE_SECURE).toBe(false);
    expect(() => parseEnv({ COOKIE_SECURE: "yes" })).toThrow(/COOKIE_SECURE/);
  });
});
