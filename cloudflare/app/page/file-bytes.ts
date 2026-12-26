/**
 * The bytes of a file a person gives an import screen, as SheetJS is to see them. An .xlsx is a zip, and
 * SheetJS unpacks all of it before today's limits on sheets, rows and cells can look: a file of 10 MB may
 * unpack to 10 GB. A check beside it could always read the zip a little otherwise than SheetJS does. So
 * SheetJS never gets the zip: each part listed in it is unpacked here, no further than the limit, and
 * SheetJS gets a plain zip made of what came out. What no part holds isn't handed on; a part that isn't
 * what the zip says of it is a broken file. What SheetJS then makes of them is held too
 * (held-sheetjs.ts). This runs in the worker that reads files (file-worker.ts).
 */

import { broken, FileNumbers, type Bytes } from "./file-numbers.ts";
import { isOldOffice, isOldWorkbook, workbookInOld } from "./old-excel.ts";

/** A sheet at today's limit of 1,000,000 cells is about 50 MB of it. */
export const MOST_UNPACKED = 100 * 1024 * 1024;
/**
 * Today's most sheets, 256, each with every part Excel gives one (itself, its links, a drawing and its
 * links, a chart with its style and colours, comments and their shapes, a table, printer settings) is
 * under 3,000.
 */
export const MOST_PARTS = 5000;

const PART = 0x04034b50;
const LISTED = 0x02014b50;
const END = 0x06054b50;
const LARGE_SIZES = 0x0001;
const STORED = 0;
const DEFLATED = 8;
/** Set where a part is locked with a password. */
const LOCKED = 0x2041;
/** How long each record is before what differs in length: a part's header, a listed one, the end. */
const PART_LENGTH = 30;
const LISTED_LENGTH = 46;
const END_LENGTH = 22;

/** As the import screens' own refusals are made (c/importEngine `refusal`). */
export const refusal = (why: string): Error =>
  Object.assign(new Error(why), { ownWords: true, importRefused: true });
/** A file of this page's own didn't come, which a new version of the page may well be the reason for. */
export const didntCome = (): Error =>
  refusal("Reload the page and try again.");
const tooMuch = (): Error =>
  refusal(
    `That file is too large to import (over ${String(MOST_UNPACKED / (1024 * 1024))} MB once it is opened). Nothing was imported.`
  );
export const takesTooMuch = (): Error =>
  refusal(
    "That file is too big to open. Nothing was imported. Save a copy with only the sheets you need, and try again."
  );
const notExcel = (): Error =>
  refusal("Shoresh reads Excel files. Save it as Excel (.xlsx) and try again.");
interface Part {
  readonly name: Bytes;
  readonly holds: Bytes;
}
/** Where a part is in the file, from its header to its last byte. */
interface Place {
  readonly from: number;
  readonly to: number;
}

/** A listed part's sizes, which a writer may keep in a field for large files whatever they are. */
function sizesOf(
  zip: FileNumbers,
  listed: number
): { readonly packed: number; readonly unpacked: number } {
  let packed = zip.long(listed + 20);
  let unpacked = zip.long(listed + 24);
  let at = listed + LISTED_LENGTH + zip.short(listed + 28);
  const end = at + zip.short(listed + 30);
  while (at + 4 <= end) {
    const length = zip.short(at + 2);
    if (zip.short(at) === LARGE_SIZES) {
      // As SheetJS reads it: the size unpacked, then packed, one of 0 saying nothing.
      const said = (from: number): number =>
        from + 8 <= length ? zip.longer(at + 4 + from) : 0;
      unpacked = said(0) || unpacked;
      packed = said(8) || packed;
    }
    at += 4 + length;
  }
  return { packed, unpacked };
}

const tooOld = (): Error =>
  refusal(
    "This browser is too old to open Excel files. Nothing was imported. Update it, or save the file as .csv, and try again."
  );
/** Chrome and Edge have it since 103, Firefox since 113, Safari since 16.4. */
function unpacker(): DecompressionStream {
  try {
    return new DecompressionStream("deflate-raw");
  } catch {
    throw tooOld();
  }
}

