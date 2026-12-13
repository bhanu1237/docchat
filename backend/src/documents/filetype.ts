import { IngestError } from "../types.ts";

export type FileKind = "pdf" | "docx" | "txt" | "md";

const UNSUPPORTED = "Unsupported file. Please upload a PDF, DOCX, TXT or MD file.";

function kindFromExtension(filename: string): FileKind | null {
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return null;
  switch (filename.slice(dot + 1).toLowerCase()) {
    case "pdf":
      return "pdf";
    case "docx":
      return "docx";
    case "txt":
      return "txt";
    case "md":
    case "markdown":
      return "md";
    default:
      return null;
  }
}

function startsWith(buffer: Buffer, bytes: number[]): boolean {
  if (buffer.length < bytes.length) return false;
  return bytes.every((b, i) => buffer[i] === b);
}

function isUtf8Text(buffer: Buffer): boolean {
  if (buffer.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

/** Extension decides the kind; magic bytes / content must agree (never trust the extension alone). */
export function detectFileKind(filename: string, buffer: Buffer): FileKind {
  if (buffer.length === 0) throw new IngestError("The file is empty.");
  const kind = kindFromExtension(filename);
  if (!kind) throw new IngestError(UNSUPPORTED);

  let ok: boolean;
  switch (kind) {
    case "pdf":
      ok = startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
      break;
    case "docx":
      ok = startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04
      break;
    default:
      ok = isUtf8Text(buffer);
  }
  if (!ok) throw new IngestError(UNSUPPORTED);
  return kind;
}
