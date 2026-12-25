/**
 * The bytes of a file a person gives an import screen, as SheetJS is to see them. An .xlsx is a zip, and
 * SheetJS unpacks all of it, on the page's own thread, before today's limits on sheets, rows and cells
 * can look: a file of 10 MB may unpack to 10 GB, and the page would hang. A check beside it could always
 * read the zip a little otherwise than SheetJS does. So SheetJS never gets the zip: each part listed in
 * it is unpacked here, no further than the limit, and SheetJS gets a plain zip made of what came out.
 * What no part holds isn't handed on; a part that isn't what the zip says of it is a broken file.
 *
 * The app's build puts this where today's `readImportFile` reads a workbook (build.ts).
 */
import { inflated } from "./inflate.ts";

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
const refusal = (why: string): Error =>
  Object.assign(new Error(why), { ownWords: true, importRefused: true });
const tooMuch = (): Error =>
  refusal(
    `That file is too large to import (over ${String(MOST_UNPACKED / (1024 * 1024))} MB once it is opened). Nothing was imported.`
  );
const notExcel = (): Error =>
  refusal("Shoresh reads Excel files. Save it as Excel (.xlsx) and try again.");
/** The screens say of any other error that the file could not be read. */
const broken = (why: string): Error =>
  new Error(`Not a whole workbook: ${why}`);

interface Part {
  readonly name: Uint8Array;
  readonly holds: Uint8Array;
}

/** The file's numbers; one past its end is a broken file. */
class Zip {
  readonly #bytes: Uint8Array;
  readonly #view: DataView;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  }
  #within(at: number, length: number): number {
    if (at + length > this.#bytes.length) {
      throw broken("it ends too soon");
    }
    return at;
  }
  short(at: number): number {
    return this.#view.getUint16(this.#within(at, 2), true);
  }
  long(at: number): number {
    return this.#view.getUint32(this.#within(at, 4), true);
  }
  longer(at: number): number {
    return this.long(at) + this.long(at + 4) * 2 ** 32;
  }
  slice(at: number, length: number): Uint8Array {
    return this.#bytes.subarray(this.#within(at, length), at + length);
  }
}

/** A listed part's sizes, which a writer may keep in a field for large files whatever they are. */
function sizesOf(
  zip: Zip,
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

/** One of the parts listed, unpacked, when there is room for it. */
function partListed(zip: Zip, listed: number, most: number): Part {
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
  if (unpacked > most) {
    throw tooMuch();
  }
  const nameLength = zip.short(at + 26);
  const own = zip.slice(
    at + PART_LENGTH + nameLength + zip.short(at + 28),
    packed
  );
  const method = zip.short(at + 8);
  if (method !== DEFLATED && (method !== STORED || packed !== unpacked)) {
    throw broken("a part isn't kept as it says");
  }
  return {
    name: zip.slice(at + PART_LENGTH, nameLength),
    holds: method === DEFLATED ? inflated(own, unpacked) : own
  };
}

/** Everything the zip lists, found as SheetJS finds it. */
function partsOf(zip: Zip, length: number): Part[] {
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
  const parts: Part[] = [];
  let left = MOST_UNPACKED;
  let listed = zip.long(end + 16);
  for (let i = 0; i < count; i += 1) {
    const part = partListed(zip, listed, left);
    left -= part.holds.length;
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

/** SheetJS opens other files too, some with a file in them it would open again. */
const ANOTHER_KIND =
  /(^|[/\\])(index\.zip|meta-inf[/\\]manifest\.xml|objectdata\.xml)$|\.iwa$|[\0-\x1f]/i;

/** A workbook lists the kinds of its parts, a workbook's among them. */
function isExcel(parts: readonly Part[]): boolean {
  return (
    !parts.some(({ name }) => ANOTHER_KIND.test(text(name))) &&
    parts.some(
      ({ name, holds }) =>
        /^\/?\[content_types\]\.xml$/i.test(text(name)) &&
        /spreadsheetml|ms-excel/i.test(text(holds))
    )
  );
}

/** A plain zip of these parts, none of them packed. */
function zipped(parts: readonly Part[]): Uint8Array {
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
const isZip = ([p, k, one, other]: Uint8Array): boolean =>
  p === 0x50 &&
  k === 0x4b &&
  one !== undefined &&
  one < 9 &&
  other !== undefined &&
  other < 9;
/** A PDF or a picture, by how one begins. */
const NOT_A_TABLE = /^(%PDF|\x89PNG|\xff\xd8\xff|GIF8)/;
/** An old Office file; an Excel one has a "Workbook" or "Book" in it, or is locked with a password. */
const OLD_OFFICE = "\xd0\xcf\x11\xe0";
const OLD_EXCEL = /b\0o\0o\0k\0|E\0n\0c\0r\0y\0p\0t\0/i;

export async function bytesOf(file: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isZip(bytes)) {
    const parts = partsOf(new Zip(bytes), bytes.length);
    if (!isExcel(parts)) {
      throw notExcel();
    }
    return zipped(parts);
  }
  const start = String.fromCharCode(...bytes.subarray(0, 8));
  if (
    NOT_A_TABLE.test(start) ||
    (start.startsWith(OLD_OFFICE) && !OLD_EXCEL.test(text(bytes)))
  ) {
    throw notExcel();
  }
  return bytes;
}
