/** A file's numbers, as an .xlsx (file-bytes.ts) and an old .xls (old-excel.ts) both write them. */

export type Bytes = Uint8Array<ArrayBuffer>;

/** The screens say of any other error that the file could not be read. */
export const broken = (why: string): Error =>
  new Error(`Not a whole workbook: ${why}`);

/** Numbers and bytes by where they are; one past its end is a broken file. */
export class FileNumbers {
  readonly #bytes: Bytes;
  readonly #view: DataView;

  constructor(bytes: Bytes) {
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
  slice(at: number, length: number): Bytes {
    return this.#bytes.subarray(this.#within(at, length), at + length);
  }
}
