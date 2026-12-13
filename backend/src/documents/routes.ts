import { Router, type Request, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import type { DocumentDTO, ListDocumentsResponse, UploadDocumentResponse } from "@app/shared";
import { query, withTransaction } from "../lib/db.ts";
import { env } from "../lib/env.ts";
import { HttpError, badRequest, notFound } from "../lib/errors.ts";
import { getUserId } from "../auth/middleware.ts";
import { IngestError } from "../types.ts";
import { detectFileKind, type FileKind } from "./filetype.ts";
import { ingestDocument } from "./ingest.ts";
import { MAX_DOCUMENTS_PER_USER, semaphore, uploadLimiter, type Reservation } from "../lib/limits.ts";

// At most 2 documents extracted/embedded at once across all users; the rest queue.
// The waiting line is bounded so a burst of uploads can't pile up unbounded buffers in memory.
export const ingestSlot = semaphore(2, { maxQueued: 20 });

/**
 * Claims an ingest place BEFORE touching the database, so a refused upload leaves no document row
 * behind, and so concurrent uploads can't all pass the check and overshoot the queue.
 */
function reserveIngest(): Reservation {
  const slot = ingestSlot.reserve();
  if (!slot) {
    throw new HttpError(503, "BUSY", "The server is busy processing other uploads. Please try again in a minute.");
  }
  return slot;
}

/** Runs the DB step, giving the reserved place back if it fails (quota, 404, DB error). */
async function withReservation<T>(slot: Reservation, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    slot.release();
    throw err;
  }
}

export const documentsRouter = Router();

// Memory storage: the original file is never written to disk. Only extracted text is kept.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_BYTES, files: 1, fields: 0, parts: 2 },
});

const MIME_BY_KIND: Record<FileKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
};

interface DocumentRow {
  id: string;
  filename: string;
  mime_type: string;
  status: DocumentDTO["status"];
  error: string | null;
  page_count: number | null;
  chunk_count: number | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = `id, filename, mime_type, status, error, page_count, chunk_count, version, created_at, updated_at`;

function toDTO(r: DocumentRow): DocumentDTO {
  return {
    id: r.id,
    filename: r.filename,
    mimeType: r.mime_type,
    status: r.status,
    error: r.error,
    pageCount: r.page_count,
    chunkCount: r.chunk_count,
    version: r.version,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

/** Wraps multer so its errors become our ApiError shape. */
const singleFile: RequestHandler = (req, res, next) => {
  upload.single("file")(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return next(new HttpError(413, "FILE_TOO_LARGE", "File is larger than 20 MB."));
      }
      return next(badRequest("Upload exactly one file in the \"file\" field."));
    }
    next(err);
  });
};

/** Validates the uploaded file; returns what ingestion needs. */
function readUpload(req: Request): { buffer: Buffer; kind: FileKind; filename: string } {
  const file = req.file;
  if (!file) throw badRequest("No file uploaded.");
  // Browsers send UTF-8 filenames but multer decodes them as latin1.
  const filename =
    Buffer.from(file.originalname, "latin1")
      .toString("utf8")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim()
      .slice(0, 255) || "untitled";
  try {
    return { buffer: file.buffer, kind: detectFileKind(filename, file.buffer), filename };
  } catch (e) {
    if (e instanceof IngestError) throw new HttpError(400, "UNSUPPORTED_FILE", e.message);
    throw e;
  }
}

const idSchema = z.string().uuid();
/** Malformed ids get the same 404 as ids belonging to someone else. */
function parseId(req: Request): string {
  const r = idSchema.safeParse(req.params.id);
  if (!r.success) throw notFound("Document not found.");
  return r.data.toLowerCase();
}

/** Removes chat answers that quote this document (they contain its text). */
const DELETE_CITING_TURNS = `DELETE FROM chat_turns WHERE user_id = $1 AND citations @> $2::jsonb`;
const citingFilter = (documentId: string) => JSON.stringify([{ documentId }]);

documentsRouter.get("/", async (req, res) => {
  const userId = getUserId(req);
  const { rows } = await query<DocumentRow>(
    `SELECT ${COLUMNS} FROM documents WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId],
  );
  const body: ListDocumentsResponse = { documents: rows.map(toDTO) };
  res.json(body);
});

documentsRouter.post("/", uploadLimiter, singleFile, async (req, res) => {
  const userId = getUserId(req);
  const { buffer, kind, filename } = readUpload(req);
  const slot = reserveIngest();
  // The per-user lock makes count + insert atomic, so parallel uploads can't overshoot the quota.
  const doc = await withReservation(slot, () => withTransaction(async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [userId]);
    const { rows: countRows } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM documents WHERE user_id = $1`,
      [userId],
    );
    if ((countRows[0]?.n ?? 0) >= MAX_DOCUMENTS_PER_USER) {
      throw new HttpError(403, "QUOTA_EXCEEDED", `You can keep up to ${MAX_DOCUMENTS_PER_USER} documents. Delete some to upload more.`);
    }
    const { rows } = await client.query<DocumentRow>(
      `INSERT INTO documents (user_id, filename, mime_type, status) VALUES ($1, $2, $3, 'processing')
       RETURNING ${COLUMNS}`,
      [userId, filename, MIME_BY_KIND[kind]],
    );
    return rows[0]!;
  }));
  void slot.run(() => ingestDocument({ documentId: doc.id, userId, version: doc.version, buffer, kind }));
  const body: UploadDocumentResponse = { document: toDTO(doc) };
  res.status(202).json(body);
});

documentsRouter.put("/:id", uploadLimiter, singleFile, async (req, res) => {
  const userId = getUserId(req);
  const id = parseId(req);
  const { buffer, kind, filename } = readUpload(req);
  const slot = reserveIngest();

  // Old version disappears immediately: no answer can come from it once a new one is uploaded.
  const doc = await withReservation(slot, () => withTransaction(async (client) => {
    const { rows } = await client.query<DocumentRow>(
      `UPDATE documents
       SET filename = $3, mime_type = $4, status = 'processing', error = NULL,
           page_count = NULL, chunk_count = NULL, version = version + 1, updated_at = now()
       WHERE id = $1 AND user_id = $2
       RETURNING ${COLUMNS}`,
      [id, userId, filename, MIME_BY_KIND[kind]],
    );
    const row = rows[0];
    if (!row) throw notFound("Document not found.");
    await client.query(`DELETE FROM chunks WHERE document_id = $1 AND user_id = $2`, [id, userId]);
    await client.query(DELETE_CITING_TURNS, [userId, citingFilter(id)]);
    return row;
  }));

  void slot.run(() => ingestDocument({ documentId: doc.id, userId, version: doc.version, buffer, kind }));
  const body: UploadDocumentResponse = { document: toDTO(doc) };
  res.status(202).json(body);
});

documentsRouter.delete("/:id", async (req, res) => {
  const userId = getUserId(req);
  const id = parseId(req);
  await withTransaction(async (client) => {
    // chunks go via ON DELETE CASCADE
    const { rowCount } = await client.query(`DELETE FROM documents WHERE id = $1 AND user_id = $2`, [id, userId]);
    if (!rowCount) throw notFound("Document not found.");
    await client.query(DELETE_CITING_TURNS, [userId, citingFilter(id)]);
  });
  res.status(204).end();
});
