import { env } from "../lib/env.ts";
import { CHAT_RETRIES, INGEST_RETRIES, geminiPost } from "../lib/gemini.ts";

/**
 * Embeddings via the Gemini API (REST, no SDK dependency).
 * Documents and questions are embedded with different task types (RETRIEVAL_DOCUMENT vs
 * RETRIEVAL_QUERY): Gemini tunes each vector for its side of a search, which improves matching.
 * outputDimensionality keeps vectors at 1536 to match the VECTOR(1536) column. Cosine distance
 * ignores vector length, so the reduced-size vectors need no extra normalisation.
 */
const BATCH_SIZE = 100; // batchEmbedContents accepts up to 100 requests per call

type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

interface BatchEmbedResponse {
  embeddings?: { values?: number[] }[];
}

async function embedBatch(texts: string[], taskType: TaskType): Promise<number[][]> {
  const model = `models/${env.EMBEDDING_MODEL}`;
  const data = await geminiPost<BatchEmbedResponse>(`${model}:batchEmbedContents`, {
    requests: texts.map((text) => ({
      model,
      content: { parts: [{ text }] },
      taskType,
      outputDimensionality: env.EMBEDDING_DIMENSIONS,
    })),
  }, taskType === "RETRIEVAL_DOCUMENT" ? INGEST_RETRIES : CHAT_RETRIES); // ingestion is in the background and can wait
  const vectors = (data.embeddings ?? []).map((e) => e.values ?? []);
  if (vectors.length !== texts.length) {
    throw new Error(`Embedding count mismatch: expected ${texts.length}, got ${vectors.length}`);
  }
  for (const v of vectors) {
    if (v.length !== env.EMBEDDING_DIMENSIONS) {
      throw new Error(`Embedding has ${v.length} dimensions, expected ${env.EMBEDDING_DIMENSIONS}`);
    }
  }
  return vectors;
}

/** Embeds document chunks in batches, returning vectors in input order. */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    out.push(...(await embedBatch(texts.slice(i, i + BATCH_SIZE), "RETRIEVAL_DOCUMENT")));
  }
  return out;
}

/** Embeds a user's question for searching. */
export async function embedQuery(text: string): Promise<number[]> {
  const [vec] = await embedBatch([text], "RETRIEVAL_QUERY");
  if (!vec) throw new Error("Embedding service returned no vector");
  return vec;
}
