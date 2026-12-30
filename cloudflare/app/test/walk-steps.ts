/** What the walks of the whole app share: its sizes, its menu, and a week built and kept. */
import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";
import { notYet } from "../../test/app-doors.ts";
import type { Size } from "./chrome.ts";
import { keptIn } from "./kept-in-tab.ts";

export const BUILT_CELL = "c-schedule-grid [data-cell]";

/** A narrow page's one row over the app. */
export const row = (page: Page) => page.getByRole("button", { name: /^Menu/ });

export const menu = (page: Page, screen: string) =>
  page.locator(`c-menu [data-screen="${screen}"]`);

/** By finger to a screen, through the closed menu where the page is narrow. */
export async function goByTouch(page: Page, screen: string): Promise<void> {
  if (await row(page).isVisible()) {
    await row(page).tap();
  }
  // A schedule screen's menu is folded to its icons: a screen it has none for is behind its arrow.
  if ((await menu(page, screen).count()) === 0) {
    await page.locator('c-menu [data-id="menu-open"]').tap();
  }
  await menu(page, screen).tap();
}

export const saved = (page: Page) =>
  page.locator('[data-id="saved"]:visible', { hasText: "Saved" }).first();

/** Roots drawn, so the camp is there. */
export const opened = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();

export const cellsOf = async (page: Page): Promise<string[]> =>
  (await page.locator(BUILT_CELL).allInnerTexts()).map((text) => text.trim());

/** This camp's week is built and kept in this tab. */
export async function keptWeek(page: Page, camp: string): Promise<void> {
  for (
    let n = 0;
    ((await keptIn(page, camp)).camp?.schedules.length ?? 0) === 0;
    n++
  ) {
    assert.ok(n < 100, "no week was ever kept");
    await page.waitForTimeout(100);
  }
}

/** Generated, saved in this tab, and settled. */
export async function built(page: Page, camp = "medium"): Promise<string[]> {
  await page.locator(BUILT_CELL).first().waitFor();
  await keptWeek(page, camp);
  await page.waitForTimeout(1200);
  const cells = await cellsOf(page);
  assert.ok(cells.filter((text) => text !== "").length > 10);
  return cells;
}

export const DESK: Size = { width: 1440, height: 900 };
export const TABLET: Size = { width: 1024, height: 768, touch: true };
export const PHONE: Size = { width: 390, height: 844, touch: true };
export const GENERATE = '[data-id="generate"]';

/** What Settings asks that this page can't answer yet. */
export const LEARNED = notYet(
  "LearnedController.getLearned",
  "LearnedController.getLearnedHistory"
);

export const middle = async (
  what: Locator
): Promise<{ x: number; y: number }> => {
  const box = await what.boundingBox();
  assert.ok(box);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
