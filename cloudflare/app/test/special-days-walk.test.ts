/** Special days and events in a real Chrome, in both made-up camps, as a person uses them. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";

const DESK = { width: 1440, height: 900 };
const go = (page: Page, screen: string): Promise<void> =>
  page.locator(`c-menu [data-screen="${screen}"]`).click();

/** Adds one in the blank row of its table: `special-days` or `special-events`. */
async function add(page: Page, table: string, name: string): Promise<void> {
  const rows = page.locator(`[data-id="${table}"] tr[data-row]`);
  await rows.last().locator("input").first().fill(name);
  await rows.last().locator("input").first().press("Enter");
  await page
    .getByRole("button", { name: `Delete ${name}` })
    .waitFor({ state: "attached" });
}

describe("special days and events, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  for (const [key, blocks] of [
    ["small", 5],
    ["medium", 6]
  ] as const) {
    it(`are set up in the ${key} camp, and there after a reload`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await go(page, "specialEvents");
          await add(page, "special-days", "Color War");
          await picture(page, `special-1-added-${key}`);
          await add(page, "special-events", "Carnival");
          await page.reload();
          const names = page.locator(
            '[data-screen="specialEvents"] tr[data-row] lightning-input input'
          );
          await names.first().waitFor();
          assert.equal(await names.first().inputValue(), "Color War");
          await page
            .getByRole("button", {
              name: /Color War.*details|Details.*Color War/i
            })
            .first()
            .click();
          const details = page.locator('c-special-details [data-id="details"]');
          await details.waitFor();
          const words = await details.innerText();
          assert.match(words, /Whole camp/);
          assert.match(words, /Lunch/);
          assert.match(words, new RegExp(`Period ${String(blocks)}`));
          await picture(page, `special-2-details-${key}`);
        },
        { at: `try/${key}/` }
      ));
  }
});
