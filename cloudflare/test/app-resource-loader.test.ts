/**
 * What the page's stand-in for Salesforce's script loader (app/lwc/salesforce/platformResourceLoader) says when a
 * file of the page's own doesn't come, as the Excel download asks for SheetJS: reloading helps, and it says so.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
const LOADER =
  "../app/lwc/salesforce/platformResourceLoader/platformResourceLoader.js";

class Tag extends EventTarget {
  remove(): void {
    this.dispatchEvent(new Event("removed"));
  }
}

describe("a file of the page's own that doesn't come", () => {
  const { document: was } = globalThis;
  beforeEach(() => {
    mock.method(console, "error", () => undefined);
    Object.assign(globalThis, {
      document: {
        createElement: () => new Tag(),
        head: {
          appendChild: (tag: Tag) => {
            setImmediate(() => tag.dispatchEvent(new Event("error")));
          }
        }
      }
    });
  });
  afterEach(() => {
    mock.restoreAll();
    Object.assign(globalThis, { document: was });
  });

  it("says to reload the page and try again, in the page's own words", async () => {
    const { loadScript } = (await import(LOADER)) as {
      loadScript: (component: unknown, address: string) => Promise<void>;
    };
    await assert.rejects(
      loadScript({}, "../v/gone/sheetjs.js"),
      (error: Error & { ownWords?: boolean }) => {
        assert.equal(error.message, "Reload the page and try again.");
        assert.equal(error.ownWords, true);
        return true;
      }
    );
  });
});