/** What was packed, which must be exactly as long as the zip says: no more than that is unpacked. */
async function unpackedFrom(packed: Bytes, length: number): Promise<Bytes> {
  const holds = new Uint8Array(length);
  const reader = new Blob([packed])
    .stream()
    .pipeThrough(unpacker())
    .getReader();
  let at = 0;
  try {
    for (
      let next = await reader.read();
      !next.done;
      next = await reader.read()
    ) {
      holds.set(next.value, at);
      at += next.value.length;
    }
  } catch {
    // Not what packing makes, or longer than it says.
    reader.cancel().catch(() => undefined);
    throw broken("a part can't be unpacked");
  }
  if (at !== length) {
    throw broken("a part isn't as long as it says");
  }
  return holds;
}

const CHECKSUMS = Uint32Array.from({ length: 256 }, (_, byte) => {
  let sum = byte;
  for (let bit = 0; bit < 8; bit += 1) {
    sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
  }
  return sum;
});
/** A zip's checksum of a part, unpacked. */
function checksumOf(bytes: Bytes): number {
  let sum = 0xffffffff;
  for (const byte of bytes) {
    sum = (sum >>> 8) ^ (CHECKSUMS[(sum ^ byte) & 0xff] ?? 0);
  }
  return (sum ^ 0xffffffff) >>> 0;
}

/** One of the parts listed, unpacked, when there is room for it. */
async function partListed(
  zip: FileNumbers,
  listed: number,
  most: number
): Promise<Part & Place> {
  if (zip.long(listed) !== LISTED) {
    throw broken("its list stops too soon");
  }
  const at = zip.long(listed + 42);
  if (zip.long(at) !== PART) {
    throw broken("a part isn't where it is listed");
  }
  if ((zip.short(at + 6) & LOCKED) !== 0) {
    throw broken("it is locked");
  }
  const { packed, unpacked } = sizesOf(zip, listed);
  const nameLength = zip.short(at + 26);
  if (nameLength + unpacked > most) {
    throw tooMuch();
  }
  const from = at + PART_LENGTH + nameLength + zip.short(at + 28);
  const own = zip.slice(from, packed);
  const method = zip.short(at + 8);
  if (method !== DEFLATED && (method !== STORED || packed !== unpacked)) {
    throw broken("a part isn't kept as it says");
  }
  const holds = method === DEFLATED ? await unpackedFrom(own, unpacked) : own;
  if (checksumOf(holds) !== zip.long(listed + 16)) {
    throw broken("a part isn't what was packed");
  }
  return {
    name: zip.slice(at + PART_LENGTH, nameLength),
    holds,
    from: at,
    to: from + packed
  };
}

/** Everything the zip lists, found as SheetJS finds it. */
async function partsOf(zip: FileNumbers, length: number): Promise<Part[]> {
  let end = length - END_LENGTH;
  while (end >= 0 && zip.long(end) !== END) {
    end -= 1;
  }
  if (end < 0) {
    throw broken("it has no end");
  }
  const count = zip.short(end + 10);
  if (count !== zip.short(end + 8)) {
    throw broken("it says two numbers of parts");
  }
  if (count > MOST_PARTS) {
    throw refusal(
      `That file has too many parts (over ${MOST_PARTS.toLocaleString("en-US")}) to import safely. Nothing was imported.`
    );
  }
  const parts: (Part & Place)[] = [];
  let left = MOST_UNPACKED;
  let listed = zip.long(end + 16);
  for (let i = 0; i < count; i += 1) {
    const part = await partListed(zip, listed, left);
    if (parts.some(({ from, to }) => part.from < to && from < part.to)) {
      throw broken("two parts share their bytes");
    }
    left -= part.name.length + part.holds.length;
    parts.push(part);
    listed +=
      LISTED_LENGTH +
      zip.short(listed + 28) +
      zip.short(listed + 30) +
      zip.short(listed + 32);
  }
  return parts;
}

const text = (bytes: Uint8Array): string =>
  new TextDecoder("latin1").decode(bytes);

