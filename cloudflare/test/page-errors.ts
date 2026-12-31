/** c/errors as the app's page is built (app/build.ts, `saysDone`), for the tests to ask. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { saysDone } from "../app/build.ts";

type Said = (what: unknown, error?: unknown, options?: object) => string;
const source = readFileSync(
  path.resolve(
    import.meta.dirname,
    "../../force-app/main/default/lwc/errors/errors.js"
  ),
  "utf8"
);
const APEX =
  'import keepFromScreen from "@salesforce/apex/ErrorCodes.keepFromScreen";';
assert.ok(source.includes(APEX));
export const errors = (await import(
  `data:text/javascript,${encodeURIComponent(
    saysDone(source).replace(APEX, "const keepFromScreen = async () => true;")
  )}`
)) as Record<string, Said>;
