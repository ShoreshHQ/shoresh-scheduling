/**
 * SheetJS, held to what a tab has memory for: a tab whose worker runs out of memory is gone. A small file
 * can have SheetJS make a great deal, by naming one sheet 256 times, laying one link over a million cells
 * or giving each cell a long number format. So the limit isn't on the file but on what SheetJS makes: of a
 * workbook's parts it gets each as it asks for it, and what comes of that is counted every time.
 */
import { isZip, takesTooMuch } from "./file-bytes.ts";
import { isOldWorkbook } from "./old-excel.ts";
import { broken, FileNumbers, type Bytes } from "./file-numbers.ts";

/** What of SheetJS c/importEngine reads a workbook with, and what that is itself made of. */
export interface SheetJs {
  readonly read: (bytes: Bytes, how: object) => object;
  readonly parse_zip: (zip: Zip, how: object) => object;
  readonly CFB: {
    readonly read: (bytes: Bytes, how: { readonly type: "array" }) => Zip;
  };
}
interface Zip {
  readonly FileIndex: { type: number; readonly content?: Bytes }[];
}

/**
 * SheetJS makes something of every tag. This many of the costliest take 1.7 GB; the largest honest file, a
 * million cells, has 2,100,000.
 */
const MOST_TAGS = 5_000_000;
/** As much memory as a tag's goes to about this many letters of a number format, on a cell. */
const LETTERS_A_TAG = 10;
/** Excel's own most for a number format; a cell's text it holds to 32,767, a sixth of this or more. */
const LONGEST_FORMAT = 255;
const LONGEST_TEXT = 1_000_000;

const TAG = "<".charCodeAt(0);
const ENDING = "/".charCodeAt(0);

/** A part in 16-bit letters, which SheetJS reads too, is here as any other. */
const text = (bytes: Bytes): string =>
  new TextDecoder("latin1").decode(bytes).replaceAll("\0", "");

/** The tags that begin something. */
function tagsIn(xml: Bytes): number {
  let tags = 0;
  let last = 0;
  for (let at = xml.indexOf(TAG); at >= 0; at = xml.indexOf(TAG, at + 1)) {
    if (at - last > LONGEST_TEXT) {
      return Infinity;
    }
    tags += xml[at + 1] === ENDING ? 0 : 1;
    last = at;
  }
  return tags;
}

/** How many cells a range as "A1:C9" has, or a few more than SheetJS reads in an odd one. */
function cellsIn(range: string): number {
  const [from = "", to = from] = range.split(":");
  const row = (cell: string): number => Number(cell.replace(/\D/g, ""));
  const column = (cell: string): number =>
    (cell.match(/[A-Z]/g) ?? []).reduce(
      (sum, letter) => sum * 26 + letter.charCodeAt(0) - 64,
      0
    );
  return (
    Math.max(0, row(to) - row(from) + 1) *
    Math.max(0, column(to) - column(from) + 1)
  );
}
/** The letters of a number format a cell may be shown with: it shows one of the parts between semicolons. */
const shownOf = (format: string): number =>
  format.length > LONGEST_FORMAT
    ? Infinity
    : Math.max(
        0,
        ...(format.match(/(?:"[^"]*"|\\.|[^;"\\])+/g) ?? [format]).map(
          (shown) => shown.length
        )
      );
