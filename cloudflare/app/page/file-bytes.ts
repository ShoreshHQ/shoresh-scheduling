/**
 * The bytes of a file a person gives an import screen, measured before SheetJS sees them. An .xlsx is
 * a zip, and SheetJS unpacks all of it, on the page's own thread, before today's limits on sheets, rows
 * and cells can look: a file of 10 MB may unpack to 10 GB, and the page would hang. So every part is
 * unpacked here first, as a stream that is counted and let go, and refused as soon as it comes to too
 * much.
 *
 * Nothing the file says of itself is believed, and nothing in it is passed over: its parts must fill it
 * from its first byte to its list of them, each once, and each must be what both its headers say.
 * Whatever can't be accounted for that way is a broken file. Where SheetJS reads a zip its own way, so
 * does this, or the two would measure and unpack different things.
 *
 * The app's build puts this where today's `readImportFile` reads a workbook (build.ts).
 */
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
const LARGE_END = 0x06064b50;
const LARGE_END_AT = 0x07064b50;
const LARGE_SIZES = 0x0001;
const STORED = 0;
const DEFLATED = 8;
/** Set where a part's sizes follow it, as a writer that didn't know them yet leaves them. */
const SIZES_FOLLOW = 8;
/** How long what follows such a part is: with its marker or without, its sizes short or long. */
const FOLLOWING = [12, 16, 20, 24];
/** How long each record is before what differs in length: a part's header, a listed one, the end. */
const PART_LENGTH = 30;
const LISTED_LENGTH = 46;
const END_LENGTH = 22;
const LARGE_END_LENGTH = 12;
const LARGE_END_AT_LENGTH = 20;

/** As the import screens' own refusals are made (c/importEngine `refusal`). */
const refusal = (why: string): Error =>
  Object.assign(new Error(`${why} Nothing was imported.`), {
    ownWords: true,
    importRefused: true
  });
const tooMuch = (): Error =>
  refusal(
    `That file is too large to import (over ${String(MOST_UNPACKED / (1024 * 1024))} MB once it is opened).`
  );
/** The screens say of any other error that the file could not be read. */
const broken = (why: string): Error =>
  new Error(`Not a whole workbook: ${why}`);

interface Sizes {
  readonly packed: number;
  readonly unpacked: number;
}

interface Part extends Sizes {
  /** Where its header is, and where it is itself. */
  readonly at: number;
  readonly from: number;
  readonly isDeflated: boolean;
  readonly doSizesFollow: boolean;
}

