/**
 * SheetJS is never given a file as it came, but what the page unpacked of it (app/page/file-bytes.ts):
 * files as each kind of writer makes them read the same, and whatever is too much or isn't what it says
 * is refused. All are made here, but for the repository's own made-up workbooks. SheetJS is the app's own,
 * run as a browser runs it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import { constants, deflateRawSync, inflateRawSync } from "node:zlib";
import { bytesOf, MOST_PARTS, MOST_UNPACKED } from "../app/page/file-bytes.ts";
import { inflated } from "../app/page/inflate.ts";
import { workbookWith, zipOf, type Part } from "./zips.ts";

const REPO = path.resolve(import.meta.dirname, "../..");
type SheetJs = typeof import("xlsx");
const sheetJs = createRequire(path.join(REPO, "package.json"))(
  "xlsx"
) as SheetJs;
const { utils, write } = sheetJs;
const CFB = sheetJs.CFB as {
  readonly read: (
    bytes: Buffer,
    how: object
  ) => {
    readonly FullPaths: readonly string[];
    readonly FileIndex: readonly { readonly content?: Uint8Array }[];
  };
};
const MB = 1024 * 1024;

/** SheetJS as the page has it: with no zlib of Node's to unpack with. */
const inPage = ((): SheetJs => {
  const page = vm.createContext({ console: { error: () => undefined } });
  vm.runInContext(
    readFileSync(
      path.join(REPO, "force-app/main/default/staticresources/SheetJS.js"),
      "utf8"
    ),
    page
  );
  return (page as { XLSX: SheetJs }).XLSX;
})();
/** Every sheet, as the page's SheetJS reads it. */
const sheetsIn = (bytes: Uint8Array): string => {
  const { SheetNames, Sheets } = inPage.read([...bytes], { type: "array" });
  return JSON.stringify([SheetNames, Sheets]);
};

const book = utils.book_new();
utils.book_append_sheet(book, utils.aoa_to_sheet([["Activity"], ["Chess"]]));
const written = (
  bookType: "xlsx" | "xlsb" | "xlsm" | "biff8" | "ods",
  compression = true
) => write(book, { type: "buffer", bookType, compression }) as Buffer;
/** The parts of a real workbook, to lay out as another writer would. */
const PARTS: readonly Part[] = ((): Part[] => {
  const { FullPaths, FileIndex } = CFB.read(written("xlsx"), {
    type: "buffer"
  });
  return FullPaths.flatMap((name, i) => {
    const holds = Buffer.from(FileIndex[i]?.content ?? []);
    return name.endsWith("/") || name.includes("Sh33tJ5")
      ? []
      : [{ name: name.replace("Root Entry/", ""), holds }];
  });
})();
const everyPart = (more: Partial<Part>): Part[] =>
  PARTS.map((part) => ({ ...part, ...more }));

/** A field of some writer's own, that has in it what a large file's sizes begin with. */
const LOOKS_LARGE = Buffer.from([
  0x99,
  0x99,
  20,
  0,
  1,
  0,
  16,
  0,
  ...Array.from({ length: 16 }, () => 7)
]);

const given = (bytes: Buffer): Promise<Uint8Array> =>
  bytesOf(new Blob([Uint8Array.from(bytes)]));
/** SheetJS reads of what it is given all it would have read of the file. */
const opens = async (bytes: Buffer): Promise<void> => {
  const read = sheetsIn(await given(bytes));
  assert.equal(read, sheetsIn(bytes));
  assert.ok(read.includes('"v":'), "it has cells");
};
const refused = (bytes: Buffer, why: RegExp | object): Promise<void> =>
  assert.rejects(given(bytes), why);
const tooLarge = {
  message:
    "That file is too large to import (over 100 MB once it is opened). Nothing was imported.",
  ownWords: true,
  importRefused: true
};
const SHEET = "xl/worksheets/sheet9.xml";
const part = (more: Partial<Part>): Part => ({
  name: SHEET,
  holds: Buffer.from("<worksheet/>"),
  ...more
});

const notExcel = {
  message: "Shoresh reads Excel files. Save it as Excel (.xlsx) and try again.",
  ownWords: true,
  importRefused: true
};

