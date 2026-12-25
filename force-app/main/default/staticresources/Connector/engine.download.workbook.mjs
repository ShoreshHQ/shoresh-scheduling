/**
 * The Excel file's bytes and name, worked out the same way wherever the file is saved: in the
 * browser (download.js) and by the connector on the person's own computer (API-1.86 to
 * API-1.89). XLSX: SheetJS. sheets: [{ name, rows, widths }], rows already guarded against
 * spreadsheet formulas; widths (optional): each column's width in characters, and what is wider
 * wraps onto another line (Excel cuts it short when the next cell holds something).
 */
import { sheetName } from "./engine.lists.lists.mjs";

const PLAIN_CELL = /(<cellXfs count="1"><xf [^>]*?)\/>/;

/**
 * The file with every cell's words wrapping. This SheetJS writes no styles of ours, so the one
 * look all its cells share is changed inside the finished file (a zip).
 */
function wrapping(XLSX, bytes) {
  const file = XLSX.CFB.read(new Uint8Array(bytes), { type: "array" });
  const styles = XLSX.CFB.find(file, "/xl/styles.xml");
  // One character a byte, both ways: what is put in is plain ASCII, the rest is kept as it is.
  const text = Array.from(styles.content, (byte) =>
    String.fromCharCode(byte)
  ).join("");
  const wrapped = text.replace(
    PLAIN_CELL,
    '$1 applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
  );
  styles.content = Uint8Array.from(wrapped, (letter) => letter.charCodeAt(0));
  styles.size = styles.content.length;
  return new Uint8Array(
    XLSX.CFB.write(file, { fileType: "zip", type: "array", compression: true })
  );
}

export function workbookBytes(XLSX, sheets) {
  const workbook = XLSX.utils.book_new();
  sheets.forEach(({ name, rows, widths }) => {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    if (widths) {
      sheet["!cols"] = widths.map((wch) => ({ wch }));
    }
    XLSX.utils.book_append_sheet(workbook, sheet, sheetName(name));
  });
  const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  return sheets.some(({ widths }) => widths) ? wrapping(XLSX, bytes) : bytes;
}

/** A file name from a title: no characters a computer's file names refuse. */
export function fileNameOf(title) {
  const clean = String(title)
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${clean || "Shoresh"}.xlsx`;
}
