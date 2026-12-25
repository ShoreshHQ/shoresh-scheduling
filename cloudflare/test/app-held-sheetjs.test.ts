/**
 * SheetJS is held to what a tab has memory for (app/page/held-sheetjs.ts), however the file has it make so
 * much. Most here would be small files. What each limit is measured from is in app/README.md, "Files".
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { bytesOf } from "../app/page/file-bytes.ts";
import { held, type SheetJs } from "../app/page/held-sheetjs.ts";
import { oldFileOf } from "./old-files.ts";
import { inPage } from "./page-sheetjs.ts";
import { zipOf } from "./zips.ts";

const { utils, write } = createRequire(
  path.join(import.meta.dirname, "../../package.json")
)("xlsx") as typeof import("xlsx");

interface Book {
  readonly SheetNames: readonly string[];
  readonly Sheets: Record<string, Record<string, { readonly w?: string }>>;
}
/** The file as the page reads it. */
const opened = async (
  file: Buffer,
  how: object = { cellFormula: false }
): Promise<Book> => {
  const bytes = await bytesOf(new Blob([Uint8Array.from(file)]));
  return held(inPage as unknown as SheetJs, bytes).read(bytes, {
    type: "array",
    ...how
  }) as Book;
};
const tooMuch = {
  message:
    "That file is too big to open. Nothing was imported. Save a copy with only the sheets you need, and try again.",
  ownWords: true,
  importRefused: true
};
const refused = (file: Buffer, why: RegExp | object = tooMuch): Promise<void> =>
  assert.rejects(opened(file), why);

const SHEET = "xl/worksheets/sheet1.xml";
const OFFICE =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const KINDS = [
  ["workbook", "sheet.main"],
  ["styles", "styles"]
]
  .map(
    ([name = "", kind = ""]) =>
      `<Override PartName="/xl/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`
  )
  .join("");