describe("SheetJS is given a workbook as it would have read it", () => {
  it("an old .xls and text, just as they are", async () => {
    for (const bytes of [
      written("biff8"),
      Buffer.from("Activity,Location\nChess,Barn"),
      Buffer.from("PK is how this text begins"),
      Buffer.from("PK\t\x01 and this"),
      Buffer.alloc(0),
      // Locked with a password, which SheetJS says.
      Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        Buffer.from("EncryptionInfo", "utf16le")
      ])
    ]) {
      assert.deepEqual(await given(bytes), Uint8Array.from(bytes));
    }
  });

  it("the repository's own made-up workbooks", async () => {
    for (const file of [
      "force-app/main/default/staticresources/SampleCamp/sample-camp.xlsx",
      "docs/samples/import/maple-grove-2026-all-camp.xlsx",
      "docs/samples/choices/25-planner-one-camper.xlsx",
      "scripts/import-corpus/fixtures/plant-camp.xlsx"
    ]) {
      await opens(readFileSync(path.join(REPO, file)));
    }
  });

  // Excel leaves room to grow in a part's header; the others write as they go, sizes after each part.
  for (const [writer, bytes] of Object.entries({
    "SheetJS, packed": written("xlsx"),
    "SheetJS, unpacked": written("xlsx", false),
    "SheetJS, as Excel's own binary kind": written("xlsb"),
    "SheetJS, with macros allowed": written("xlsm"),
    Excel: zipOf(
      PARTS.map((one, i) =>
        i === 0
          ? {
              ...one,
              extra: Buffer.concat([
                Buffer.from([0x20, 0xa2, 0x04, 0x02]),
                Buffer.alloc(516)
              ])
            }
          : one
      )
    ),
    "Google Sheets, and Java's": zipOf(everyPart({ follows: "marked" })),
    "one that leaves the marker out": zipOf(everyPart({ follows: "bare" })),
    "one that writes sizes after a part as a large file's": zipOf(
      everyPart({ follows: "large" })
    ),
    "a Mac's own zip, as Numbers": zipOf(
      everyPart({
        follows: "marked",
        extra: Buffer.from([0x55, 0x58, 0x08, 0x00, 1, 2, 3, 4, 5, 6, 7, 8]),
        listedExtra: Buffer.from([0x55, 0x58, 0x04, 0x00, 1, 2, 3, 4])
      })
    ),
    "one that keeps every size as a large file's": zipOf(
      everyPart({
        isLarge: true,
        extra: LOOKS_LARGE,
        listedExtra: LOOKS_LARGE
      }),
      { hasLargeEnd: true }
    ),
    "one that lists the last part first": zipOf(PARTS, {
      isListedBackwards: true
    }),
    "one with a comment": zipOf(PARTS, { comment: "made up" }),
    "one with a comment on each part": zipOf(everyPart({ comment: "mine" })),
    "one that begins each name with a slash": zipOf(
      PARTS.map((one) => ({ ...one, name: `/${one.name}` }))
    ),
    "one with more after its end": Buffer.concat([
      zipOf(PARTS),
      Buffer.from("and more")
    ])
  })) {
    it(`one as laid out by ${writer}`, () => opens(bytes));
  }

  it("one that says only one size in the field for large files", async () => {
    const size = Buffer.alloc(12);
    size.writeUInt16LE(1, 0);
    size.writeUInt16LE(8, 2);
    size.writeUInt32LE(12, 4);
    const listedExtra = Buffer.concat([size, LOOKS_LARGE]);
    await given(workbookWith([part({ listedExtra })]));
  });

  it("one with a comment longer than the end itself, or that says it ends there", async () => {
    await opens(
      zipOf(PARTS, { comment: "made up by no one at all".repeat(9) })
    );
  });

  it("with as many parts as are taken", async () => {
    const parts = Array.from({ length: MOST_PARTS - 1 }, (_, i) =>
      part({ name: `xl/media/${String(i)}.png` })
    );
    await given(workbookWith(parts));
    await refused(workbookWith([...parts, part({})]), {
      message:
        "That file has too many parts (over 5,000) to import safely. Nothing was imported.",
      ownWords: true,
      importRefused: true
    });
  });
});

