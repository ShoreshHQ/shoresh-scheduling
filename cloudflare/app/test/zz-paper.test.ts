import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Page, Route } from "playwright-core";
import { useChrome } from "./chrome.ts";

const DESK = { width: 1440, height: 900 };
const id = (name: string): string => `[data-id="${name}"]:visible`;
const LONG =
  "Nature Walk Along the Creek and Back Through the Old Orchard Past the Big Red Barn";
const rename = async (route: Route): Promise<void> => {
  const response = await route.fetch();
  await route.fulfill({
    response,
    body: (await response.text())
      .replaceAll("Nature Walk", LONG)
      .replaceAll(
        "Pickle Moonbeam",
        "Pickle Moonbeam-Featherstonehaugh de la Pomeranian-Wigglesworth, Jr."
      )
  });
};
async function choose(page: Page, menu: string, ...rows: string[]) {
  const row = rows.pop() ?? "";
  for (const over of [menu, ...rows]) {
    await page
      .locator(`${id(over)} button`)
      .first()
      .click();
  }
  await page.locator(id(row)).click();
}
describe("paper", () => {
  const chrome = useChrome();
  it("prints", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await page.locator('c-menu [data-screen="generatedSchedule"]').click();
        await page.locator('[data-id="generate"]').click();
        await page.locator('[data-id="publish-menu"]:visible').waitFor();
        await page.waitForTimeout(900);
        await page.locator('c-menu [data-screen="electiveSeats"]').click();
        await page.locator(id("primary")).click();
        await page
          .locator(id("status"))
          .getByText(/^\d+ of 37 placed\.$/)
          .waitFor();
        await choose(page, "primary", "finalize");
        await page
          .locator(id("status"))
          .getByText(/^Finalized: Final/)
          .waitFor();
        await choose(page, "primary", "download", "download-print");
        for (
          let n = 0;
          (await page.evaluate(
            () => (window as unknown as { prints: number }).prints
          )) === 0;
          n++
        ) {
          assert.ok(n < 100);
          await page.waitForTimeout(50);
        }
        await page.emulateMedia({ media: "print" });
        const pdf = await page.pdf({ preferCSSPageSize: true });
        writeFileSync(process.env["PAPER_OUT"] ?? "/dev/null", pdf);
        const text = await page
          .locator('[data-id="roster-print"]')
          .first()
          .innerText();
        writeFileSync((process.env["PAPER_OUT"] ?? "/dev/null") + ".txt", text);
      },
      {
        start: async (page) => {
          await page.route("**/camps/medium.json", rename);
          await page.addInitScript(() => {
            Object.assign(window, { prints: 0 });
            window.print = () => {
              (window as unknown as { prints: number }).prints += 1;
            };
          });
        }
      }
    ));
});
