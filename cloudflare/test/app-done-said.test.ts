/**
 * CORE-6.25 on every screen of the app's page: c/errors, as the page is built (app/build.ts, `saysDone`),
 * says a save the door kept and couldn't read back was done.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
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
const errors = (await import(
  `data:text/javascript,${encodeURIComponent(
    saysDone(source).replace(APEX, "const keepFromScreen = async () => true;")
  )}`
)) as Record<string, Said>;

const DONE = "Done, but the screen couldn't show it yet. Reload the page.";
const unshown = { doneUnshown: true, cause: new Error("The read failed.") };

describe("CORE-6.25: a save kept and not read back is said as done", () => {
  for (const [name, said] of Object.entries({
    saveFailed: () => errors["saveFailed"]?.("Nothing was saved.", unshown),
    "saveFailed, followed in the background": () =>
      errors["saveFailed"]?.("Nothing was saved.", unshown, { accepted: true }),
    saveRefusedBecause: () => errors["saveRefusedBecause"]?.("Bunks", unshown),
    failed: () => errors["failed"]?.("Bunks not saved.", unshown),
    errorMessage: () => errors["errorMessage"]?.(unshown),
    reasonOf: () => errors["reasonOf"]?.(unshown),
    doneButUnshown: () => errors["doneButUnshown"]?.(unshown)
  })) {
    it(`CORE-6.25: ${name}`, () => {
      assert.equal(said(), DONE);
    });
  }
  it("CORE-6.25: it is no known outcome, so nothing that asks offers it again", () => {
    assert.equal(errors["outcomeKnown"]?.(unshown), false);
  });
});
