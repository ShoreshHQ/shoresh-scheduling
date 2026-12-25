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
import { crc32, deflateRawSync } from "node:zlib";
import { bytesOf, MOST_PARTS, MOST_UNPACKED } from "../app/page/file-bytes.ts";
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
const partsIn = (bytes: Buffer): Part[] => {
  const { FullPaths, FileIndex } = CFB.read(bytes, { type: "buffer" });
  return FullPaths.flatMap((name, i) => {
    const holds = Buffer.from(FileIndex[i]?.content ?? []);
    return name.endsWith("/") || name.includes("Sh33tJ5")
      ? []
      : [{ name: name.replace("Root Entry/", ""), holds }];
  });
};
const PARTS = partsIn(written("xlsx"));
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
  it("text, just as it is", async () => {
    for (const bytes of [
      Buffer.from("Activity,Location\nChess,Barn"),
      Buffer.from("PK is how this text begins"),
      Buffer.from("PK\t\x01 and this"),
      Buffer.alloc(0)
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

  it("one with something in it named as another kind of file's own part", async () => {
    const another = utils.book_new();
    utils.book_append_sheet(another, utils.aoa_to_sheet([["Another"]]));
    const holds = write(another, { type: "buffer" }) as Buffer;
    for (const name of [
      "Index.zip",
      "Index/Document.iwa",
      "META-INF\\manifest.xml",
      "/META-INF/manifest.xml",
      "ObjectData.xml",
      "xl/embeddings/objectdata.xml"
    ]) {
      const read = await given(zipOf([...PARTS, { name, holds }]));
      assert.equal(sheetsIn(read), sheetsIn(zipOf(PARTS)), name);
    }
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
    // Names count too.
    const others = `[Content_Types].xml<Types>spreadsheetml</Types>${SHEET}`;
    const most = MOST_UNPACKED - others.length;
    await given(workbookWith([part({ holds: Buffer.alloc(most) })]));
    await refused(
      workbookWith([part({ holds: Buffer.alloc(most + 1) })]),
      tooLarge
    );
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
      { says: MB - 1 },
      { says: MB + 1 },
      { packed: packed.subarray(0, -1) },
      { packed: packed.subarray(0, -3) },
      { packed: Buffer.alloc(0) },
      { method: 0, says: 10 },
      { method: 0, says: 9 * MB, saysPacked: 9 * MB },
      { method: 0, saysPacked: 10, says: 11 },
      { method: 12 },
      { flags: 1 },
      { flags: 0x40 },
      { saysChecksum: 1 },
      {
        says: MB + 1,
        saysChecksum: crc32(Buffer.alloc(MB + 1))
      },
      { method: 0, saysChecksum: 1 }
    ]) {
      await broken(
        workbookWith([part({ holds, ...more })]),
        JSON.stringify(more).slice(0, 80)
      );
    }
  });

  it("or read right, when a part has more after what was packed: a browser may refuse that itself", async () => {
    const holds = Buffer.from("<worksheet/>");
    const packed = Buffer.concat([deflateRawSync(holds), Buffer.alloc(5)]);
    const bytes = workbookWith([part({ holds, packed })]);
    const read = await given(bytes).catch(() => null);
    assert.ok(read === null || Buffer.from(read).includes(holds));
  });

  it("when two parts share their bytes, are listed twice, or have one name", async () => {
    await broken(workbookWith([part({ times: 2 })]));
    // One part inside another, each whole.
    const inner = zipOf([part({ name: "xl/b.xml" })]);
    const outer = workbookWith([
      part({ method: 0, holds: inner }),
      part({ name: "xl/b.xml" })
    ]);
    const list = outer.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    outer.writeUInt32LE(outer.indexOf(inner), list + 42);
    await refused(outer, /two parts share their bytes/);
    // Or in the room another's header leaves.
    const roomy = workbookWith([
      part({ extra: inner }),
      part({ name: "xl/b.xml" })
    ]);
    const its = roomy.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    roomy.writeUInt32LE(roomy.indexOf(inner), its + 42);
    await refused(roomy, /two parts share their bytes/);
    await refused(
      workbookWith([
        part({}),
        part({ name: `/${SHEET.toUpperCase().replaceAll("/", "\\")}` })
      ]),
      /two parts have one name/
    );
  });

  it("when two sheets are one part, which would make a small file enormous", async () => {
    const two = utils.book_new();
    for (const name of ["One", "Two"]) {
      utils.book_append_sheet(two, utils.aoa_to_sheet([[name]]), name);
    }
    const parts = partsIn(write(two, { type: "buffer" }) as Buffer);
    await opens(zipOf(parts));
    const changed = (name: string, from: RegExp, to: string): Buffer =>
      zipOf(
        parts.map((one) => {
          const said = String(one.holds);
          assert.ok(one.name !== name || from.test(said));
          return one.name === name
            ? { ...one, holds: Buffer.from(said.replace(from, to)) }
            : one;
        })
      );
    const links = "xl/_rels/workbook.xml.rels";
    // Two links to one thing that isn't a sheet are as they should be.
    await opens(
      changed(
        links,
        /<\/Relationships>/,
        '<Relationship Id="a" Type="x/theme" Target="t.xml"/><Relationship Id="b" Type="x/theme" Target="t.xml"/></Relationships>'
      )
    );
    for (const bytes of [
      changed("xl/workbook.xml", /rId2"/, 'rId1"'),
      changed(
        "xl/workbook.xml",
        /<sheets>.*<\/sheets>/s,
        `<x:sheets><x:sheet r:id="rId1"/><x:sheet r:id = 'rId1'/></x:sheets>`
      ),
      changed(
        links,
        /Target="worksheets\/sheet2.xml"/,
        "Target = 'worksheets/sheet1.xml'"
      ),
      ...[
        "worksheets/sheet1.xml",
        "/xl/worksheets/Sheet1.xml",
        "./theme/../worksheets/sheet1.xml"
      ].map((to) => changed(links, /worksheets\/sheet2.xml/, to))
    ]) {
      await refused(bytes, /two sheets are one part/);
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

  it("when it has more to make something of than a tab has memory for", async () => {
    const takesTooMuch = {
      message:
        "That file is too big to open. Nothing was imported. Save a copy with only the sheets you need, and try again.",
      ownWords: true,
      importRefused: true
    };
    // What a small workbook has besides is not many.
    const besides = 200;
    for (const name of ["xl/styles9.xml", "xl/styles9.bin"]) {
      const filled = (count: number): Buffer =>
        workbookWith([
          part({
            name,
            holds: name.endsWith(".bin")
              ? Buffer.alloc(count * 10)
              : Buffer.from("<x></x>".repeat(count))
          })
        ]);
      await given(filled(5_000_000 - besides));
      await refused(filled(5_000_001), takesTooMuch);
    }
  });

  it("when the browser has nothing to unpack it with, or nothing for this packing", async () => {
    const { DecompressionStream: unpacker } = globalThis;
    try {
      for (const without of [
        undefined,
        function (): never {
          throw new TypeError("Unsupported compression format: 'deflate-raw'");
        }
      ]) {
        Object.assign(globalThis, { DecompressionStream: without });
        await refused(written("xlsx"), {
          message:
            "This browser is too old to open Excel files. Nothing was imported. Update it, or save the file as .csv, and try again.",
          ownWords: true,
          importRefused: true
        });
      }
    } finally {
      globalThis.DecompressionStream = unpacker;
    }
  });

  it("when it is another kind of file, saying what to do", async () => {
    for (const bytes of [
      written("ods"),
      zipOf([part({ name: "Index.zip", holds: written("xlsx") })]),
      zipOf([
        part({ name: "Index.zip", holds: written("xlsx") }),
        part({ holds: Buffer.from("spreadsheetml") })
      ]),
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
      Buffer.from("GIF89a")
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