/** As SheetJS looks a part up: whatever its capitals and slashes, and with one before it or none. */
const nameOf = ({ name }: Part): string =>
  text(name).replaceAll("\\", "/").replace(/^\//, "").toLowerCase();

/**
 * A workbook lists the kinds of its parts, a workbook's among them; Excel's binary kind (.xlsb), which the
 * import screens don't offer, names itself there.
 */
const isExcel = (parts: readonly Part[]): boolean =>
  parts.some((part) => {
    const kinds =
      nameOf(part) === "[content_types].xml" ? text(part.holds) : "";
    return (
      /spreadsheetml|ms-excel/i.test(kinds) &&
      !/<Override [^<>]*sheet\.binary/i.test(kinds)
    );
  });

/** SheetJS takes a zip with one of these in it for another kind of file; nothing is read of one here. */
const ANOTHER_KINDS = [
  "meta-inf/manifest.xml",
  "objectdata.xml",
  "index/document.iwa"
];

/** What a sheet may bring with it that is no sheet: a printer's settings, macros. SheetJS takes one for .xlsb. */
const isBinary = (part: Part): boolean => nameOf(part).endsWith(".bin");

const isTwice = (all: readonly string[]): boolean =>
  new Set(all).size < all.length;

/** The parts of a workbook that SheetJS is to have. */
function workbookOf(parts: readonly Part[]): readonly Part[] {
  if (!isExcel(parts)) {
    throw notExcel();
  }
  if (isTwice(parts.map(nameOf))) {
    throw broken("two parts have one name");
  }
  return parts.filter(
    (part) => !ANOTHER_KINDS.includes(nameOf(part)) && !isBinary(part)
  );
}

/** A plain zip of these parts, none of them packed. */
function zipped(parts: readonly Part[]): Bytes {
  const listLength = parts.reduce(
    (sum, { name }) => sum + LISTED_LENGTH + name.length,
    0
  );
  const list = parts.reduce(
    (sum, { name, holds }) => sum + PART_LENGTH + name.length + holds.length,
    0
  );
  const bytes = new Uint8Array(list + listLength + END_LENGTH);
  const view = new DataView(bytes.buffer);
  let at = 0;
  let listed = list;
  for (const { name, holds } of parts) {
    // From the version it needs on, a part's header and its place in the list say the same.
    for (const [marker, from] of [
      [PART, at],
      [LISTED, listed]
    ] as const) {
      const same = from + (marker === PART ? 0 : 2);
      view.setUint32(from, marker, true);
      view.setUint32(same + 18, holds.length, true);
      view.setUint32(same + 22, holds.length, true);
      view.setUint16(same + 26, name.length, true);
    }
    view.setUint32(listed + 42, at, true);
    bytes.set(name, at + PART_LENGTH);
    bytes.set(holds, at + PART_LENGTH + name.length);
    bytes.set(name, listed + LISTED_LENGTH);
    at += PART_LENGTH + name.length + holds.length;
    listed += LISTED_LENGTH + name.length;
  }
  view.setUint32(listed, END, true);
  view.setUint16(listed + 8, parts.length, true);
  view.setUint16(listed + 10, parts.length, true);
  view.setUint32(listed + 12, listLength, true);
  view.setUint32(listed + 16, list, true);
  return bytes;
}

/** What SheetJS opens as a zip, by its first bytes. */
export const isZip = ([p, k, one, other]: Uint8Array): boolean =>
  p === 0x50 &&
  k === 0x4b &&
  one !== undefined &&
  one < 9 &&
  other !== undefined &&
  other < 9;
/** A PDF or a picture, by how one begins. */
const NOT_A_TABLE = /^(%PDF|\x89PNG|\xff\xd8\xff|GIF8)/;

/**
 * A text kind of Excel's from 1986 (SYLK), of which a few letters may ask for a billion rows. A list whose
 * first heading is ID begins as one does, and isn't: SheetJS takes a file for one as long as its lines begin
 * with these, or an escape that may stand for one.
 */
const isSylk = (bytes: Bytes): boolean =>
  /^ID\s*(;[^\r\n]*)?[\r\n]\s*(\x1b|(ID|B|C|E|F|O|P|W|NN)\s*([;\r\n]|$))/.test(
    text(bytes)
  );

export async function bytesOf(file: Blob): Promise<Bytes> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isZip(bytes)) {
    return zipped(
      workbookOf(await partsOf(new FileNumbers(bytes), bytes.length))
    );
  }
  if (isOldOffice(bytes)) {
    const workbook = workbookInOld(bytes);
    if (!workbook) {
      throw notExcel();
    }
    if (!isOldWorkbook(workbook)) {
      throw broken("its workbook is another file");
    }
    return workbook;
  }
  if (
    NOT_A_TABLE.test(String.fromCharCode(...bytes.subarray(0, 8))) ||
    isSylk(bytes)
  ) {
    throw notExcel();
  }
  return bytes;
}
