import { describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  process.env.JWT_SECRET = "test-secret-for-db-tests-at-least-32-chars";
  return { released: [] as unknown[] };
});

vi.mock("pg", () => {
  class Pool {
    on(): this {
      return this;
    }
    async connect() {
      return {
        query: async (sql: string) => {
          if (sql === "ROLLBACK") throw new Error("rollback failed");
        },
        release: (arg?: unknown) => fake.released.push(arg),
      };
    }
  }
  return { default: { Pool } };
});

const { withTransaction } = await import("../src/lib/db.ts");

describe("withTransaction", () => {
  it("rethrows the original error and destroys the connection when ROLLBACK fails", async () => {
    await expect(
      withTransaction(async () => {
        throw new Error("original");
      }),
    ).rejects.toThrow("original");
    expect(fake.released).toEqual([true]);
  });
});
