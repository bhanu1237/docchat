export type AnswerSegment = { kind: "text"; value: string } | { kind: "cite"; n: number };

const MARKER = /\[(\d{1,3})\]/g;

/**
 * Splits answer text into plain runs and [n] citation markers.
 * Kept pure so it can be unit-tested; rendering lives in AnswerText.
 * Unknown numbers are still returned as "cite" segments; the renderer decides what to do with them.
 */
export function parseAnswer(text: string): AnswerSegment[] {
  const segments: AnswerSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(MARKER)) {
    const index = match.index ?? 0;
    if (index > last) segments.push({ kind: "text", value: text.slice(last, index) });
    segments.push({ kind: "cite", n: Number(match[1]) });
    last = index + match[0].length;
  }
  if (last < text.length) segments.push({ kind: "text", value: text.slice(last) });
  return segments;
}
