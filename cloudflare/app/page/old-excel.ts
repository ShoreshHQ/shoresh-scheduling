/**
 * The workbook in an old .xls. Such a file is a small disk of its own: sectors, a table of which sector
 * follows which, and a directory. SheetJS copies all that every entry names, as often as they name it, so
 * a small file could use up the tab's memory. It also opens a workbook on its own, so that is all it
 * gets: found as SheetJS finds it, with no sector taken twice.
 */
import { broken, FileNumbers, type Bytes } from "./file-numbers.ts";

const STARTS = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
export const isOldOffice = (bytes: Uint8Array): boolean =>
  STARTS.every((byte, i) => bytes[i] === byte);
/** What the workbook in one begins with, as does one saved alone; SheetJS opens anything else as what it is. */
export const isOldWorkbook = ([kind, version]: Uint8Array): boolean =>
  kind === 0x09 && version !== undefined && version <= 0x08;

/** How the versions of these files cut them up. */
const SECTOR_SIZES = new Map([
  [3, 512],
  [4, 4096]
]);
const NUMBER = 4;
const ENTRY = 128;
/** What is shorter than this is kept in small sectors, which are together one thing of the root's. */
const SMALL = 4096;
const SMALL_SECTOR = 64;
/** The table's first sectors are listed in the file's header, any more in sectors of their own. */
const LISTED_IN_HEADER = 109;

interface Entry {
  readonly name: string;
  /** The entries beside it, and the first of those in it. */
  readonly beside: readonly number[];
  readonly inIt: number;
  readonly first: number;
  readonly length: number;
}

/** The sectors from the first on, till none follows. */
function chain(
  first: number,
  followedBy: (sector: number) => number,
  sectors: number
): number[] {
  const taken = new Set<number>();
  // What marks an end is a number no file has as many sectors as.
  for (let sector = first; sector < sectors; sector = followedBy(sector)) {
    if (taken.has(sector)) {
      throw broken("its sectors go round in a ring");
    }
    taken.add(sector);
  }
  return [...taken];
}

function joined(pieces: readonly Bytes[], length = Infinity): Bytes {
  const all = new Uint8Array(
    pieces.reduce((sum, piece) => sum + piece.length, 0)
  );
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all.subarray(0, length);
}

const numberIn = (bytes: Bytes, i: number): number =>
  new FileNumbers(bytes).long(i * NUMBER);

class OldFile {
  readonly #bytes: Bytes;
  readonly #size: number;
  readonly #sectors: number;
  readonly #table: Bytes;

  constructor(bytes: Bytes) {
    const header = new FileNumbers(bytes.subarray(0, 512));
    const size = SECTOR_SIZES.get(header.short(26));
    if (size === undefined) {
      throw broken("no version of an old Excel file");
    }
    this.#bytes = bytes;
    this.#size = size;
    this.#sectors = Math.ceil(bytes.length / size) - 1;
    this.#table = this.#tableListed(header);
  }

  /** The last one may be cut short. */
  #sector(i: number): Bytes {
    return this.#bytes.subarray((i + 1) * this.#size, (i + 2) * this.#size);
  }

  #tableListed(header: FileNumbers): Bytes {
    const listed = Array.from({ length: LISTED_IN_HEADER }, (_, i) =>
      header.long(76 + i * NUMBER)
    );
    const inSector = this.#size / NUMBER - 1;
    const more = chain(
      header.long(68),
      (sector) => numberIn(this.#sector(sector), inSector),
      this.#sectors
    );
    for (const sector of more) {
      for (let i = 0; i < inSector; i += 1) {
        listed.push(numberIn(this.#sector(sector), i));
      }
    }
    const end = listed.findIndex((sector) => sector >= this.#sectors);
    const own = end < 0 ? listed : listed.slice(0, end);
    if (new Set(own).size < own.length) {
      throw broken("its table lists a sector twice");
    }
    return joined(own.map((sector) => this.#sector(sector)));
  }

  /** What is kept from this sector on, as long as this at most. */
  from(first: number, length = Infinity): Bytes {
    const sectors = chain(
      first,
      (sector) => numberIn(this.#table, sector),
      this.#sectors
    );
    return joined(
      sectors.map((sector) => this.#sector(sector)),
      length
    );
  }
}

const entriesIn = (directory: Bytes): Entry[] =>
  Array.from({ length: Math.floor(directory.length / ENTRY) }, (_, i) => {
    const bytes = directory.subarray(i * ENTRY, (i + 1) * ENTRY);
    const entry = new FileNumbers(bytes);
    return {
      name: new TextDecoder("utf-16le")
        .decode(bytes.subarray(0, Math.max(0, entry.short(64) - 2)))
        .toUpperCase(),
      beside: [entry.long(68), entry.long(72)],
      inIt: entry.long(76),
      first: entry.long(116),
      length: entry.long(120)
    };
  });

/** What the file itself has in it, not what is in a thing put in a sheet, which may be a workbook too. */
function outermost(entries: readonly Entry[]): Entry[] {
  const found = new Set<Entry>();
  const toLookAt = [entries[0]?.inIt ?? Infinity];
  for (let next = toLookAt.pop(); next !== undefined; next = toLookAt.pop()) {
    const entry = entries[next];
    if (entry && !found.has(entry)) {
      found.add(entry);
      toLookAt.push(...entry.beside);
    }
  }
  return [...found];
}

/** The workbook's own bytes; undefined when it is another kind of old Office file. */
export function workbookInOld(bytes: Bytes): Bytes | undefined {
  const file = new OldFile(bytes);
  const header = new FileNumbers(bytes);
  const entries = entriesIn(file.from(header.long(48)));
  const streams = outermost(entries);
  const named = (name: string): Entry | undefined =>
    streams.find((entry) => entry.name === name);
  if (named("ENCRYPTEDPACKAGE") ?? named("ENCRYPTION")) {
    throw broken("it is locked");
  }
  const workbook = named("WORKBOOK") ?? named("BOOK");
  if (!workbook) {
    return undefined;
  }
  const { first, length } = workbook;
  if (length >= SMALL) {
    return file.from(first, length);
  }
  const small = file.from(entries[0]?.first ?? Infinity);
  const table = file.from(header.long(60));
  const sectors = chain(
    first,
    (sector) => numberIn(table, sector),
    Math.ceil(small.length / SMALL_SECTOR)
  );
  return joined(
    sectors.map((i) =>
      small.subarray(i * SMALL_SECTOR, (i + 1) * SMALL_SECTOR)
    ),
    length
  );
}
