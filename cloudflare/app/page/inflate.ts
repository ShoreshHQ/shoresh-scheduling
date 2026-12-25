/**
 * What a zip's packed part (DEFLATE, RFC 1951) unpacks to, when that is as long as it says and the part
 * ends where it says. A browser's own unpacker can't be asked: it doesn't say where a part ended, and
 * what follows that end is refused by some and passed over by others.
 */
const broken = (): Error =>
  new Error("Not a whole workbook: a packed part is broken");

/** The code lengths' own order, and what each length and distance code begins from and adds bits to. */
const ORDER = [
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15
];
const LENGTHS = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67,
  83, 99, 115, 131, 163, 195, 227, 258
];
const LENGTH_BITS = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5,
  5, 5, 0
];
const DISTANCES = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
  1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577
];
const DISTANCE_BITS = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11,
  11, 12, 12, 13, 13
];
const END_OF_BLOCK = 256;
const LONGEST_CODE = 15;

/** What each code means, found by its next `bits` bits: the symbol times 16, and the code's length. */
interface Codes {
  readonly bits: number;
  readonly meaning: Uint16Array;
}

/** The codes of symbols whose codes are this long, 0 for one never used. */
function codesOf(lengths: readonly number[]): Codes {
  const bits = Math.max(1, ...lengths);
  const meaning = new Uint16Array(1 << bits);
  let code = 0;
  for (let length = 1; length <= bits; length += 1) {
    lengths.forEach((one, symbol) => {
      if (one !== length) {
        return;
      }
      if (code >= 1 << length) {
        throw broken();
      }
      // A code is kept highest bit first, among numbers kept lowest bit first.
      let turned = 0;
      for (let bit = 0; bit < length; bit += 1) {
        turned |= ((code >> bit) & 1) << (length - 1 - bit);
      }
      for (let at = turned; at < meaning.length; at += 1 << length) {
        meaning[at] = symbol * 16 + length;
      }
      code += 1;
    });
    code *= 2;
  }
  return { bits, meaning };
}

const times = (count: number, length: number): number[] =>
  Array.from({ length: count }, () => length);
const FIXED: readonly [Codes, Codes] = [
  codesOf([
    ...times(144, 8),
    ...times(112, 9),
    ...times(24, 7),
    ...times(8, 8)
  ]),
  codesOf(times(30, 5))
];

/** The packed bytes, taken some bits at a time, the lowest first. */
class Bits {
  readonly #bytes: Uint8Array;
  #at = 0;
  #held = 0;
  #count = 0;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }
  #hold(count: number): void {
    while (this.#count < count) {
      // A last code is looked up with bits after it, which may be past the end: they are 0.
      if (this.#at > this.#bytes.length + 2) {
        throw broken();
      }
      this.#held |= (this.#bytes[this.#at] ?? 0) << this.#count;
      this.#at += 1;
      this.#count += 8;
    }
  }
  #drop(count: number): void {
    this.#held >>>= count;
    this.#count -= count;
  }
  take(count: number): number {
    this.#hold(count);
    const taken = this.#held & ((1 << count) - 1);
    this.#drop(count);
    return taken;
  }
  symbol({ bits, meaning }: Codes): number {
    this.#hold(bits);
    const found = meaning[this.#held & (meaning.length - 1)] ?? 0;
    if (found === 0) {
      throw broken();
    }
    this.#drop(found % 16);
    return found >> 4;
  }
  toNextByte(): void {
    this.#drop(this.#count % 8);
  }
  /** Whether every byte has been taken from, and none past the last. */
  get isAtEnd(): boolean {
    return this.#at - (this.#count >> 3) === this.#bytes.length;
  }
}

/** The codes a block brings with it, their lengths packed by codes of their own. */
function codesIn(bits: Bits): readonly [Codes, Codes] {
  const [literals, distances, own] = [
    bits.take(5) + 257,
    bits.take(5) + 1,
    bits.take(4) + 4
  ];
  const ownLengths = times(ORDER.length, 0);
  for (const symbol of ORDER.slice(0, own)) {
    ownLengths[symbol] = bits.take(3);
  }
  const codes = codesOf(ownLengths);
  const lengths: number[] = [];
  while (lengths.length < literals + distances) {
    const symbol = bits.symbol(codes);
    if (symbol <= LONGEST_CODE) {
      lengths.push(symbol);
    } else if (symbol === 16) {
      const last = lengths.at(-1);
      if (last === undefined) {
        throw broken();
      }
      lengths.push(...times(bits.take(2) + 3, last));
    } else {
      lengths.push(
        ...times(symbol === 17 ? bits.take(3) + 3 : bits.take(7) + 11, 0)
      );
    }
  }
  if (lengths.length !== literals + distances) {
    throw broken();
  }
  return [
    codesOf(lengths.slice(0, literals)),
    codesOf(lengths.slice(literals))
  ];
}

/** Unpacks one block after the `at` bytes there are, and says how many there are then. */
function unpackBlock(
  bits: Bits,
  [literals, distances]: readonly [Codes, Codes],
  out: Uint8Array,
  from: number
): number {
  let at = from;
  for (;;) {
    const symbol = bits.symbol(literals);
    if (symbol === END_OF_BLOCK) {
      return at;
    }
    if (symbol < END_OF_BLOCK) {
      if (at >= out.length) {
        throw broken();
      }
      out[at] = symbol;
      at += 1;
      continue;
    }
    const longer = symbol - END_OF_BLOCK - 1;
    const length =
      (LENGTHS[longer] ?? Infinity) + bits.take(LENGTH_BITS[longer] ?? 0);
    const further = bits.symbol(distances);
    const back =
      (DISTANCES[further] ?? Infinity) + bits.take(DISTANCE_BITS[further] ?? 0);
    if (back > at || at + length > out.length) {
      throw broken();
    }
    // Byte by byte: it may repeat what it is just writing.
    for (const end = at + length; at < end; at += 1) {
      out[at] = out[at - back] ?? 0;
    }
  }
}

/** A block kept as it is, after its length said twice, the second time with every bit turned over. */
function copyBlock(bits: Bits, out: Uint8Array, from: number): number {
  bits.toNextByte();
  const length = bits.take(8) + bits.take(8) * 256;
  const turned = bits.take(8) + bits.take(8) * 256;
  if (length + turned !== 0xffff || from + length > out.length) {
    throw broken();
  }
  for (let at = from; at < from + length; at += 1) {
    out[at] = bits.take(8);
  }
  return from + length;
}

/** These bytes unpacked, which must come to `length` exactly and take all of them. */
export function inflated(packed: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  const bits = new Bits(packed);
  let at = 0;
  let isLast = false;
  while (!isLast) {
    isLast = bits.take(1) === 1;
    const kind = bits.take(2);
    if (kind === 3) {
      throw broken();
    }
    at =
      kind === 0
        ? copyBlock(bits, out, at)
        : unpackBlock(bits, kind === 1 ? FIXED : codesIn(bits), out, at);
  }
  if (at !== length || !bits.isAtEnd) {
    throw broken();
  }
  return out;
}