const TYPES = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${KINDS}</Types>`;
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
/** A workbook of these sheets, each the name of its part and what the workbook's links say of it. */
const workbookOf = (
  parts: Record<string, string>,
  links: readonly string[] = ["worksheets/sheet1.xml"]
): Buffer =>
  zipOf(
    Object.entries({
      "[Content_Types].xml": TYPES,
      "xl/workbook.xml": `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${links
        .map((_, i) => `<sheet name="S${String(i)}" r:id="r${String(i)}"/>`)
        .join("")}</sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships>${links
        .map(
          (to, i) =>
            `<Relationship Id="r${String(i)}" Type="${OFFICE}/worksheet" Target="${to}"/>`
        )
        .join("")}</Relationships>`,
      "xl/styles.xml": styles('"0.00"'),
      ...parts
    }).map(([name, holds]) => ({ name, holds: Buffer.from(holds) }))
  );
const sheet = (cells: string, more = ""): string =>
  `<worksheet><sheetData><row r="1">${cells}</row></sheetData>${more}</worksheet>`;
const ONE = '<c r="A1" s="1"><v>12</v></c>';
const styles = (format: string): string =>
  `<styleSheet><numFmts><numFmt numFmtId="200" formatCode=${format}/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="200"/></cellXfs></styleSheet>`;

describe("a workbook is read with what it has", () => {
  it("its values as they show, and every sheet, one that is another's too", async () => {
    const { SheetNames, Sheets } = await opened(
      workbookOf(
        {
          [SHEET]: sheet(ONE),
          "xl/styles.xml": styles('"0.00&quot; h&quot;"')
        },
        ["worksheets/sheet1.xml", "/xl/worksheets/sheet1.xml"]
      )
    );
    assert.deepEqual([...SheetNames], ["S0", "S1"]);
    assert.equal(Sheets["S0"]?.["A1"]?.w, "12.00 h");
    assert.equal(Sheets["S1"]?.["A1"]?.w, "12.00 h");
  });

  it("its sheets' names first, without a look at the sheets", async () => {
    const { SheetNames } = await opened(
      workbookOf({ [SHEET]: "<x></x>".repeat(5_000_001) }),
      { bookSheets: true }
    );
    assert.deepEqual([...SheetNames], ["S0"]);
  });
});

describe("a workbook is refused", () => {
  it("over 5,000,000 tags", async () => {
    // What it has besides is not many.
    const filled = (count: number): Buffer =>
      workbookOf({ [SHEET]: sheet(ONE, "<x></x>".repeat(count)) });
    await opened(filled(4_999_900));
    await refused(filled(5_000_001));
  });

  it("when one part stands for many sheets, however each names it", async () => {
    const part = sheet(ONE, "<x></x>".repeat(1_300_000));
    const names = [
      "worksheets/sheet1.xml",
      "/xl/worksheets/Sheet1.xml",
      "worksheets/sheet&#49;.xml",
      "xl/worksheets/sheet1.xml"
    ];
    await opened(workbookOf({ [SHEET]: part }, names.slice(0, 3)));
    await refused(workbookOf({ [SHEET]: part }, names));
    // Or many sheets' notes.
    const notes = {
      [SHEET]: sheet(ONE),
      "xl/worksheets/sheet2.xml": sheet(ONE),
      "xl/comments1.xml": `<comments><authors/><commentList>${"<x></x>".repeat(3_000_000)}</commentList></comments>`,
      ...Object.fromEntries(
        [1, 2].map((i) => [
          `xl/worksheets/_rels/sheet${String(i)}.xml.rels`,
          `<Relationships><Relationship Id="c" Type="${OFFICE}/comments" Target="../comments1.xml"/></Relationships>`
        ])
      )
    };
    await opened(workbookOf(notes));
    await refused(
      workbookOf(notes, ["worksheets/sheet1.xml", "worksheets/sheet2.xml"])
    );
  });

  it("when a link is on more cells than that: SheetJS makes each", async () => {
    const linked = (...links: string[]): Buffer =>
      workbookOf({ [SHEET]: sheet(ONE, links.join("")) });
    await opened(linked('<hyperlink ref="A1:J20000" location="x:Y99999999"/>'));
    for (const links of [
      ['<hyperlink ref="A1:E1048576"/>'],
      ["<x:hyperlink id='1' x:ref = '$A$1:$XFD$1048576'/>"],
      Array.from({ length: 5 }, () => '<hyperlink ref="B2:B1048576"/>'),
      Array.from({ length: 400 }, () => '<hyperlink ref="A1:XFD1"/>'),
      ['<hyperlink ref="A1" ref="A9:AAA8000"/>']
    ]) {
      await refused(linked(...links));
    }
  });

  it("when a text is far longer than a cell may hold", async () => {
    const written = (length: number): Buffer =>
      workbookOf({
        [SHEET]: sheet(`<c t="str"><v>${"&amp;".repeat(length / 5)}</v></c>`)
      });
    await opened(written(32_767 * 5));
    await refused(written(1_000_005));
  });

  it("when a number format is longer than Excel's longest, or long on very many cells", async () => {
    const long = /a number format is longer than Excel's longest/;
    const formatted = (format: string, cells = 1): Buffer =>
      workbookOf({
        [SHEET]: sheet('<c s="1"><v>1</v></c>'.repeat(cells)),
        "xl/styles.xml": styles(format)
      });
    const letters = (count: number): string =>
      `&quot;${"a".repeat(count)}&quot;`;
    await opened(formatted(`"${letters(253)}"`));
    await opened(formatted(`"&quot;${"&amp;".repeat(253)}&quot;"`));
    await refused(formatted(`"${letters(254)}"`), long);
    await refused(formatted(`'${letters(254)}'`), long);
    await refused(formatted("0".repeat(256)), long);
    await opened(formatted(`"${letters(253)}"`, 40_000));
    await refused(formatted(`"${letters(253)}"`, 200_000));
    // Whole, whatever it says: SheetJS doesn't end a part at every semicolon.
    for (const its of ["_;", "*;", "&#92;;", "a;"]) {
      await refused(formatted(`"${its.repeat(100)}"`, 250_000));
    }
    // Money's four parts, in shekels too, on more cells than any camp's file has.
    const shekels = "_ [$₪-he-IL] * #,##0.00_ ";
    const money = `${shekels};${shekels};_ [$₪-he-IL] * &quot;-&quot;??_ ;_ @_ `;
    await opened(formatted(`"${money}"`, 300_000));
    // A format none has costs nothing, nor does what is no cell.
    await opened(
      workbookOf({
        [SHEET]: sheet(ONE, "<cx></cx>".repeat(250_000)),
        "xl/styles.xml": styles(`"${letters(253)}"`)
      })
    );
    await opened(
      workbookOf({
        [SHEET]: sheet('<c s="1"><v>1</v></c>'.repeat(200_000)),
        "xl/styles.xml": styles(`"${letters(253)}"`).replace(
          '<xf numFmtId="200"/>',
          '<xf numFmtId="14"/>'
        )
      })
    );
    // In 16-bit letters, which SheetJS reads as well.
    const wide = zipOf([
      {
        name: "[Content_Types].xml",
        holds: Buffer.from(TYPES)
      },
      {
        name: "xl/styles.xml",
        holds: Buffer.from(`\ufeff${styles(`"${letters(254)}"`)}`, "utf16le")
      },
      {
        name: "xl/workbook.xml",
        holds: Buffer.from(`<workbook xmlns="${MAIN}"/>`)
      }
    ]);
    await refused(wide, long);
  });

  it("when one of 2003 kept as text has such a format, though a list may say as much", async () => {
    const said = `<?xml version="1.0"?><Workbook><Styles><Style ss:ID="s"><NumberFormat ss:Format="${"0".repeat(256)}"/></Style></Styles></Workbook>`;
    const long = /a number format is longer than Excel's longest/;
    await refused(Buffer.from(said), long);
    await refused(Buffer.from(`\ufeff${said}`, "utf16le"), long);
    await opened(Buffer.from(`Note\nThe format = "${"0".repeat(256)}"`));
    await opened(Buffer.from(`Note\n${"a\n".repeat(600_000)}I <3 camp`));
  });
});

describe("an old .xls is refused", () => {
  const record = (kind: number, holds: Buffer): Buffer => {
    const head = Buffer.alloc(4);
    head.writeUInt16LE(kind, 0);
    head.writeUInt16LE(holds.length, 2);
    return Buffer.concat([head, holds]);
  };
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet([["Activity"], ["Chess"]]));
  /** A real one with these records after its first, which says what it is. */
  const having = (...records: Buffer[]): Buffer => {
    const real = write(book, { type: "buffer", bookType: "biff8" }) as Buffer;
    const { CFB } = inPage as unknown as {
      CFB: {
        read: (b: Buffer, h: object) => object;
        find: (c: object, n: string) => { content: Uint8Array };
      };
    };
    const its = Buffer.from(
      CFB.find(CFB.read(real, { type: "buffer" }), "Workbook").content
    );
    const first = 4 + its.readUInt16LE(2);
    return oldFileOf([
      {
        name: "Workbook",
        holds: Buffer.concat([its.subarray(0, first), ...records])
      }
    ]);
  };
  const format = (letters: number, wide = true): Buffer =>
    record(
      0x041e,
      Buffer.concat([
        Buffer.from([200, 0, letters & 255, letters >> 8, wide ? 1 : 0]),
        Buffer.alloc(letters * (wide ? 2 : 1), wide ? "0\0" : "0")
      ])
    );

  it("when a number format is longer than Excel's longest", async () => {
    const long = /a number format is longer than Excel's longest/;
    await opened(having(format(255)));
    await refused(having(format(256)), long);
    await refused(having(format(255), record(0x003c, Buffer.alloc(2))), long);
  });

  it("or long on very many cells", async () => {
    const thousand = Buffer.alloc(6006);
    thousand.writeUInt16LE(999, 6004);
    const numbers = (cells: number): Buffer =>
      Buffer.concat(
        Array.from({ length: cells / 1000 }, () => record(0x00bd, thousand))
      );
    await opened(having(format(255), numbers(40_000)));
    await refused(having(format(255), format(4), numbers(200_000)));
    // Or as an older .xls says a format.
    const older = record(
      0x001e,
      Buffer.from(`\xff${"0".repeat(255)}`, "latin1")
    );
    await opened(having(older, numbers(40_000)));
    await refused(having(older, numbers(200_000)));
    await refused(
      having(
        format(255),
        Buffer.concat(
          Array.from({ length: 200_000 }, () =>
            record(0x027e, Buffer.alloc(10))
          )
        )
      )
    );
  });
});
