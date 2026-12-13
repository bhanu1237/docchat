import { query, withTransaction, toSql } from "../lib/db.ts";
import { IngestError } from "../types.ts";
import { HttpError } from "../lib/errors.ts";
import { extractPages } from "./extract.ts";
import { chunkPages } from "./chunk.ts";
import { embedTexts } from "../rag/embed.ts";
import type { FileKind } from "./filetype.ts";

const INSERT_BATCH = 100;

/**
 * Runs in the background after the upload response is sent.
 * `version` guards against races: if the document was deleted or replaced while we were
 * extracting/embedding, our results are stale and are thrown away instead of stored.
 */
export async function ingestDocument(args: {
  documentId: string;
  userId: string;
  version: number;
  buffer: Buffer;
  kind: FileKind;
}): Promise<void> {
  const { documentId, userId, version, buffer, kind } = args;
  try {
    const pages = await extractPages(buffer, kind);
    const chunks = chunkPages(pages);
    if (chunks.length === 0) throw new IngestError("No readable text found in this file.");
    const embeddings = await embedTexts(chunks.map((c) => c.content));

    await withTransaction(async (client) => {
      const current = await client.query<{ version: number }>(
        `SELECT version FROM documents WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [documentId, userId],
      );
      if (current.rows[0]?.version !== version) return; // deleted or replaced meanwhile

      for (let start = 0; start < chunks.length; start += INSERT_BATCH) {
        const batch = chunks.slice(start, start + INSERT_BATCH);
        const values: unknown[] = [];
        const rows = batch.map((c, i) => {
          const emb = embeddings[start + i];
          if (!emb) throw new Error("embedding count mismatch");
          const b = values.length;
          values.push(documentId, userId, c.chunkIndex, c.pageNumber, c.content, toSql(emb));
          return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6})`;
        });
        await client.query(
          `INSERT INTO chunks (document_id, user_id, chunk_index, page_number, content, embedding)
           VALUES ${rows.join(", ")}`,
          values,
        );
      }

      await client.query(
        `UPDATE documents
         SET status = 'ready', error = NULL, page_count = $3, chunk_count = $4, updated_at = now()
         WHERE id = $1 AND user_id = $2`,
        [documentId, userId, pages.length, chunks.length],
      );
    });
  } catch (err) {
    const message =
      err instanceof IngestError
        ? err.message
        : err instanceof HttpError && err.code === "AI_UNAVAILABLE"
          ? "The AI service was busy. Please upload the file again in a moment."
          : "Processing failed. Please try uploading again.";
    if (!(err instanceof IngestError)) {
      // Name and message only: the error object can carry document content.
      const e = err instanceof Error ? err : new Error(String(err));
      console.error(`ingest failed for document ${documentId}: ${e.name}: ${e.message}`);
    }
    await query(
      `UPDATE documents SET status = 'failed', error = $3, updated_at = now()
       WHERE id = $1 AND user_id = $2 AND version = $4`,
      [documentId, userId, message, version],
    ).catch((e: unknown) =>
      console.error("could not mark document failed:", e instanceof Error ? `${e.name}: ${e.message}` : "non-Error thrown"),
    );
  }
}