describe("a workbook is refused", () => {
  const broken = async (bytes: Buffer, what?: string): Promise<void> =>
    assert.rejects(
      given(bytes),
      (error: Error & { ownWords?: true }) =>
        error.ownWords === undefined &&
        error.message.startsWith("Not a whole workbook"),
      what
    );

  it("when it unpacks to too much, packed or not, in one part or all together", async () => {
    const kinds = "<Types>spreadsheetml</Types>".length;
    const most = part({ holds: Buffer.alloc(MOST_UNPACKED - kinds) });
    await given(workbookWith([most]));
    // Said only in the field for large files, over 4 GB.
    const real = Buffer.alloc(10);
    await refused(
      workbookWith([part({ holds: real, isLarge: true, says: 2 ** 33 + 10 })]),
      tooLarge
    );
    await refused(
      workbookWith([part({ holds: Buffer.alloc(MOST_UNPACKED + 1) })]),
      tooLarge
    );
    const half = { holds: Buffer.alloc(MOST_UNPACKED / 2) };
    for (const method of [0, 8]) {
      await refused(
        workbookWith([
          part({ ...half, method }),
          part({ ...half, method, name: "xl/b.xml" })
        ]),
        tooLarge
      );
    }
    // The same part, listed again and again.
    await refused(
      workbookWith([part({ holds: Buffer.alloc(10 * MB), times: 11 })]),
      tooLarge
    );
  });

  it("when it says less than it unpacks to", async () => {
    const packed = deflateRawSync(Buffer.alloc(MOST_UNPACKED + 1));
    assert.ok(packed.length < MB);
    for (const says of [10, 0, 99 * MB]) {
      await broken(workbookWith([part({ packed, says })]));
    }
  });

  it("when it says two numbers of parts, and SheetJS would believe the other", async () => {
    const enormous = part({ holds: Buffer.alloc(200 * MB) });
    await refused(
      workbookWith([enormous], { says: { count: 1, countOnDisk: 2 } }),
      /it says two numbers of parts/
    );
    await refused(
      zipOf(PARTS, { says: { count: 0, countOnDisk: PARTS.length } }),
      /it says two numbers of parts/
    );
  });

  it("when a part doesn't end where it says, or isn't as long as it says", async () => {
    const holds = Buffer.alloc(MB);
    const packed = deflateRawSync(holds);
    for (const more of [
      { saysPacked: 10 },
      { saysPacked: packed.length - 1 },
      { saysPacked: packed.length + 5 },
      { says: MB - 1 },
      { says: MB + 1 },
      { packed: Buffer.concat([packed, Buffer.alloc(1)]) },
      { packed: Buffer.concat([packed, Buffer.alloc(5)]) },
      { packed: packed.subarray(0, -1) },
      { packed: packed.subarray(0, -3) },
      { packed: Buffer.alloc(0) },
      { method: 0, says: 10 },
      { method: 0, says: 9 * MB, saysPacked: 9 * MB },
      { method: 0, saysPacked: 10, says: 11 },
      { method: 12 },
      { flags: 1 },
      { flags: 0x40 }
    ]) {
      await broken(
        workbookWith([part({ holds, ...more })]),
        JSON.stringify(more).slice(0, 80)
      );
    }
  });

  it("when a marker is wrong, though SheetJS would unpack it all the same", async () => {
    for (const [more, why] of [
      [{ marker: 0x05034b50 }, /a part isn't where it is listed/],
      [{ listedMarker: 0x02014b51 }, /its list stops too soon/]
    ] as const) {
      const real = zipOf(everyPart(more));
      assert.equal(sheetsIn(real), sheetsIn(zipOf(PARTS)));
      await refused(real, why);
    }
    await refused(
      zipOf(PARTS, { says: { count: PARTS.length + 1 } }),
      /its list stops too soon/
    );
  });

  it("when it is another kind of file, saying what to do", async () => {
    const inside = written("xlsx");
    for (const name of [
      "Index.zip",
      "a/INDEX.ZIP",
      "Index\0.zip",
      "Index/Document.iwa",
      "META-INF\\manifest.xml",
      "/META-INF/manifest.xml",
      "objectdata.xml"
    ]) {
      await refused(workbookWith([part({ name, holds: inside })]), notExcel);
    }
    for (const bytes of [
      written("ods"),
      zipOf([part({ name: "Index.zip", holds: inside })]),
      zipOf([part({})]),
      zipOf([
        {
          name: "[Content_Types].xml",
          holds: Buffer.from("<Types>wordprocessingml</Types>")
        }
      ]),
      Buffer.from("%PDF-1.7 and so on"),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.from("GIF89a"),
      Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        Buffer.from("WordDocument", "utf16le")
      ])
    ]) {
      await refused(bytes, notExcel);
    }
  });

  it("when it is cut short", async () => {
    const whole = written("xlsx");
    for (const cut of [1, 21, 22, 60, whole.length - 5]) {
      await broken(whole.subarray(0, -cut), String(cut));
    }
  });
});

