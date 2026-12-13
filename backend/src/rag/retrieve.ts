import { query, toSql } from "../lib/db.ts";
import { env } from "../lib/env.ts";
import type { RetrievedChunk } from "../types.ts";

interface Row {
  chunk_id: string;
  document_id: string;
  filename: string;
  page_number: number;
  content: string;
  score: number | string;
}

/**
 * Top-k nearest chunks for ONE user. userId is required (no default) and is filtered on both
 * chunks and documents so a stale or mismatched row can never leak across tenants.
 * Only 'ready' documents are searched (not mid-ingest or failed ones).
 */
export async function searchChunks(
  userId: string,
  queryEmbedding: number[],
  k: number = env.TOP_K,
): Promise<RetrievedChunk[]> {
  const { rows } = await query<Row>(
    `SELECT c.id AS chunk_id, c.document_id, d.filename, c.page_number, c.content,
            1 - (c.embedding <=> $2) AS score
       FROM chunks c
       JOIN documents d ON d.id = c.document_id
      WHERE c.user_id = $1 AND d.user_id = $1 AND d.status = 'ready'
      ORDER BY c.embedding <=> $2
      LIMIT $3`,
    [userId, toSql(queryEmbedding), k],
  );
  return rows.map((r) => ({
    chunkId: r.chunk_id,
    documentId: r.document_id,
    filename: r.filename,
    pageNumber: r.page_number,
    content: r.content,
    score: Number(r.score),
  }));
}
