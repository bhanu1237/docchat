import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import { IngestError } from "../types.ts";
import type { ExtractedPage } from "../types.ts";
import type { FileKind } from "./filetype.ts";
import { assertSafeZip } from "./zipguard.ts";

const MIN_AVG_CHARS_PER_PAGE = 40;

/**
 * Single newlines are kept on purpose: PDF table rows come out line by line
 * and keeping them intact helps retrieval.
 */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\u0000/g, "") // Postgres text columns reject NUL
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function toPages(texts: string[]): ExtractedPage[] {
  const pages: ExtractedPage[] = [];
  texts.forEach((t, i) => {
    const text = normalizeText(t);
    if (text) pages.push({ pageNumber: i + 1, text });
  });
  return pages;
}

const MAX_PDF_PAGES = 1000;

async function extractPdf(buffer: Buffer): Promise<ExtractedPage[]> {
  let totalPages: number;
  let texts: string[];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new IngestError(`This PDF has ${pdf.numPages} pages; the limit is ${MAX_PDF_PAGES}.`);
    }
    const result = await extractText(pdf, { mergePages: false });
    totalPages = result.totalPages;
    texts = result.text;
  } catch (e) {
    if (e instanceof IngestError) throw e;
    throw new IngestError("This PDF couldn't be read. It may be corrupted or password-protected.");
  }
  const nonWs = texts.reduce((n, t) => n + t.replace(/\s/g, "").length, 0);
  if (totalPages > 0 && nonWs / totalPages < MIN_AVG_CHARS_PER_PAGE) {
    throw new IngestError(
      "This PDF looks like a scan (no selectable text). Scanned documents aren't supported yet.",
    );
  }
  return toPages(texts);
}

async function extractDocx(buffer: Buffer): Promise<ExtractedPage[]> {
  assertSafeZip(buffer); // before mammoth inflates anything
  try {
    const { value } = await mammoth.extractRawText({ buffer });
    return toPages([value]);
  } catch {
    throw new IngestError("This DOCX couldn't be read. It may be corrupted.");
  }
}

export async function extractPages(buffer: Buffer, kind: FileKind): Promise<ExtractedPage[]> {
  let pages: ExtractedPage[];
  switch (kind) {
    case "pdf":
      pages = await extractPdf(buffer);
      break;
    case "docx":
      pages = await extractDocx(buffer);
      break;
    default:
      pages = toPages([buffer.toString("utf8")]);
  }
  if (pages.length === 0) throw new IngestError("No readable text found in this file.");
  return pages;
}
