import pg from "pg";
import pgvector from "pgvector/pg";
import { readFile } from "node:fs/promises";
import { env } from "./env.ts";

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });

// No pgvector type registration: we only ever WRITE vectors (serialized with toSql) and never read
// embedding columns back, so registering the type per connection isn't needed (and pg's connect
// hook doesn't await it, which raced with the first query).
// An idle client erroring (e.g. Postgres restarted) must not crash the process.
pool.on("error", (e) => console.error("postgres pool error:", e.message));

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(text, params);
}

/** Run fn inside a transaction. Rolls back on throw. */
export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    // A failed ROLLBACK must not mask the original error; the connection is then unusable.
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw err;
  } finally {
    client.release(broken ? true : undefined);
  }
}

/** Serialize a JS number[] for a VECTOR parameter: pass toSql(embedding) as the query param. */
export const toSql = pgvector.toSql;

export async function migrate(): Promise<void> {
  // The extension must exist before registerTypes can find the vector type.
  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  try {
    const sql = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");
    await client.query(sql);
  } finally {
    await client.end();
  }
}
