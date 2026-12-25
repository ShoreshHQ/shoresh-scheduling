/** The bar above a schedule in a real browser: one line, and what never moves (Greg 2026-12-25). */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { type Chrome, startChrome } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };

interface Part {
  readonly left: number;
  readonly right: number;
  readonly middle: number;
}
/** Each part of the bar on screen, in order. A phone's message is at the window's foot, not on the bar. */
const parts = (page: Page): Promise<Part[]> =>
  page.locator(".bar:visible > *:not([hidden])").evaluateAll((all) =>
    all
      .filter((part) => getComputedStyle(part).position !== "fixed")
      .map((part) => {
        const box = part.getBoundingClientRect();
        return {
          left: Math.round(box.left),
          right: Math.round(box.right),
          middle: Math.round(box.top + box.height / 2)
        };
      })
  );
const lines = (all: readonly Part[]): number =>
  new Set(all.map(({ middle }) => Math.round(middle / 10))).size;

/** A view by its button, or from the drop-down a narrow bar folds them into. */
async function showView(within: Locator, name: string): Promise<void> {
  const views = within.locator(".bar-views");
  const button = views.locator("[data-view]:visible").getByText(name);
  if (await button.isVisible()) {
    await button.click();
    return;
  }
  await views.locator('[data-id="view-picker"] [data-id="button"]').click();
  await views.getByRole("menuitemradio", { name, exact: true }).click();
}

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

  /** The bar as it is, then after a copy has put its message there. */
  async function withAndWithout(page: Page, within: Locator) {
    const before = await parts(page);
    await within.locator("c-schedule-grid [data-cell]").nth(12).focus();
    await page.keyboard.press("ControlOrMeta+c");
    await within
      .getByText(/^Copied /)
      .first()
      .waitFor();
    return { before, after: await parts(page) };
  }

  it("is one line at every width, and a message moves nothing", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { within } = await built(page);
        for (const width of [1920, 1440, 1100, 900, 390, 360]) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(500);
          const { before, after } = await withAndWithout(page, within);
          assert.equal(lines(before), 1, String(width));
          assert.deepEqual(after, before, String(width));
          assert.ok(
            before.every(({ left, right }) => left >= 0 && right <= width),
            `${String(width)}: ${JSON.stringify(before)}`
          );
        }
      },
      { at: "try/medium/" }
    ));

  it("moves nothing with the view", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { within } = await built(page);
        for (const width of [1440, 900, 390]) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(500);
          const daily = await parts(page);
          for (const view of ["Bunk", "Activity"]) {
            await showView(within, view);
            await page.waitForTimeout(400);
            assert.deepEqual(await parts(page), daily, view);
          }
          await showView(within, "Daily");
        }
      },
      { at: "try/medium/" }
    ));
});
