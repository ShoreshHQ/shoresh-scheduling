/**
 * The bytes of a file a person gives an import screen, measured before SheetJS sees them. An .xlsx is
 * a zip, and SheetJS unpacks all of it, on the page's own thread, before today's limits on sheets, rows
 * and cells can look: a file of 10 MB may unpack to 10 GB, and the page would hang. So it is unpacked
 * here first, as a stream that is counted and let go, and refused as soon as it comes to too much. How
 * large the file says it is unpacked is never believed.
 *
 * The app's build puts this where today's `readImportFile` reads a workbook (build.ts).
 */
/** A sheet at today's limit of 1,000,000 cells is about 50 MB of it. */
export const MOST_UNPACKED = 100 * 1024 * 1024;

const ENTRY = 0x04034b50;
const LISTED = 0x02014b50;
const END = 0x06054b50;
const DEFLATED = 8;
/** How long an entry's header is before its name, in the file's list and where the entry is. */
const LISTED_LENGTH = 46;
const ENTRY_LENGTH = 30;

/** As the import screens' own refusals are made (c/importEngine `refusal`). */
const tooMuch = (): Error =>
  Object.assign(
    new Error(
      `That file is too large to import (over ${String(MOST_UNPACKED / (1024 * 1024))} MB once it is opened). Nothing was imported.`
    ),
    { ownWords: true, importRefused: true }
  );

interface Entry {
  readonly isDeflated: boolean;
  /** As packed. */
  readonly length: number;
  readonly from: number;
}

/** Everything the zip lists, found as SheetJS finds it; none where it is no zip, or a broken one. */
function* entriesIn(file: DataView): Generator<Entry> {
  let end = file.byteLength - 22;
  while (end >= 0 && file.getUint32(end, true) !== END) {
    end -= 1;
  }
  if (end < 0) {
    return;
  }
  const count = file.getUint16(end + 10, true);
  let at = file.getUint32(end + 16, true);
  for (let i = 0; i < count; i += 1) {
    if (
      at + LISTED_LENGTH > file.byteLength ||
      file.getUint32(at, true) !== LISTED
    ) {
      return;
    }
    const entry = file.getUint32(at + 42, true);
    if (
      entry + ENTRY_LENGTH <= file.byteLength &&
      file.getUint32(entry, true) === ENTRY
    ) {
      yield {
        isDeflated: file.getUint16(entry + 8, true) === DEFLATED,
        length: file.getUint32(at + 20, true),
        from:
          entry +
          ENTRY_LENGTH +
          file.getUint16(entry + 26, true) +
          file.getUint16(entry + 28, true)
      };
    }
    at +=
      LISTED_LENGTH +
      file.getUint16(at + 28, true) +
      file.getUint16(at + 30, true) +
      file.getUint16(at + 32, true);
  }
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

export async function bytesOf(file: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let left = MOST_UNPACKED;
  for (const { isDeflated, length, from } of entriesIn(
    new DataView(bytes.buffer)
  )) {
    left -= isDeflated
      ? await unpackedLength(file.slice(from, from + length), left)
      : length;
    if (left < 0) {
      throw tooMuch();
    }
  }
  return bytes;
}
