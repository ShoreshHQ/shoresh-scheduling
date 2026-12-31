/**
 * CORE-6.25 on every screen of the app's page: c/errors, as the page is built (app/build.ts, `saysDone`),
 * says a save the door kept and couldn't read back was done.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { errors } from "./page-errors.ts";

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
  it("CORE-6.25: the sender of saves hears it as done (CORE-6.44)", () => {
    assert.equal(errors["isDoneUnshown"]?.(unshown), true);
  });
  it("CORE-6.25: it is no known outcome, so nothing that asks offers it again", () => {
    assert.equal(errors["outcomeKnown"]?.(unshown), false);
  });
});
