/**
 * An old .xls is a small disk of its own, and SheetJS is given only the workbook in it
 * (app/page/old-excel.ts): it reads there what it reads in the file, however the file is laid out, and a
 * file made to be copied without end is refused. All are made here.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { Worker } from "node:worker_threads";
import { bytesOf } from "../app/page/file-bytes.ts";
import { oldFileOf, type Stream } from "./old-files.ts";

type SheetJs = typeof import("xlsx");
const {
  CFB: cfb,
  read,
  utils,
  write
} = createRequire(path.join(import.meta.dirname, "../../package.json"))(
  "xlsx"
) as Omit<SheetJs, "CFB"> & { readonly CFB: object };
const { find, read: opened } = cfb as {
  readonly find: (
    file: object,
    name: string
  ) => { readonly content: Uint8Array } | null;
  readonly read: (bytes: Buffer, how: object) => object;
};

const saved = (
  rows: readonly (readonly unknown[])[],
  bookType: "biff8" | "biff5"
): Buffer => {
  const book = utils.book_new();
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet(rows.map((row) => [...row]))
  );
  return write(book, { type: "buffer", bookType }) as Buffer;
};
const workbookIn = (bytes: Buffer): Buffer => {
  const file = opened(bytes, { type: "buffer" });
  const its = find(file, "/Workbook") ?? find(file, "/Book");
  assert.ok(its);
  return Buffer.from(its.content);
};
const ROWS = [["Activity"], ["Chess"], ["Judo"]];
const LARGE = Array.from({ length: 3000 }, (_, i) => [
  `Activity ${String(i)}`,
  "Barn"
]);
const small = workbookIn(saved(ROWS, "biff8"));
const large = workbookIn(saved(LARGE, "biff8"));
const workbook = (holds: Uint8Array): Stream => ({ name: "Workbook", holds });
const other = (name: string, length: number): Stream => ({
  name,
  holds: Buffer.alloc(length, 7)
});

const given = async (bytes: Buffer): Promise<Buffer> =>
  Buffer.from(await bytesOf(new Blob([Uint8Array.from(bytes)])));
const opens = async (bytes: Buffer, its: Uint8Array): Promise<void> => {
  const alone = await given(bytes);
  assert.deepEqual(alone, Buffer.from(its));
  assert.deepEqual(
    read(alone, { type: "buffer" }).Sheets,
    read(bytes, { type: "buffer" }).Sheets
  );
};
const refused = (bytes: Buffer, why: RegExp | object): Promise<void> =>
  assert.rejects(given(bytes), why);
/** The same, of a file that might be read for ever: away from here, where it can be stopped. */
async function refusedInTime(bytes: Buffer, why: RegExp): Promise<void> {
  const reads = `const { workerData, parentPort } = require("node:worker_threads");
    import(workerData.from).then(({ bytesOf }) => bytesOf(new Blob([workerData.bytes])))
      .then(() => "opened", String).then((said) => parentPort.postMessage(said));`;
  const from = new URL("../app/page/file-bytes.ts", import.meta.url).href;
  const worker = new Worker(reads, { eval: true, workerData: { from, bytes } });
  const said = await new Promise<unknown>((resolve) => {
    worker.once("message", resolve);
    setTimeout(resolve, 10_000, "still reading").unref();
  });
  await worker.terminate();
  assert.match(String(said), why);
}
const notExcel = {
  message: "Shoresh reads Excel files. Save it as Excel (.xlsx) and try again.",
  ownWords: true,
  importRefused: true
};
/** The same file with a number in it changed. */
const changed = (bytes: Buffer, at: number, to: number): Buffer => {
  const copy = Buffer.from(bytes);
  copy.writeInt32LE(to, at);
  return copy;
};
/** Where a sector is, and the place in the table that says what follows it. */
const sectorAt = (sector: number): number => (sector + 1) * 512;
const followsAt = (bytes: Buffer, sector: number): number =>
  sectorAt(bytes.readInt32LE(76)) + sector * 4;
const entryAt = (bytes: Buffer, i: number): number =>
  sectorAt(bytes.readInt32LE(48)) + i * 128;

