/** The bar above a schedule in a real browser: one line, and what never moves (Greg 2026-12-25). */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { type Chrome, startChrome } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

interface Part {
  readonly left: number;
  readonly middle: number;
}
/** Each part of the bar on screen, in order, by its first control's place. */
const parts = (page: Page): Promise<Part[]> =>
  page.locator(".bar:visible > .bar-part:visible").evaluateAll((all) =>
    all.map((part) => {
      const box = part.getBoundingClientRect();
      return {
        left: Math.round(box.left),
        middle: Math.round(box.top + box.height / 2)
      };
    })
  );
const lines = (all: readonly Part[]): number =>
  new Set(all.map(({ middle }) => Math.round(middle / 10))).size;

async function built(page: Page) {
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"] button').click();
  const week = weekOn(page, "generated-schedule");
  await week.cells.first().waitFor();
  await page.waitForTimeout(1200);
  return week;
}

describe("the bar above a schedule, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  it("is one line at 1440, and nothing on it moves with the view", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const week = await built(page);
        const daily = await parts(page);
        assert.equal(lines(daily), 1);
        for (const view of ["group", "activity"]) {
          await week.within.locator(`[data-view="${view}"]`).click();
          await page.waitForTimeout(400);
          const now = await parts(page);
          assert.equal(now.length, daily.length);
          now.forEach(({ left }, n) => {
            assert.ok(Math.abs(left - (daily[n]?.left ?? 0)) <= 1, view);
          });
        }
      },
      { at: "try/medium/" }
    ));

  it("is two lines at most on a phone", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await built(page);
        await page.setViewportSize(PHONE);
        await page.waitForTimeout(500);
        assert.ok(lines(await parts(page)) <= 2);
      },
      { at: "try/medium/" }
    ));
});
