/** CORE-6.25: the change to c/errors (app/build.ts, `saysDone`) is in what the page's own build makes. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { script } from "../app/build.ts";

describe("CORE-6.25: the page's build says a done save as done", () => {
  it("CORE-6.25: c/errors, bundled as the page bundles it, knows the answer", async () => {
    // In the repo: the LWC compiler looks upward from it for its settings.
    const folder = mkdtempSync(path.join(import.meta.dirname, "zz-bundled-"));
    try {
      const entry = path.join(folder, "entry.js");
      writeFileSync(
        entry,
        'import { errorMessage } from "c/errors"; globalThis.said = errorMessage;'
      );
      const { code } = await script(entry);
      assert.match(code, /\.doneUnshown\b/);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