/** What a tag says of itself, by name; said twice, both. Any mark written as a code, but a quote, is an x. */
const saidIn = (tag: string, name: string): string[] =>
  [
    ...tag.matchAll(
      new RegExp(`[\\s:]${name}\\s*=\\s*("[^"]*"|'[^']*'|[^'">\\s]+)`, "gi")
    )
  ].map(([, said = ""]) =>
    said
      .replace(/^["']|["']$/g, "")
      .replace(/&(quot|#0*34|#x0*22);/gi, '"')
      .replace(/&[^&;]*;/g, "x")
  );
const tagsNamed = (xml: string, name: string): string[] =>
  xml.match(
    new RegExp(`<(?:\\w+:)?${name}(?:[^<>"']|"[^"]*"|'[^']*')*`, "g")
  ) ?? [];
/** SheetJS makes a cell of each that a link is on. */
const linkedIn = (xml: string): number =>
  tagsNamed(xml, "hyperlink")
    .flatMap((tag) => saidIn(tag, "ref"))
    .reduce((sum, range) => sum + cellsIn(range), 0);
/** The longest number format used, in an .xlsx's styles or in a workbook of 2003 kept as text. */
function longestFormat(xml: string): number {
  const used = new Set(
    tagsNamed(xml, "xf")
      .flatMap((tag) => saidIn(tag, "numFmtId"))
      .map((id) => parseInt(id))
  );
  return [
    ...tagsNamed(xml, "NumberFormat").flatMap((tag) => saidIn(tag, "format")),
    ...tagsNamed(xml, "numFmt")
      .filter((tag) =>
        saidIn(tag, "numFmtId").some((id) => used.has(parseInt(id)))
      )
      .flatMap((tag) => saidIn(tag, "formatCode"))
  ].reduce((most, format) => Math.max(most, shownOf(format)), 0);
}

/** What a part, or a whole old workbook, has SheetJS make. */
interface Makes {
  readonly tags: number;
  readonly cells: number;
  /** The letters of its longest number format, or Infinity when Excel has none so long. */
  readonly format: number;
}
function xmlMakes(holds: Bytes): Makes {
  const xml = text(holds);
  return {
    tags: tagsIn(holds) + linkedIn(xml),
    cells: xml.match(/<(?:\w+:)?(?:c|Data)[\s>]/g)?.length ?? 0,
    format: longestFormat(xml)
  };
}

const FORMAT = 0x041e;
const MORE = 0x003c;
const NUMBERS = 0x00bd;
/**
 * An old .xls is one record after another, a cell's its own but for numbers side by side, six bytes each.
 * A format's letters come after five bytes of its record, which none that is Excel's goes on after.
 */
function oldMakes(bytes: Bytes): Makes {
  const numbers = new FileNumbers(bytes);
  let cells = 0;
  let format = 0;
  let last = 0;
  for (let at = 0; at + 4 <= bytes.length;) {
    const kind = numbers.short(at);
    const length = numbers.short(at + 2);
    if (kind === FORMAT) {
      const its = text(bytes.subarray(at + 9, at + 4 + length));
      format = Math.max(format, shownOf(its));
    } else if (kind === MORE && last === FORMAT) {
      format = Infinity;
    }
    cells += kind === NUMBERS ? length / 6 : 1;
    last = kind;
    at += 4 + length;
  }
  return { tags: 0, cells, format };
}

/** A file that is no workbook is held to 10 MB, tags and all. */
const textMakes = (bytes: Bytes): Makes => ({ ...xmlMakes(bytes), tags: 0 });

/** What SheetJS has been given of one file. */
class Count {
  #tags = 0;
  #format = 0;
  #refused: Error | undefined;

  /** SheetJS passes over a sheet that fails: what it made of the rest isn't the file. */
  check(): void {
    if (this.#refused) {
      throw this.#refused;
    }
  }
  add(makes: () => Makes): void {
    this.check();
    const { tags, cells, format } = makes();
    this.#format = Math.max(this.#format, format);
    this.#tags += tags + (cells * this.#format) / LETTERS_A_TAG;
    if (this.#format === Infinity) {
      this.#refused = broken("a number format is longer than Excel's longest");
    } else if (this.#tags > MOST_TAGS) {
      this.#refused = takesTooMuch();
    }
    this.check();
  }
}

/** Its parts, each counted whenever SheetJS takes it: it asks a part's `type` once each time. */
function counted(zip: Zip, count: Count): Zip {
  for (const part of zip.FileIndex) {
    const { type, content } = part;
    if (content) {
      let makes: Makes | undefined;
      Object.defineProperty(part, "type", {
        get: () => {
          count.add(() => (makes ??= xmlMakes(content)));
          return type;
        }
      });
    }
  }
  return zip;
}

/** SheetJS to read one file with, as `bytesOf` made it. */
export const held = <Given extends SheetJs>(
  sheetJs: Given,
  bytes: Bytes
): Given => ({
  ...sheetJs,
  read: (_: Bytes, how: object): object => {
    const count = new Count();
    if (!isZip(bytes)) {
      count.add(() => (isOldWorkbook(bytes) ? oldMakes : textMakes)(bytes));
      return sheetJs.read(bytes, how);
    }
    const zip = counted(sheetJs.CFB.read(bytes, { type: "array" }), count);
    try {
      return sheetJs.parse_zip(zip, how);
    } finally {
      count.check();
    }
  }
});
