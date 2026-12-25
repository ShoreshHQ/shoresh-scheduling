/** Files a person has, made up for the walks that import them. */
import { createRequire } from "node:module";
import path from "node:path";

const { utils, write } = createRequire(
  path.resolve(import.meta.dirname, "../../../package.json")
)("xlsx") as typeof import("xlsx");

export const XLSX_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export type Cells = readonly (readonly (string | number)[])[];

export const workbook = (sheets: Readonly<Record<string, Cells>>): Buffer => {
  const book = utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    utils.book_append_sheet(
      book,
      utils.aoa_to_sheet(rows.map((row) => [...row])),
      name
    );
  }
  return write(book, {
    type: "buffer",
    bookType: "xlsx",
    compression: true
  }) as Buffer;
};
