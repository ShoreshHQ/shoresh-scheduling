/**
 * A file given to an import screen is measured before SheetJS unpacks it (app/page/file-bytes.ts): files
 * as each kind of writer makes them are let through, and whatever can't be accounted for to the last byte
 * isn't. All are made here, but for the repository's own made-up workbooks. The app's own SheetJS, run as
 * a browser runs it, says what it would have opened.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import { deflateRawSync } from "node:zlib";
import { bytesOf, MOST_PARTS, MOST_UNPACKED } from "../app/page/file-bytes.ts";
import { KINDS_PART, workbookWith, zipOf, type Part } from "./zips.ts";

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
const cellOf = (bytes: Uint8Array): unknown => {
  const book = inPage.read([...bytes], {
    type: "array"
  });
  const cell: unknown = Object.values(book.Sheets)[0]?.["A2"];
  return (cell as { v?: unknown } | undefined)?.v;
};

const book = utils.book_new();
utils.book_append_sheet(book, utils.aoa_to_sheet([["Activity"], ["Chess"]]));
const written = (bookType: "xlsx" | "biff8" | "ods", compression = true) =>
  write(book, { type: "buffer", bookType, compression }) as Buffer;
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

const opens = async (bytes: Buffer): Promise<void> => {
  const given = Uint8Array.from(bytes);
  assert.deepEqual(await bytesOf(new Blob([given])), given);
};
const refused = (bytes: Buffer, why: RegExp | object): Promise<void> =>
  assert.rejects(bytesOf(new Blob([Uint8Array.from(bytes)])), why);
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

describe("a workbook's bytes are given as they are", () => {
  it("for an old .xls, and what is neither", async () => {
    for (const bytes of [
      written("biff8"),
      Buffer.from("not a workbook at all, only words"),
      Buffer.from("PK is how this text begins"),
      Buffer.from("PK\t\x01 and this"),
      Buffer.alloc(0)
    ]) {
      await opens(bytes);
    }
  });

  it("for the repository's own made-up workbooks", async () => {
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
    "one with a comment": zipOf(PARTS, { comment: "made up" })
  })) {
    it(`for a workbook as laid out by ${writer}`, async () => {
      assert.equal(cellOf(bytes), "Chess");
      await opens(bytes);
    });
  }

  it("with as many parts as are taken", async () => {
    const parts = Array.from({ length: MOST_PARTS - 1 }, (_, i) =>
      part({ name: `xl/media/${String(i)}.png` })
    );
    await opens(workbookWith(parts));
    await refused(workbookWith([...parts, part({})]), {
      message:
        "That file has too many parts (over 5,000) to import safely. Nothing was imported.",
      ownWords: true,
      importRefused: true
    });
  });
});

describe("a workbook is refused", () => {
  it("when it unpacks to too much, whatever it says of itself", async () => {
    const packed = deflateRawSync(Buffer.alloc(MOST_UNPACKED + 1));
    assert.ok(packed.length < MB);
    for (const says of [MOST_UNPACKED + 1, 10, 0]) {
      await refused(workbookWith([part({ packed, says })]), tooLarge);
    }
    const half = { holds: Buffer.alloc(MOST_UNPACKED / 2) };
    await opens(workbookWith([part({ holds: Buffer.alloc(99 * MB) })]));
    await refused(
      workbookWith([part(half), part({ ...half, name: "xl/b.xml" })]),
      tooLarge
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
      { says: 0xfffffff0 },
      // More after its end is the browser's to refuse, which not every Node does (app/test/imports.test.ts).
      { packed: packed.subarray(0, -3), says: MB },
      { method: 0, says: 10 },
      { method: 0, saysPacked: 10, says: 10 },
      { method: 12 }
    ]) {
      await assert.rejects(
        bytesOf(
          new Blob([Uint8Array.from(workbookWith([part({ holds, ...more })]))])
        ),
        (error: Error & { ownWords?: true }) => error.ownWords === undefined,
        JSON.stringify(Object.keys(more))
      );
    }
  });

  it("when a marker is wrong, though SheetJS would unpack it all the same", async () => {
    const enormous = { holds: Buffer.alloc(MOST_UNPACKED + MB) };
    for (const [more, why] of [
      [{ marker: 0x05034b50 }, /a part isn't where it is listed/],
      [{ listedMarker: 0x02014b51 }, /its list stops too soon/]
    ] as const) {
      const real = zipOf(everyPart(more));
      assert.equal(cellOf(real), "Chess");
      await refused(real, why);
      await refused(workbookWith([part({ ...enormous, ...more })]), why);
    }
  });

  it("when it is another kind of file, or has one in it", async () => {
    const inside = written("xlsx");
    const other = /it is another kind of file/;
    for (const name of [
      "Index.zip",
      "a/INDEX.ZIP",
      "Index\0.zip",
      "Index/Document.iwa",
      "META-INF\\manifest.xml",
      "objectdata.xml"
    ]) {
      await refused(workbookWith([part({ name, holds: inside })]), other);
    }
    await refused(written("ods"), other);
    const nested = zipOf([part({ name: "Index.zip", holds: inside })]);
    assert.equal(cellOf(nested), "Chess");
    await refused(nested, other);
    await refused(zipOf([part({})]), /it is no workbook/);
  });

  it("when its parts aren't all of it, one after another", async () => {
    const gap = Buffer.alloc(3);
    const order = /its parts aren't one after another/;
    await refused(workbookWith([part({ times: 2 })]), order);
    await refused(workbookWith([part({ before: gap })]), order);
    await refused(
      workbookWith([part({ follows: "marked", saysPacked: 9 })]),
      order
    );
    const [first, ...rest] = PARTS;
    assert.ok(first);
    // SheetJS wouldn't take it for a zip but for its first bytes.
    await refused(
      zipOf([{ ...first, before: Buffer.from("PK\x03\x04") }, ...rest]),
      /its first part isn't first/
    );
    await refused(
      zipOf(PARTS, { says: { beforeEnd: gap } }),
      /its list goes on|ends too soon/
    );
    await refused(
      zipOf([...PARTS].reverse(), { says: { count: PARTS.length - 1 } }),
      /its list goes on/
    );
    await refused(
      zipOf(PARTS, { says: { count: PARTS.length + 1 } }),
      /its list stops too soon/
    );
  });

  it("when a header says one thing and the list another", async () => {
    const whole = workbookWith([part({})]);
    const at = whole.indexOf(SHEET);
    for (const [byte, why] of [
      [at, /isn't what it is listed as/],
      [at - 22, /isn't what it is listed as/],
      [at - 4, /isn't what it is listed as/],
      [at - 12, /isn't as long as it is listed/],
      [at - 8, /isn't as long as it is listed/]
    ] as const) {
      const changed = Buffer.from(whole);
      changed[byte] = (changed[byte] ?? 0) + 1;
      await refused(changed, why);
    }
    const shorter = Buffer.from(whole);
    shorter.writeUInt16LE(SHEET.length - 1, at - 4);
    await refused(shorter, /isn't what it is listed as/);
    // Sizes left out of its header, though it doesn't say they follow it.
    for (const size of [at - 12, at - 8]) {
      const unsaid = Buffer.from(whole);
      unsaid.writeUInt32LE(0, size);
      await refused(unsaid, /isn't as long as it is listed/);
    }
    await refused(
      workbookWith([part({ isLarge: "only in the list" })]),
      /isn't as long as it is listed/
    );
  });

  it("when the larger form of its end isn't one, or isn't all there is before the end", async () => {
    const large = { hasLargeEnd: true };
    const whole = zipOf(PARTS, large);
    const changed = Buffer.from(whole);
    changed[whole.length - 22 - 20] = 0x51;
    for (const bytes of [
      changed,
      zipOf(PARTS, { ...large, says: { beforeEnd: Buffer.alloc(3) } })
    ]) {
      await refused(bytes, /its list goes on/);
    }
  });

  it("when it is cut short, or has more after its end", async () => {
    const whole = written("xlsx");
    for (const cut of [1, 21, 22, 60, whole.length - 5]) {
      await refused(whole.subarray(0, -cut), /Not a whole workbook/);
    }
    await refused(Buffer.concat([whole, Buffer.from("more")]), /it has no end/);
    assert.ok(whole.includes(KINDS_PART));
  });
});
