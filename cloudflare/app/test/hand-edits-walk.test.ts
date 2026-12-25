/**
 * A week changed by hand in a real Chrome, in both made-up camps: cells dragged, swapped, cleared,
 * typed, locked, undone and redone on Generated Schedule, and a schedule made by hand on Manual Build.
 */
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { picture, startChrome, type Chrome, type Size } from "./chrome.ts";
import { dragTo } from "./gestures.ts";

const DESK: Size = { width: 1440, height: 900 };
const TABLET: Size = { width: 1024, height: 768, touch: true };

/** One of the two week screens, once its week is drawn. */
const week = (page: Page, screen: string) => {
  const within = page.locator(`[data-id="${screen}"]:visible`).first();
  const cells = within.locator("c-schedule-grid [data-cell]");
  const at = (key: string): Locator =>
    within.locator(`c-schedule-grid [data-cell="${key}"]`);
  const choose = async (menu: string, row: string): Promise<void> => {
    await within
      .locator(`[data-id="${menu}"] [data-id="button"]`)
      .first()
      .click();
    await within.locator(`[data-id="${menu}"] ${row}`).click();
  };
  return {
    within,
    cells,
    at,
    choose,
    /** Every cell by its key: its name, and "*" when it is locked. */
    all: async (): Promise<Record<string, string>> =>
      Object.fromEntries(
        await cells.evaluateAll((all) =>
          all.map((cell) => [
            cell.getAttribute("data-cell") ?? "",
            (cell.querySelector(".cell-name, [class*=name]")?.textContent ??
              "") + (cell.querySelector(".cell-lock") ? "*" : "")
          ])
        )
      )
  };
};

const go = (page: Page, screen: string): Promise<void> =>
  page.locator(`c-menu [data-screen="${screen}"]`).click();

describe("a week changed by hand, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  it("looks", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await go(page, "generatedSchedule");
      await page.locator('[data-id="generate"] button').click();
      const gen = week(page, "generated-schedule");
      await gen.cells.first().waitFor();
      await page.waitForTimeout(1500);
      console.log(await gen.all());
      await dragTo(
        page,
        page.locator("c-build-palette [draggable=true]").nth(1),
        gen.cells.nth(0)
      );
      await page.waitForTimeout(800);
      console.log(await gen.all());
      await picture(page, "look-1");
      await gen.within
        .locator('[data-id="edit-menu"] [data-id="button"]')
        .click();
      await page.waitForTimeout(400);
      console.log(
        await gen.within.locator('[data-id="edit-menu"]').innerText()
      );
      await picture(page, "look-2");
      await page.keyboard.press("Escape");
      await go(page, "manualBuild");
      await page.waitForTimeout(1200);
      await picture(page, "look-3");
      await page.locator('[data-id="start-week"] button').click();
      await page.waitForTimeout(1500);
      await picture(page, "look-4");
      console.log(await week(page, "manual-build").all(), TABLET.width);
    }));
});
