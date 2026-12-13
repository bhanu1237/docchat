import { createDeflateRaw, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { assertSafeZip } from "../src/documents/zipguard.ts";
import { detectFileKind } from "../src/documents/filetype.ts";
import { extractPages, normalizeText } from "../src/documents/extract.ts";
import { IngestError } from "../src/types.ts";

const buf = (s: string) => Buffer.from(s, "utf8");

describe("detectFileKind", () => {
  it("accepts txt and md by extension", () => {
    expect(detectFileKind("a.txt", buf("hi"))).toBe("txt");
    expect(detectFileKind("README.MD", buf("# hi"))).toBe("md");
  });

  it("accepts pdf and docx magic bytes", () => {
    expect(detectFileKind("a.pdf", buf("%PDF-1.7 ..."))).toBe("pdf");
    expect(detectFileKind("a.docx", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0]))).toBe("docx");
  });

  it("rejects extension/content mismatches", () => {
    expect(() => detectFileKind("a.pdf", buf("not a pdf"))).toThrow(IngestError);
    expect(() => detectFileKind("a.docx", buf("%PDF-1.7"))).toThrow(IngestError);
  });

  it("rejects unknown extensions", () => {
    expect(() => detectFileKind("a.exe", buf("hi"))).toThrow(/Unsupported file/);
    expect(() => detectFileKind("noext", buf("hi"))).toThrow(IngestError);
  });

  it("rejects NUL bytes and invalid UTF-8 in text files", () => {
    expect(() => detectFileKind("a.txt", Buffer.from([0x68, 0x00, 0x69]))).toThrow(IngestError);
    expect(() => detectFileKind("a.txt", Buffer.from([0xff, 0xfe, 0xfd]))).toThrow(IngestError);
  });

  it("rejects empty files", () => {
    expect(() => detectFileKind("a.txt", Buffer.alloc(0))).toThrow("The file is empty.");
  });
});

describe("extractPages (text formats)", () => {
  it("decodes txt as a single page 1", async () => {
    const pages = await extractPages(buf("hello\nworld"), "txt");
    expect(pages).toEqual([{ pageNumber: 1, text: "hello\nworld" }]);
  });

  it("strips a BOM", async () => {
    const pages = await extractPages(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), buf("# Title")]), "md");
    expect(pages[0]!.text).toBe("# Title");
  });

  it("normalizes whitespace but keeps single newlines", async () => {
    const pages = await extractPages(buf("a \t b\r\nrow2  x\n\n\n\n\nend  "), "txt");
    expect(pages[0]!.text).toBe("a b\nrow2 x\n\nend");
  });

  it("throws when there is no readable text", async () => {
    await expect(extractPages(buf("  \n\t \n"), "txt")).rejects.toThrow("No readable text found in this file.");
  });
});

describe("normalizeText", () => {
  it("collapses 3+ newlines to 2 and trims", () => {
    expect(normalizeText("\n\n a\n\n\n\nb \n")).toBe("a\n\nb");
  });
});

/** Minimal single-entry zip builder; sizes in the central directory are caller-controlled (to lie). */
function buildZip(opts: { method: number; data: Buffer; declaredSize: number; name?: string }): Buffer {
  const name = Buffer.from(opts.name ?? "word/document.xml");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(opts.method, 8);
  local.writeUInt32LE(opts.data.length, 18);
  local.writeUInt32LE(opts.declaredSize, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(opts.method, 10);
  central.writeUInt32LE(opts.data.length, 20);
  central.writeUInt32LE(opts.declaredSize, 24);
  central.writeUInt16LE(name.length, 28);
  const localPart = Buffer.concat([local, name, opts.data]);
  const cd = Buffer.concat([central, name]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(localPart.length, 16);
  return Buffer.concat([localPart, cd, eocd]);
}

/** Deflates `mb` MB of zeros by streaming, so the test itself never holds the raw data. */
async function deflateZeros(mb: number): Promise<Buffer> {
  const d = createDeflateRaw();
  const parts: Buffer[] = [];
  d.on("data", (c: Buffer) => parts.push(c));
  const done = new Promise<void>((res, rej) => {
    d.on("end", res);
    d.on("error", rej);
  });
  const chunk = Buffer.alloc(1024 * 1024);
  for (let i = 0; i < mb; i++) {
    if (!d.write(chunk)) await new Promise((r) => d.once("drain", r));
  }
  d.end();
  await done;
  return Buffer.concat(parts);
}

describe("assertSafeZip", () => {
  it("accepts a normal deflated entry", () => {
    const raw = Buffer.from("<w:document>hello</w:document>");
    expect(() => assertSafeZip(buildZip({ method: 8, data: deflateRawSync(raw), declaredSize: raw.length }))).not.toThrow();
  });

  it("counts stored (method 0) entries", () => {
    const raw = Buffer.from("plain stored data");
    expect(() => assertSafeZip(buildZip({ method: 0, data: raw, declaredSize: raw.length }))).not.toThrow();
  });

  it("rejects unknown compression methods", () => {
    const zip = buildZip({ method: 14, data: Buffer.from("x"), declaredSize: 1 });
    expect(() => assertSafeZip(zip)).toThrow(IngestError);
  });

  it("rejects truncated / out-of-bounds entries without crashing", () => {
    const zip = buildZip({ method: 0, data: Buffer.from("abcdef"), declaredSize: 6 });
    // Point the central directory's local-header offset past the end of the buffer.
    const cdStart = zip.readUInt32LE(zip.length - 22 + 16);
    zip.writeUInt32LE(zip.length + 100, cdStart + 42);
    expect(() => assertSafeZip(zip)).toThrow(IngestError);
    expect(() => assertSafeZip(zip.subarray(0, 10))).toThrow(IngestError);
  });

  it("rejects corrupt deflate data", () => {
    const zip = buildZip({ method: 8, data: Buffer.from([0xff, 0xff, 0xff, 0xff]), declaredSize: 10 });
    expect(() => assertSafeZip(zip)).toThrow(IngestError);
  });

  it("rejects a zip bomb that lies about its uncompressed size", async () => {
    const data = await deflateZeros(200);
    expect(data.length).toBeLessThan(5 * 1024 * 1024);
    const zip = buildZip({ method: 8, data, declaredSize: 1024 });
    const before = process.memoryUsage().rss;
    expect(() => assertSafeZip(zip)).toThrow(IngestError);
    // The cap should stop inflation near 100 MB, far below the real 200 MB.
    expect(process.memoryUsage().rss - before).toBeLessThan(180 * 1024 * 1024);
  }, 20000);
});
