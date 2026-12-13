import { describe, expect, it } from "vitest";
import { chunkPages, estimateTokens } from "../src/documents/chunk.ts";

const para = (n: number, tag: string) =>
  `${tag} ` + "The quick brown fox jumps over the lazy dog. ".repeat(n).trim();

describe("chunkPages", () => {
  it("makes one chunk for a short page", () => {
    const chunks = chunkPages([{ pageNumber: 3, text: "Hello world." }]);
    expect(chunks).toEqual([{ chunkIndex: 0, pageNumber: 3, content: "Hello world." }]);
  });

  it("never spans pages and indexes sequentially", () => {
    const pages = [
      { pageNumber: 1, text: para(200, "A") },
      { pageNumber: 2, text: para(200, "B") },
    ];
    const chunks = chunkPages(pages, { targetTokens: 100, overlapTokens: 20 });
    chunks.forEach((c, i) => expect(c.chunkIndex).toBe(i));
    expect(chunks.some((c) => c.pageNumber === 1)).toBe(true);
    expect(chunks.some((c) => c.pageNumber === 2)).toBe(true);
    for (const c of chunks) {
      expect(c.content.includes(c.pageNumber === 1 ? "B The" : "A The")).toBe(false);
    }
    const pageOrder = chunks.map((c) => c.pageNumber);
    expect([...pageOrder].sort()).toEqual(pageOrder);
  });

  it("keeps chunks within 1.25x target and non-empty", () => {
    const chunks = chunkPages([{ pageNumber: 1, text: para(500, "X") }], {
      targetTokens: 100,
      overlapTokens: 20,
    });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.length).toBeGreaterThan(0);
      expect(estimateTokens(c.content)).toBeLessThanOrEqual(125);
    }
  });

  it("overlaps consecutive chunks within a page", () => {
    const words = Array.from({ length: 600 }, (_, i) => `w${i}`).join(" ");
    const chunks = chunkPages([{ pageNumber: 1, text: words }], {
      targetTokens: 100,
      overlapTokens: 20,
    });
    expect(chunks.length).toBeGreaterThan(2);
    for (let i = 1; i < chunks.length; i++) {
      const prevWords = chunks[i - 1]!.content.split(" ");
      const firstWord = chunks[i]!.content.split(" ")[0]!;
      expect(prevWords).toContain(firstWord);
    }
  });

  it("prefers paragraph breaks", () => {
    const p1 = "a".repeat(30) + " " + "b".repeat(250);
    const text = `${p1}\n\n${"c ".repeat(100).trim()}`;
    const chunks = chunkPages([{ pageNumber: 1, text }], { targetTokens: 100, overlapTokens: 0 });
    expect(chunks[0]!.content).toBe(p1);
  });

  it("splits a very long line with no breaks", () => {
    const chunks = chunkPages([{ pageNumber: 1, text: "z".repeat(5000) }], {
      targetTokens: 100,
      overlapTokens: 10,
    });
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(500);
  });

  it("skips empty pages", () => {
    const chunks = chunkPages([
      { pageNumber: 1, text: "   " },
      { pageNumber: 2, text: "Real text" },
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.pageNumber).toBe(2);
    expect(chunks[0]!.chunkIndex).toBe(0);
  });
});