describe("an old .xls is opened", () => {
  for (const bookType of ["biff8", "biff5"] as const) {
    for (const [size, rows] of Object.entries({ small: ROWS, large: LARGE })) {
      it(`as SheetJS writes a ${size} one, ${bookType}`, async () => {
        const bytes = saved(rows, bookType);
        const alone = await given(bytes);
        assert.deepEqual(alone, workbookIn(bytes));
        assert.deepEqual(
          utils.sheet_to_json(
            read(alone, { type: "buffer" }).Sheets["Sheet1"] ?? {},
            { header: 1 }
          ),
          rows
        );
      });
    }
  }

  for (const size of [512, 4096] as const) {
    for (const isBackwards of [false, true]) {
      it(`with sectors of ${String(size)}, ${isBackwards ? "last first" : "in order"}`, async () => {
        for (const its of [small, large, Buffer.concat([large, small])]) {
          await opens(
            oldFileOf(
              [
                other("\u0005SummaryInformation", 300),
                workbook(its),
                other("Ctls", 5000)
              ],
              { size, isBackwards }
            ),
            its
          );
        }
      });
    }
  }

  it("a large one, whose table is listed in sectors of its own", async () => {
    const its = Buffer.concat([large, Buffer.alloc(9 * 1024 * 1024)]);
    for (const isBackwards of [false, true]) {
      const bytes = oldFileOf([workbook(its)], { isBackwards });
      assert.ok(bytes.readInt32LE(72) > 0);
      assert.ok((await given(bytes)).equals(its));
    }
  });

  it("the longest kept in small sectors, and the shortest that isn't", async () => {
    for (const length of [4095, 4096]) {
      const its = Buffer.concat([small, Buffer.alloc(length - small.length)]);
      await opens(oldFileOf([other("Ctls", 9), workbook(its)]), its);
    }
  });

  it("whichever way its name is written, and one from before Excel 97", async () => {
    await opens(oldFileOf([{ name: "WORKBOOK", holds: small }]), small);
    await opens(
      oldFileOf([{ name: "Book", holds: large }, workbook(small)]),
      small
    );
    await opens(oldFileOf([{ name: "Book", holds: large }]), large);
  });

  it("but not a workbook put in one of its sheets", async () => {
    const inside = { ...workbook(large), isInside: true };
    await opens(oldFileOf([inside, other("Ctls", 9), workbook(small)]), small);
    await refused(oldFileOf([inside, other("WordDocument", 9)]), notExcel);
  });

  it("when its last sector is cut short, as some writers leave it", async () => {
    const bytes = oldFileOf([workbook(large)]);
    // The table is last, and what is missing says nothing of a sector there is.
    await opens(bytes.subarray(0, bytes.length - 8), large);
  });
});

describe("an old Office file is refused", () => {
  it("when it is another kind", () =>
    refused(oldFileOf([other("WordDocument", 5000)]), notExcel));

  it("when what it calls its workbook is another file, which SheetJS would open", async () => {
    const xlsx = Buffer.from("PK\x03\x04");
    for (const holds of [
      Buffer.concat([xlsx, Buffer.alloc(5000)]),
      oldFileOf([{ name: "Workbook", holds: Buffer.alloc(5000, 9) }]),
      Buffer.from("ID;P\nC;Y9"),
      // One of Lotus's, a program of the 1980s.
      Buffer.from([0, 0, 2, 0, 4, 4]),
      Buffer.from([9]),
      Buffer.from([9, 9])
    ]) {
      await refused(
        oldFileOf([{ name: "Workbook", holds }]),
        /its workbook is another file/
      );
    }
  });

  it("when it is locked with a password", async () => {
    for (const name of ["EncryptedPackage", "encryption"]) {
      await refused(
        oldFileOf([other(name, 5000), workbook(small)]),
        /it is locked/
      );
    }
  });

  it("when its sectors go round in a ring: the workbook's, the directory's, the table's own list", async () => {
    const bytes = oldFileOf([workbook(large)]);
    const first = bytes.readInt32LE(entryAt(bytes, 2) + 116);
    await refusedInTime(
      changed(bytes, followsAt(bytes, first + 3), first + 1),
      /in a ring/
    );
    const directory = bytes.readInt32LE(48);
    await refusedInTime(
      changed(bytes, followsAt(bytes, directory), directory),
      /in a ring/
    );
    const long = oldFileOf([workbook(Buffer.alloc(8 * 1024 * 1024))]);
    const list = long.readInt32LE(68);
    await refusedInTime(changed(long, sectorAt(list) + 508, list), /in a ring/);
    const tiny = oldFileOf([workbook(Buffer.alloc(300))]);
    await refusedInTime(
      changed(tiny, sectorAt(tiny.readInt32LE(60)), 0),
      /in a ring/
    );
  });

  it("when its table lists a sector twice", () => {
    const bytes = oldFileOf([workbook(large)]);
    return refused(
      changed(bytes, 80, bytes.readInt32LE(76)),
      /lists a sector twice/
    );
  });

  it("when it is of no version there is, or ends in its header", async () => {
    const bytes = oldFileOf([workbook(small)]);
    await refused(changed(bytes, 26, -0x20000 + 5), /no version/);
    await refused(bytes.subarray(0, 300), /ends too soon/);
  });

  it("for no more than it is: entries beside each other in a ring, or thousands of one workbook", async () => {
    const bytes = oldFileOf([workbook(large), other("Ctls", 9)]);
    // SheetJS itself never comes to the end of these.
    const ring = changed(bytes, entryAt(bytes, 3) + 72, 2);
    assert.deepEqual(await given(ring), large);
    const many = Array.from({ length: 9000 }, (_, i) =>
      other(`s${String(i)}`, 0)
    );
    const copies = oldFileOf([workbook(large), ...many]);
    const first = copies.readInt32LE(entryAt(copies, 2) + 116);
    for (let i = 3; i < 9002; i += 1) {
      copies.writeInt32LE(first, entryAt(copies, i) + 116);
      copies.writeInt32LE(large.length, entryAt(copies, i) + 120);
    }
    assert.deepEqual(await given(copies), large);
  });
});
