/** An Excel file the page gives out, read as a person would open it. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Page } from "playwright-core";

interface Sheets {
  readonly read: (data: Uint8Array) => {
    readonly SheetNames: string[];
    readonly Sheets: Readonly<Record<string, object>>;
  };
  readonly utils: { readonly sheet_to_csv: (sheet: object) => string };
}
/** The app's own Excel library, here to read what it wrote. */
const XLSX = createRequire(import.meta.url)(
  path.resolve(
    import.meta.dirname,
    "../../../force-app/main/default/staticresources/SheetJS.js"
  )
) as Sheets;

export async function downloaded(page: Page, choose: () => Promise<void>) {
  const coming = page.waitForEvent("download");
  await choose();
  const file = await coming;
  const book = XLSX.read(readFileSync(await file.path()));
  return {
    name: file.suggestedFilename(),
    sheets: book.SheetNames,
    words: Object.values(book.Sheets)
      .map((sheet) => XLSX.utils.sheet_to_csv(sheet))
      .join("\n")
  };
}
