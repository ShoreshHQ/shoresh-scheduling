/**
 * Reads one Excel file a person chose, away from the page: a file made to take for ever, or all the
 * memory there is, takes only this worker (read-workbook.ts, which ends it). What is read, and today's
 * limits, are today's own (c/importEngine), but for the file's size: 10 MB is the most a file may be, not
 * what it is once opened, which file-bytes.ts holds to more.
 */
import { refusedFile, workbookFile } from "c/importEngine";
import { bytesOf, refusal } from "./file-bytes.ts";
import { held, type SheetJs } from "./held-sheetjs.ts";
import type { FileRead, FromFileWorker } from "./file-messages.ts";

declare const importScripts: (address: string) => void;

/**
 * All sheets together. Today's most is a million cells in one sheet and 256 sheets, but the page stands
 * still while it takes over what was read, and a text that a million cells share is a million texts then.
 */
const MOST_CELLS = 2_000_000;
const MOST_MERGES = 200_000;
const MOST_LETTERS = 100_000_000;

const say = (message: FromFileWorker): void => {
  self.postMessage(message);
};

const refuseOver = (most: number, count: number, what: string): void => {
  if (count > most) {
    throw refusal(
      `That file has too ${what} (over ${most.toLocaleString("en-US")}) to import safely. Nothing was imported.`
    );
  }
};
const sum = (numbers: readonly number[]): number =>
  numbers.reduce((all, one) => all + one, 0);

function refuseTooMuch({ sheets }: FileRead): void {
  const rows = sheets.flatMap((sheet) => sheet.rows);
  refuseOver(MOST_CELLS, sum(rows.map((row) => row.length)), "many cells");
  refuseOver(
    MOST_MERGES,
    sum(sheets.map(({ merges }) => merges.length)),
    "many merged cells"
  );
  refuseOver(
    MOST_LETTERS,
    sum(rows.map((row) => sum(row.map((cell) => cell.length)))),
    "much text"
  );
}

async function read(file: File): Promise<FileRead> {
  const bytes = await bytesOf(file);
  const { XLSX } = globalThis as unknown as { readonly XLSX: SheetJs };
  const book = workbookFile(held(XLSX, bytes), file.name, bytes);
  refuseTooMuch(book);
  return book;
}

self.addEventListener("message", ({ data }: MessageEvent<File>) => {
  read(data).then(
    (book) => {
      say({ read: book });
    },
    (error: unknown) => {
      say({ refused: refusedFile(error), why: String(error) });
    }
  );
});
importScripts("sheetjs.js");
say({ ready: true });
