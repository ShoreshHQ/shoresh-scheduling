/** Zips made by hand, as each kind of writer lays one out, or saying what they like of themselves. */
import { crc32, deflateRawSync } from "node:zlib";

export interface Part {
  readonly name: string;
  readonly holds?: Buffer;
  /** As packed already, when the part is to hold what packing would never make. */
  readonly packed?: Buffer;
  readonly method?: number;
  /** Set in its header beside what `follows` sets. */
  readonly flags?: number;
  /** What the headers say, when that isn't so. */
  readonly says?: number;
  readonly saysPacked?: number;
  readonly saysChecksum?: number;
  readonly marker?: number;
  readonly listedMarker?: number;
  /** Listed this many times. */
  readonly times?: number;
  /** After the name in the part's own header, and in the list. */
  readonly extra?: Buffer;
  readonly listedExtra?: Buffer;
  /** Its sizes only after it: with a marker or without, or marked and long. */
  readonly follows?: "marked" | "bare" | "large";
  /** Both sizes only in the extra field for large files. */
  readonly isLarge?: boolean | "only in the list";
  /** A comment in the list, as some writers leave one. */
  readonly comment?: string;
  /** Bytes no part has, before it. */
  readonly before?: Buffer;
}

const numbers = (...each: readonly (readonly [number, 2 | 4 | 8])[]): Buffer =>
  Buffer.concat(
    each.map(([value, length]) => {
      const bytes = Buffer.alloc(length);
      if (length === 8) {
        bytes.writeBigUInt64LE(BigInt(value));
      } else {
        bytes.writeUIntLE(value, 0, length);
      }
      return bytes;
    })
  );
const NOT_SAID = 0xffffffff;

export function zipOf(
  parts: readonly Part[],
  {
    comment = "",
    hasLargeEnd = false,
    isListedBackwards = false,
    says = {}
  }: {
    readonly comment?: string;
    readonly hasLargeEnd?: boolean;
    readonly isListedBackwards?: boolean;
    readonly says?: {
      /** The number of parts, and the other place it is said in. */ readonly count?: number;
      readonly countOnDisk?: number;
    };
  } = {}
): Buffer<ArrayBuffer> {
  const [out, list]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  let count = 0;
  for (const part of parts) {
    const { method = 8, holds = Buffer.alloc(0), follows } = part;
    const packed =
      part.packed ?? (method === 8 ? deflateRawSync(holds) : holds);
    const name = Buffer.from(part.name);
    const [is, isPacked] = [
      part.says ?? holds.length,
      part.saysPacked ?? packed.length
    ];
    const isLarge = part.isLarge !== undefined && part.isLarge !== false;
    const large = (unpacked: number, inIt: number): Buffer =>
      isLarge
        ? numbers([1, 2], [16, 2], [unpacked, 8], [inIt, 8])
        : Buffer.alloc(0);
    const header = (unpacked: number, inIt: number, extra: Buffer): Buffer =>
      numbers(
        [(part.flags ?? 0) + (follows === undefined ? 0 : 8), 2],
        [method, 2],
        [0, 4],
        [part.saysChecksum ?? crc32(holds), 4],
        [isLarge ? NOT_SAID : inIt, 4],
        [isLarge ? NOT_SAID : unpacked, 4],
        [name.length, 2],
        [extra.length, 2]
      );
    const before = part.before ?? Buffer.alloc(0);
    at += before.length;
    const known = follows === undefined;
    const extra = Buffer.concat([
      part.isLarge === "only in the list"
        ? Buffer.alloc(0)
        : large(known ? is : 0, known ? isPacked : 0),
      part.extra ?? Buffer.alloc(0)
    ]);
    const size = follows === "large" ? 8 : 4;
    const after = known
      ? Buffer.alloc(0)
      : Buffer.concat([
          numbers([0x08074b50, 4]).subarray(follows === "bare" ? 4 : 0),
          numbers([0, 4], [isPacked, size], [is, size])
        ]);
    const own = Buffer.concat([
      before,
      numbers([part.marker ?? 0x04034b50, 4], [20, 2]),
      header(known ? is : 0, known ? isPacked : 0, extra),
      name,
      extra,
      packed,
      after
    ]);
    const listedExtra = Buffer.concat([
      large(is, isPacked),
      part.listedExtra ?? Buffer.alloc(0)
    ]);
    const comment = Buffer.from(part.comment ?? "");
    const listed = Buffer.concat([
      numbers([part.listedMarker ?? 0x02014b50, 4], [20, 2], [20, 2]),
      header(is, isPacked, listedExtra),
      numbers([comment.length, 2], [0, 2], [0, 2], [0, 4], [at, 4]),
      name,
      listedExtra,
      comment
    ]);
    for (let i = 0; i < (part.times ?? 1); i += 1) {
      list.push(listed);
      count += 1;
    }
    out.push(own);
    at += own.length - before.length;
  }
  const listed = Buffer.concat(isListedBackwards ? list.reverse() : list);
  const said = says.count ?? count;
  const largeEnd = Buffer.concat([
    numbers([0x06064b50, 4], [44, 8], [45, 2], [45, 2], [0, 4], [0, 4]),
    numbers([said, 8], [said, 8], [listed.length, 8], [at, 8]),
    numbers([0x07064b50, 4], [0, 4], [at + listed.length, 8], [1, 4])
  ]);
  return Buffer.concat([
    ...out,
    listed,
    ...(hasLargeEnd ? [largeEnd] : []),
    numbers([0x06054b50, 4], [0, 4], [says.countOnDisk ?? said, 2], [said, 2]),
    numbers([listed.length, 4], [at, 4], [comment.length, 2]),
    Buffer.from(comment)
  ]);
}

/** These parts beside the one that makes a zip a workbook. */
export const workbookWith = (
  parts: readonly Part[],
  more?: Parameters<typeof zipOf>[1]
): Buffer<ArrayBuffer> =>
  zipOf(
    [
      {
        name: "[Content_Types].xml",
        holds: Buffer.from("<Types>spreadsheetml</Types>")
      },
      ...parts
    ],
    more
  );
