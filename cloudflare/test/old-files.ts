/**
 * Old Office files, laid out as asked: a small disk of sectors, a table of which follows which, and a
 * directory. SheetJS writes one way only; Excel's own have their sectors in any order.
 */
const FREE = -1;
const END = -2;
const SMALL = 4096;

export interface Stream {
  readonly name: string;
  readonly holds: Uint8Array;
  /** Kept in a thing put in a sheet, not in the file itself. */
  readonly isInside?: boolean;
}
export interface Layout {
  readonly size?: 512 | 4096;
  /** Every sector after the one that follows it. */
  readonly isBackwards?: boolean;
}

const sectorsOf = (bytes: Uint8Array, size: number): Buffer[] =>
  Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => {
    const sector = Buffer.alloc(size);
    sector.set(bytes.subarray(i * size, (i + 1) * size));
    return sector;
  });

export function oldFileOf(
  streams: readonly Stream[],
  { size = 512, isBackwards = false }: Layout = {}
): Buffer {
  const sectors: Buffer[] = [];
  const follows: number[] = [];
  /** Where it begins, once it is kept. */
  const keep = (bytes: Uint8Array): number => {
    const own = sectorsOf(bytes, size);
    if (own.length === 0) {
      return END;
    }
    const from = sectors.length;
    const last = own.length - 1;
    for (const [i, sector] of (isBackwards
      ? own.toReversed()
      : own
    ).entries()) {
      const isEnd = i === (isBackwards ? 0 : last);
      sectors.push(sector);
      follows.push(isEnd ? END : from + i + (isBackwards ? -1 : 1));
    }
    return isBackwards ? from + last : from;
  };

  const small: Buffer[] = [];
  const smallFollows: number[] = [];
  const starts = streams.map(({ holds }) => {
    if (holds.length >= SMALL) {
      return keep(holds);
    }
    const own = sectorsOf(holds, 64);
    const from = small.length;
    small.push(...own);
    smallFollows.push(
      ...own.map((_, i) => (i === own.length - 1 ? END : from + i + 1))
    );
    return from;
  });
  const numbers = (all: readonly number[]): Buffer => {
    const bytes = Buffer.alloc(all.length * 4);
    all.forEach((one, i) => bytes.writeInt32LE(one, i * 4));
    return bytes;
  };
  const root = keep(Buffer.concat(small));
  const smallTable = keep(numbers(smallFollows));

  const entry = (
    name: string,
    kind: number,
    [left, right, inIt]: readonly number[],
    start: number,
    length: number
  ): Buffer => {
    const bytes = Buffer.alloc(128);
    bytes.write(name, "utf16le");
    bytes.writeUInt16LE((name.length + 1) * 2, 64);
    bytes[66] = kind;
    [left, right, inIt].forEach((one, i) =>
      bytes.writeInt32LE(one ?? FREE, 68 + i * 4)
    );
    bytes.writeInt32LE(start, 116);
    bytes.writeUInt32LE(length, 120);
    return bytes;
  };
  // The root, a thing in a sheet, then the streams: each beside the last of its own.
  const next = (from: number, isInside: boolean): number => {
    const i = streams.findIndex(
      (stream, at) => at >= from && (stream.isInside ?? false) === isInside
    );
    return i < 0 ? FREE : i + 2;
  };
  const directory = keep(
    Buffer.concat([
      entry("Root Entry", 5, [FREE, FREE, 1], root, small.length * 64),
      entry("MBD0001", 1, [next(0, false), FREE, next(0, true)], 0, 0),
      ...streams.map(({ name, holds, isInside = false }, i) =>
        entry(
          name,
          2,
          // On either side, as a tree has them.
          i % 2 === 0
            ? [next(i + 1, isInside), FREE, FREE]
            : [FREE, next(i + 1, isInside), FREE],
          starts[i] ?? END,
          holds.length
        )
      )
    ])
  );

  const perSector = size / 4;
  const others = sectors.length;
  let tables = 0;
  let lists = 0;
  while (tables * perSector < others + tables + lists) {
    tables += 1;
    lists = Math.ceil(Math.max(0, tables - 109) / (perSector - 1));
  }
  const table = Array.from({ length: tables }, (_, i) => others + i);
  const listed = [
    ...table,
    ...Array<number>(109 + lists * (perSector - 1) - tables).fill(FREE)
  ];
  const all = [
    ...follows,
    ...Array<number>(tables).fill(-3),
    ...Array<number>(lists).fill(-4)
  ];
  all.push(...Array<number>(tables * perSector - all.length).fill(FREE));

  const header = Buffer.alloc(size);
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  header.set(size === 512 ? [3, 0, 0xfe, 0xff, 9] : [4, 0, 0xfe, 0xff, 12], 26);
  header[32] = 6;
  header.writeInt32LE(tables, 44);
  header.writeInt32LE(directory, 48);
  header.writeInt32LE(SMALL, 56);
  header.writeInt32LE(smallTable, 60);
  header.writeInt32LE(sectorsOf(numbers(smallFollows), size).length, 64);
  header.writeInt32LE(lists === 0 ? END : others + tables, 68);
  header.writeInt32LE(lists, 72);
  numbers(listed.slice(0, 109)).copy(header, 76);
  return Buffer.concat([
    header,
    ...sectors,
    numbers(all),
    ...Array.from({ length: lists }, (_, i) => {
      const from = 109 + i * (perSector - 1);
      return numbers([
        ...listed.slice(from, from + perSector - 1),
        i === lists - 1 ? END : others + tables + i + 1
      ]);
    })
  ]);
}