/** The file's numbers; one past its end is a broken file. */
class Zip {
  readonly bytes: Uint8Array;
  readonly #view: DataView;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  }
  #within(at: number, length: number): number {
    if (at + length > this.bytes.length) {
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
  slice(at: number, length: number): Uint8Array {
    return this.bytes.subarray(this.#within(at, length), at + length);
  }
}

/** The sizes kept beside a header when they may be large, as SheetJS reads them: 0 where there is none. */
function largeSizes(extra: Uint8Array): Sizes {
  const byte = (at: number): number => extra[at] ?? 0;
  const number = (at: number, length: number): number => {
    let sum = 0;
    for (let i = length - 1; i >= 0; i -= 1) {
      sum = sum * 256 + byte(at + i);
    }
    return sum;
  };
  let sizes: Sizes = { packed: 0, unpacked: 0 };
  let at = 0;
  while (at <= extra.length - 4) {
    if (number(at, 2) === LARGE_SIZES) {
      sizes = { unpacked: number(at + 4, 8), packed: number(at + 12, 8) };
    }
    at += 4 + number(at + 2, 2);
  }
  return sizes;
}
const or = (one: Sizes, other: Sizes): Sizes => ({
  packed: one.packed || other.packed,
  unpacked: one.unpacked || other.unpacked
});

/** One of the parts listed, found where the list says it is, both saying the same of it. */
function partListed(zip: Zip, listed: number, nameLength: number): Part {
  const extraLength = zip.short(listed + 30);
  const large = largeSizes(
    zip.slice(listed + LISTED_LENGTH + nameLength, extraLength)
  );
  const sizes = or(large, {
    packed: zip.long(listed + 20),
    unpacked: zip.long(listed + 24)
  });
  const at = zip.long(listed + 42);
  if (zip.long(at) !== PART) {
    throw broken("a part isn't where it is listed");
  }
  const [flags, method] = [zip.short(at + 6), zip.short(at + 8)];
  const itsExtraLength = zip.short(at + 28);
  const name = zip.slice(at + PART_LENGTH, zip.short(at + 26));
  const listedName = zip.slice(listed + LISTED_LENGTH, nameLength);
  if (
    method !== zip.short(listed + 10) ||
    (method !== STORED && method !== DEFLATED) ||
    name.length !== nameLength ||
    name.some((byte, i) => byte !== listedName[i])
  ) {
    throw broken("a part isn't what it is listed as");
  }
  const doSizesFollow = (flags & SIZES_FOLLOW) !== 0;
  const own = {
    packed: zip.long(at + 18),
    unpacked: zip.long(at + 22)
  };
  const said =
    itsExtraLength === 0
      ? own
      : or(
          large,
          or(
            largeSizes(
              zip.slice(at + PART_LENGTH + nameLength, itsExtraLength)
            ),
            own
          )
        );
  const isAsListed = (size: number, asListed: number): boolean =>
    size === asListed || (size === 0 && doSizesFollow);
  if (
    !isAsListed(said.packed, sizes.packed) ||
    !isAsListed(said.unpacked, sizes.unpacked) ||
    (method === STORED && sizes.packed !== sizes.unpacked)
  ) {
    throw broken("a part isn't as long as it is listed");
  }
  const from = at + PART_LENGTH + nameLength + itsExtraLength;
  zip.slice(from, sizes.packed);
  return {
    ...sizes,
    at,
    from,
    isDeflated: method === DEFLATED,
    doSizesFollow
  };
}

/** Where the list ends the file's end begins, but for the larger form of it some writers put before it. */
function endsAt(zip: Zip, list: number, end: number): boolean {
  if (list === end) {
    return true;
  }
  if (zip.long(list) !== LARGE_END) {
    return false;
  }
  const next = list + LARGE_END_LENGTH + zip.long(list + 4);
  return next + LARGE_END_AT_LENGTH === end && zip.long(next) === LARGE_END_AT;
}

/** A workbook lists its own kinds; SheetJS opens other files too, some with a file in them it opens again. */
const KINDS = "[content_types].xml";
const ANOTHER_KIND =
  /(^|\/)(index\.zip|meta-inf\/manifest\.xml|objectdata\.xml)$|\.iwa$|[\0-\x1f]/;

/** Every part of the zip, in the order they are in it, which together are all of it. */
function partsOf(zip: Zip): Part[] {
  let end = zip.bytes.length - 4;
  while (end >= 0 && zip.long(end) !== END) {
    end -= 1;
  }
  if (end < 0 || end + END_LENGTH + zip.short(end + 20) !== zip.bytes.length) {
    throw broken("it has no end");
  }
  const count = zip.short(end + 10);
  if (count > MOST_PARTS) {
    throw refusal(
      `That file has too many parts (over ${MOST_PARTS.toLocaleString("en-US")}) to import safely.`
    );
  }
  const start = zip.long(end + 16);
  const parts: Part[] = [];
  let isWorkbook = false;
  let listed = start;
  for (let i = 0; i < count; i += 1) {
    if (zip.long(listed) !== LISTED) {
      throw broken("its list stops too soon");
    }
    const nameLength = zip.short(listed + 28);
    const name = String.fromCharCode(
      ...zip.slice(listed + LISTED_LENGTH, nameLength)
    )
      .toLowerCase()
      .replaceAll("\\", "/");
    if (ANOTHER_KIND.test(name)) {
      throw broken("it is another kind of file");
    }
    isWorkbook ||= name === KINDS;
    parts.push(partListed(zip, listed, nameLength));
    listed +=
      LISTED_LENGTH +
      nameLength +
      zip.short(listed + 30) +
      zip.short(listed + 32);
  }
  if (!isWorkbook || !endsAt(zip, listed, end)) {
    throw broken(isWorkbook ? "its list goes on" : "it is no workbook");
  }
  parts.sort((a, b) => a.at - b.at);
  parts.forEach(({ from, packed, doSizesFollow }, i) => {
    const left = (parts[i + 1]?.at ?? start) - (from + packed);
    if (doSizesFollow ? !FOLLOWING.includes(left) : left !== 0) {
      throw broken("its parts aren't one after another");
    }
  });
  if (parts[0]?.at !== 0) {
    throw broken("its first part isn't first");
  }
  return parts;
}

/**
 * How much this unpacks to, counting no further than `most`. A part that doesn't end where the file
 * says it does is refused as any broken file is: SheetJS would unpack it all before it noticed.
 */
async function unpackedLength(packed: Blob, most: number): Promise<number> {
  const reader = packed
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .getReader();
  let length = 0;
  while (length <= most) {
    const { done, value } = await reader.read();
    if (done) {
      return length;
    }
    length += value.length;
  }
  await reader.cancel();
  return length;
}

/** What SheetJS opens as a zip, by its first bytes; anything else is an old .xls, or text. */
const isZip = ([p, k, one, other]: Uint8Array): boolean =>
  p === 0x50 &&
  k === 0x4b &&
  one !== undefined &&
  one < 9 &&
  other !== undefined &&
  other < 9;

export async function bytesOf(file: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isZip(bytes)) {
    return bytes;
  }
  let left = MOST_UNPACKED;
  for (const { from, packed, unpacked, isDeflated } of partsOf(
    new Zip(bytes)
  )) {
    const length = isDeflated
      ? await unpackedLength(file.slice(from, from + packed), left)
      : packed;
    left -= length;
    if (left < 0) {
      throw tooMuch();
    }
    // SheetJS makes room for what a part says it unpacks to, before it unpacks it.
    if (length !== unpacked) {
      throw broken("a part doesn't unpack to what it says");
    }
  }
  return bytes;
}
