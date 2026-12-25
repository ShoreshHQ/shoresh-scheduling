/** The two camps a visitor opens, the size of real ones, walked: chosen, built, rained on, published. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BUILT } from "../build.ts";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };

describe("the camps of a real size, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome(BUILT);
  });
  after(() => chrome.stop());

  for (const [key, name, bunks] of [
    ["small", "Small Camp", 11],
    ["medium", "Medium Camp", 22]
  ] as const) {
    it(`the ${name}: chosen, a week built, a rainy day, published, there after a reload`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await page.getByRole("link", { name }).click();
          await page.waitForURL(`**/try/${key}/`);
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          await picture(page, `real-1-${key}-roots`);
          await go(page, "generatedSchedule");
          await page.locator('[data-id="generate"] button').click();
          const week = weekOn(page, "generated-schedule");
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          await picture(page, `real-2-${key}-week`);
          const built = await week.all();
          const heads = new Set(
            Object.keys(built).map((at) => at.split("-")[0])
          );
          assert.equal(heads.size, bunks);
          const open = Object.values(built).filter((one) => one === "Open");
          assert.ok(open.length <= 3, `${String(open.length)} open`);

          await week.choose("build-menu", '[data-id="rainy-day"]');
          await week.within
            .locator('[data-id="build-menu"] [data-id^="rainy-day-"]')
            .first()
            .click();
          // Room indoors for all of it: none is said to be full.
          await week.within
            .locator('[data-id="tool-notice"]', {
              hasText: /^Rainy Monday: \d+ switched to rain plans\W*Undo$/
            })
            .waitFor();
          await page.waitForTimeout(800);
          const wet = await week.all();
          assert.notDeepEqual(wet, built);
          await picture(page, `real-3-${key}-rainy-day`);

          const publish = week.within.locator('[data-id="publish"]');
          const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
          const published = week.within.locator(
            '[data-id="published-menu"] [data-id="button"]'
          );
          await publish.click();
          await ask.or(published).first().waitFor();
          if (await ask.isVisible()) {
            await ask.locator('[data-id="yes"]').click();
          }
          await published.waitFor();
          await page.reload();
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          assert.deepEqual(await week.all(), wet);
          await published.waitFor();
        },
        { at: "try/" }
      ));
  }
});
