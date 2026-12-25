/**
 * The page's files packed into one, which the Worker carries: how long their list is, the list as
 * JSON, then the files one after another. build/page.ts packs them, page.ts unpacks them, and only
 * this file knows how.
 */

/** One of the page's files, and what a reply says about it. */
export interface PageFile {
  /** Inside the base path. */
  readonly address: string;
  /** Its content type. */
  readonly type: string;
  readonly etag: string;
  readonly body: Uint8Array<ArrayBuffer>;
}

/** The page for someone who isn't let in: `{{words}}` stands for why. */
export interface RefusalPage {
  readonly html: string;
  /** The SHA-256 of its one style, which its policy allows. */
  readonly styleHash: string;
}

export interface Packed {
  readonly files: readonly PageFile[];
  readonly refusal: RefusalPage;
}

interface List {
  readonly files: readonly (Omit<PageFile, "body"> & {
    readonly length: number;
  })[];
  readonly refusal: RefusalPage;
}

/** How long the list's own length is: 32 bits, little end first. */
const LENGTH_SIZE = 4;

export function pack({ files, refusal }: Packed): Uint8Array<ArrayBuffer> {
  const list: List = {
    files: files.map(({ address, type, etag, body }) => ({
      address,
      type,
      etag,
      length: body.length
    })),
    refusal
  };
  const listed = new TextEncoder().encode(JSON.stringify(list));
  const size = files.reduce((sum, { body }) => sum + body.length, 0);
  const all = new Uint8Array(LENGTH_SIZE + listed.length + size);
  new DataView(all.buffer).setUint32(0, listed.length, true);
  all.set(listed, LENGTH_SIZE);
  let at = LENGTH_SIZE + listed.length;
  for (const { body } of files) {
    all.set(body, at);
    at += body.length;
  }
  return all;
}

/** The files as they were; their bodies are views, so nothing is copied. */
export function unpack(packed: ArrayBuffer): Packed {
  const length = new DataView(packed).getUint32(0, true);
  const { files, refusal } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(packed, LENGTH_SIZE, length))
  ) as List;
  let at = LENGTH_SIZE + length;
  return {
    refusal,
    files: files.map(({ length: size, ...file }) => {
      const body = new Uint8Array(packed, at, size);
      at += size;
      return { ...file, body };
    })
  };
}
