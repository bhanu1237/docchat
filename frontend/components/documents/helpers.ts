import { ACCEPTED_FILE_TYPES, ApiRequestError, MAX_UPLOAD_MB } from "@/lib/api";

const ACCEPTED_EXTENSIONS = ACCEPTED_FILE_TYPES.split(",");
const MAX_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/**
 * Fast client-side check so users get feedback before a request is made.
 * The backend re-checks everything; this is only for UX.
 * Returns a user-facing reason, or null when the file may be uploaded.
 */
export function validateFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  if (!ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return `“${file.name}” isn’t a supported type. Use PDF, DOCX, TXT or Markdown.`;
  }
  if (file.size > MAX_BYTES) {
    return `“${file.name}” is ${formatMb(file.size)}. The limit is ${MAX_UPLOAD_MB} MB.`;
  }
  if (file.size === 0) {
    return `“${file.name}” is empty.`;
  }
  return null;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * "just now", "2 min ago", "3 h ago", "4 d ago", then a date.
 * Written by hand to avoid a date library for one label.
 */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(iso).toLocaleDateString();
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** Shows the server's safe message for API errors; anything else gets a generic line. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  return "Something went wrong. Please try again.";
}
