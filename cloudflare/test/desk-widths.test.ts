/**
 * Shoresh is desktop only: no screen walk opens or resizes a window under 768 wide. The walk itself
 * refuses one (app/test/desk.ts, called by chrome.ts), and every width written in a walk is read
 * here, so a phone size fails before any Chrome starts.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { deskOnly, NARROWEST } from "../app/test/desk.ts";

const WALKS = path.join(import.meta.dirname, "../app/test");

describe("desk widths only", () => {
  it("refuses a narrow window and takes a desk one", () => {
    for (const width of [320, 390, 767, Number.NaN]) {
      assert.throws(() => {
        deskOnly(width);
      }, /desktop only/);
    }
    for (const width of [NARROWEST, 1024, 1440]) {
      deskOnly(width);
    }
  });

  it("chrome.ts asks before every window it opens and every resize", () => {
    const chrome = fs.readFileSync(path.join(WALKS, "chrome.ts"), "utf8");
    assert.match(chrome, /deskOnly\(width\)/);
  });

  it("no walk writes a width under 768 or resizes to one", () => {
    const narrow: string[] = [];
    for (const name of fs.readdirSync(WALKS).filter((n) => n.endsWith(".ts"))) {
      fs.readFileSync(path.join(WALKS, name), "utf8")
        .split("\n")
        .forEach((line, i) => {
          for (const m of line.matchAll(/\bwidth:\s*(\d+)/g)) {
            if (Number(m[1]) < NARROWEST)
              narrow.push(`${name}:${String(i + 1)}: ${line.trim()}`);
          }
          if (/\bPHONE\b/.test(line))
            narrow.push(`${name}:${String(i + 1)}: ${line.trim()}`);
        });
    }
    assert.deepEqual(narrow, []);
  });
});
