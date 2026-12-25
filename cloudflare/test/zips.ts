/** Zips made by hand, so that one can say what it likes of itself. */

/** A zip of one deflated entry, listed `times` times, saying it is `length` long and unpacks to `says` bytes. */
export function zip(
  packed: Buffer,
  {
    says,
    times = 1,
    method = 8,
    length = packed.length
  }: {
    readonly says: number;
    readonly times?: number;
    readonly method?: number;
    readonly length?: number;
  }
): Buffer<ArrayBuffer> {
  const name = Buffer.from("xl/a.xml");
  const sizes = (header: Buffer, at: number): void => {
    header.writeUInt32LE(length, at);
    header.writeUInt32LE(says, at + 4);
    header.writeUInt16LE(name.length, at + 8);
  };
  const entry = Buffer.alloc(30);
  entry.writeUInt32LE(0x04034b50, 0);
  entry.writeUInt16LE(method, 8);
  sizes(entry, 18);
  const listed = Buffer.alloc(46);
  listed.writeUInt32LE(0x02014b50, 0);
  listed.writeUInt16LE(method, 10);
  sizes(listed, 20);
  const list = Array.from({ length: times }, () => [listed, name]).flat();
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(times, 10);
  end.writeUInt32LE(entry.length + name.length + packed.length, 16);
  return Buffer.concat([entry, name, packed, ...list, end]);
}
