/**
 * Every stand-in for camp records in these tests gets its answers to a save from the real records
 * code (screens/records/in-browser.ts, `weekRecords`), so none can answer one differently: a stand-in
 * that said "written" where the real code said nothing was written once hid a Redo bug (a2646be5).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const here = new URL(".", import.meta.url);

/** What only the real records code may make: a save's answer, or why it was refused. */
const HAND_MADE =
  /\bnothingWritten\b|\bmarksFound\b|\bchangedSince\(|\blockedAt\(|\bsavedByHand\(|\bstaysIn\(|\bbuiltRows\(/u;

const standIns = readdirSync(here)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name, text: readFileSync(new URL(name, here), "utf8") }))
  .filter(({ text }) => /implements\s+CampRecords\b/u.test(text));

describe("stand-ins for camp records answer a save as the real code does", () => {
  it("finds the stand-ins", () => {
    assert.deepEqual(standIns.map(({ name }) => name).sort(), [
      "by-hand.ts",
      "open-week.test.ts"
    ]);
  });

  for (const { name, text } of standIns) {
    it(`${name} makes no answer of its own`, () => {
      const lines = text
        .split("\n")
        .map((line, at) => ({ line, at: at + 1 }))
        .filter(({ line }) => HAND_MADE.test(line));
      assert.deepEqual(
        lines.map(({ at, line }) => `${name}:${String(at)}: ${line.trim()}`),
        [],
        `${name} makes a save's answer by hand: get it from weekRecords (screens/records/in-browser.ts) instead`
      );
      assert.match(
        text,
        /\bsavedAsReal\(/u,
        `${name} must save through savedAsReal (saved-as-real.ts), which asks weekRecords`
      );
    });
  }
});
