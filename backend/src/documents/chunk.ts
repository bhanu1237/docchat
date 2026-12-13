import type { ExtractedPage, TextChunk } from "../types.ts";

export interface ChunkOptions {
  targetTokens?: number;
  overlapTokens?: number;
}

/** Rough heuristic (~4 chars/token for English); avoids a tokenizer dependency. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Pick where to cut `window` (a slice of at most maxChars): paragraph > line > sentence > word > hard. */
function findCut(window: string, minPos: number): number {
  const para = window.lastIndexOf("\n\n");
  if (para >= minPos) return para + 2;
  const line = window.lastIndexOf("\n");
  if (line >= minPos) return line + 1;

  let sentence = -1;
  for (const m of window.matchAll(/[.!?]["')\]]?\s/g)) {
    if (m.index !== undefined && m.index >= minPos) sentence = m.index + m[0].length;
  }
  if (sentence > 0) return sentence;

  for (let i = window.length - 1; i >= minPos; i--) {
    if (/\s/.test(window.charAt(i))) return i + 1;
  }
  return window.length; // hard split: no breaks at all
}

function splitPage(text: string, maxChars: number, overlapChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const out: string[] = [];
  const minPos = Math.floor(maxChars / 2);
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + maxChars, text.length);
    const cut = end === text.length ? end : start + findCut(text.slice(start, end), minPos);
    const piece = text.slice(start, cut).trim();
    if (piece) out.push(piece);
    if (cut >= text.length) break;

    // Step back for overlap, then move forward to a word boundary so we don't start mid-word.
    let next = cut - overlapChars;
    if (next > start) {
      const rel = text.slice(next, cut).search(/\s/);
      if (rel >= 0) {
        next += rel;
        while (next < cut && /\s/.test(text.charAt(next))) next++;
      } else {
        next = cut;
      }
    }
    start = next > start ? next : cut; // always make progress
  }
  return out;
}

export function chunkPages(pages: ExtractedPage[], opts: ChunkOptions = {}): TextChunk[] {
  const finiteOr = (v: number | undefined, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const target = Math.max(1, finiteOr(opts.targetTokens, 800));
  // Cap overlap so every step advances at least ~half a chunk.
  const overlap = Math.min(Math.max(0, finiteOr(opts.overlapTokens, 100)), Math.floor(target / 4));
  const maxChars = target * 4;
  const overlapChars = overlap * 4;

  const chunks: TextChunk[] = [];
  for (const page of pages) {
    const text = page.text.trim();
    if (!text) continue;
    for (const content of splitPage(text, maxChars, overlapChars)) {
      chunks.push({ chunkIndex: chunks.length, pageNumber: page.pageNumber, content });
    }
  }
  return chunks;
}
