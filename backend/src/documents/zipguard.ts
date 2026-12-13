import { inflateRawSync } from "node:zlib";
import { IngestError } from "../types.ts";

const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024; // 100 MB of XML is far beyond any real document
const MAX_ENTRIES = 5000;

const CORRUPT = "This DOCX couldn't be read. It may be corrupted.";
const UNUSUAL = "This DOCX is too large or unusual to process.";
const TOO_BIG = "This DOCX expands to an unreasonable size and was rejected.";

/**
 * Zip-bomb guard for DOCX. Declared sizes in a zip are attacker-controlled, so we walk the
 * central directory only to locate entries, then inflate each one for real with a hard output
 * cap (the remaining budget). Peak memory stays near the budget and the output is discarded.
 */
export function assertSafeZip(buf: Buffer): void {
  // End Of Central Directory record: signature 0x06054b50, within the last 22 + 65535 bytes.
  if (buf.length < 22) throw new IngestError(CORRUPT);
  const minStart = Math.max(0, buf.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minStart; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new IngestError(CORRUPT);

  const entries = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  if (entries > MAX_ENTRIES || offset === 0xffffffff) throw new IngestError(UNUSUAL);

  let remaining = MAX_UNCOMPRESSED_BYTES;
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) throw new IngestError(CORRUPT);
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const declaredSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    // zip64 markers: sizes/offsets live in extra fields we don't parse.
    if (compressedSize === 0xffffffff || declaredSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new IngestError(UNUSUAL);
    }
    offset += 46 + nameLen + extraLen + commentLen;

    // The local header's name/extra lengths can differ from the central directory's, so re-read them.
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) throw new IngestError(CORRUPT);
    const dataStart = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) throw new IngestError(CORRUPT);
    const data = buf.subarray(dataStart, dataEnd);

    if (method === 0) {
      remaining -= data.length;
      if (remaining < 0) throw new IngestError(TOO_BIG);
    } else if (method === 8) {
      try {
        // maxOutputLength 0 is invalid, so keep a floor of 1 and let the check below decide.
        const out = inflateRawSync(data, { maxOutputLength: Math.max(remaining, 1) });
        remaining -= out.length;
      } catch (e) {
        // zlib signals an exceeded cap with RangeError (code ERR_BUFFER_TOO_LARGE).
        if (e instanceof RangeError) throw new IngestError(TOO_BIG);
        throw new IngestError(CORRUPT);
      }
      if (remaining < 0) throw new IngestError(TOO_BIG);
    } else {
      throw new IngestError(UNUSUAL);
    }
  }
}
