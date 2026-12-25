/** The app's own SheetJS, run as the page has it: with no zlib of Node's to unpack with. */
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

const page = vm.createContext({ console: { error: () => undefined } });
vm.runInContext(
  readFileSync(
    path.resolve(
      import.meta.dirname,
      "../../force-app/main/default/staticresources/SheetJS.js"
    ),
    "utf8"
  ),
  page
);
export const inPage = (page as { XLSX: typeof import("xlsx") }).XLSX;
