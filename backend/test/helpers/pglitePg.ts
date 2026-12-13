/**
 * Stand-in for the "pg" module, backed by in-process PGlite, so the real lib/db.ts
 * (query, withTransaction, toSql) runs unchanged against the real schema.sql.
 *
 * LIMITATION: PGlite has ONE connection. A pool client therefore holds an exclusive lock
 * until release(), so transactions never overlap. Row locks (FOR SHARE / FOR UPDATE)
 * are parsed and executed but never contended here.
 */
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

export const db = await PGlite.create({ extensions: { vector, pgcrypto } });
export const schemaSql = await readFile(new URL("../../src/db/schema.sql", import.meta.url), "utf8");
await db.exec(schemaSql);

let tail: Promise<void> = Promise.resolve();

/** Waits for exclusive use of the single connection; resolves to the unlock function. */
async function lock(): Promise<() => void> {
  const previous = tail;
  let unlock!: () => void;
  tail = new Promise<void>((resolve) => (unlock = resolve));
  await previous;
  return unlock;
}

async function run(text: string, params: unknown[] = []) {
  const res = await db.query(text, params);
  // pg reports rowCount; PGlite reports rows for result sets and affectedRows for plain writes.
  const rowCount = res.fields.length > 0 ? res.rows.length : (res.affectedRows ?? 0);
  return { rows: res.rows, rowCount };
}

class Pool {
  on(): this {
    return this;
  }

  async query(text: string, params?: unknown[]) {
    const unlock = await lock();
    try {
      return await run(text, params);
    } finally {
      unlock();
    }
  }

  async connect() {
    const unlock = await lock();
    return { query: run, release: unlock };
  }
}

class Client {
  async connect(): Promise<void> {}
  async query(sql: string): Promise<void> {
    await db.exec(sql);
  }
  async end(): Promise<void> {}
}

export const pgMock = { default: { Pool, Client } };
