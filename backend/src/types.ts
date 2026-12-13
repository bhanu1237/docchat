/** Backend-internal types shared between modules (not part of the HTTP contract). */

/** One page of extracted text. pageNumber is 1-based. Non-paged formats (txt/md/docx) use page 1. */
export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

/** A chunk ready to embed. Never spans two pages. */
export interface TextChunk {
  chunkIndex: number; // 0-based, order within the document
  pageNumber: number;
  content: string;
}

/** A chunk returned by vector search. */
export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  filename: string;
  pageNumber: number;
  content: string;
  score: number; // cosine similarity 0..1 (1 - cosine distance)
}

/** Thrown by extraction when the file can't be used; message is shown to the user. */
export class IngestError extends Error {}

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth. The ONLY trusted source of the caller's identity. */
      userId?: string;
    }
  }
}