describe("a packed part", () => {
  /** Made the same way each run: words that come again, and bytes that don't. */
  const made = (length: number, seed: number): Buffer => {
    let state = seed;
    const next = (below: number): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * below);
    };
    const bytes: number[] = [];
    while (bytes.length < length) {
      if (next(3) === 0 && bytes.length > 0) {
        const from = next(bytes.length);
        bytes.push(...bytes.slice(from, from + 3 + next(300)));
      } else {
        bytes.push(next(seed % 2 === 0 ? 256 : 20));
      }
    }
    return Buffer.from(bytes.slice(0, length));
  };

  it("unpacks to what was packed, however it was", () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const holds = made([0, 1, 7, 300, 5000, 70_000][seed % 6] ?? 0, seed);
      for (const how of [
        { level: 0 },
        { level: 1 },
        { level: 9 },
        { strategy: constants.Z_FIXED },
        { strategy: constants.Z_HUFFMAN_ONLY },
        { strategy: constants.Z_RLE },
        { level: 9, memLevel: 1 }
      ]) {
        const packed = deflateRawSync(holds, how);
        assert.ok(
          Buffer.from(inflated(packed, holds.length)).equals(holds),
          `${String(seed)} ${JSON.stringify(how)}`
        );
      }
    }
  });

  it("is refused, and always ends, whatever is changed in it", () => {
    const holds = made(3000, 5);
    const packed = deflateRawSync(holds);
    for (let at = 0; at < packed.length; at += 1) {
      const changed = Buffer.from(packed);
      changed[at] = (changed[at] ?? 0) ^ (1 << (at % 8));
      let theirs: Buffer | null = null;
      try {
        theirs = inflateRawSync(changed);
      } catch {
        // Node refuses it.
      }
      if (theirs?.length !== holds.length) {
        assert.throws(() => inflated(changed, holds.length), /broken/);
      }
      assert.throws(
        () => inflated(packed.subarray(0, at), holds.length),
        /broken/
      );
    }
  });

  it("is refused when it repeats what came before its start", () => {
    const holds = made(3000, 5);
    const packed = deflateRawSync(holds, { dictionary: holds });
    assert.throws(() => inflated(packed, holds.length), /broken/);
  });

  it("is refused when it uses a code or a kind of block there isn't", () => {
    const holds = made(3000, 5);
    const packed = deflateRawSync(holds);
    assert.equal((packed[0] ?? 0) & 7, 5, "one block, with codes of its own");
    packed[0] = (packed[0] ?? 0) | 2;
    assert.throws(() => inflated(packed, holds.length), /broken/);
    // One code for one byte, 256 for the end, and a code between them that means nothing.
    const none = Uint8Array.from([
      0x05, 0xc0, 0x81, 0x08, 0, 0, 0, 0, 0x20, 0xff
    ]);
    assert.throws(() => inflated(none, 4), /broken/);
  });

  it("is refused at once when it would go on for gigabytes", () => {
    const more = deflateRawSync(Buffer.alloc(50 * MB), {
      finishFlush: constants.Z_SYNC_FLUSH
    });
    const packed = Buffer.concat(Array.from({ length: 60 }, () => more));
    const from = performance.now();
    assert.throws(() => inflated(packed, 10), /broken/);
    assert.ok(performance.now() - from < 200);
  });

  it("is refused when a repeat has nothing before it, or a kept block isn't as long as it says", () => {
    for (const bytes of [
      // Fixed codes: a repeat with nothing before it.
      [0x03, 0x02, 0x00],
      // A kept block whose length isn't the same both times.
      [0x01, 0x01, 0x00, 0x00, 0x00, 0x41]
    ]) {
      assert.throws(() => inflated(Uint8Array.from(bytes), 1), /broken/);
    }
  });
});
