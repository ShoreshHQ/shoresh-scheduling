/**
 * The seats screen's bar in a real Chrome, in the medium made-up camp: its menus by key (arrows, Escape, the
 * cursor back on the word), closed by a press elsewhere or by another opening, and that one line it is
 * stays one line, from a computer to a phone, with a menu open.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { focused, picture, useChrome } from "./chrome.ts";

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const id = (name: string): string => `[data-id="${name}"]:visible`;

async function assigned(page: Page): Promise<void> {
  const go = (screen: string): Promise<void> =>
    page.locator(`c-menu [data-screen="${screen}"]`).click();
  await page.locator('c-roots [data-card="weeks"]').waitFor();
  await go("generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  await page.locator('[data-id="publish-menu"]:visible').waitFor();
  await page.waitForTimeout(900);
  await go("electiveSeats");
  await page.locator(id("primary")).click();
  await page
    .locator(id("status"))
    .getByText(/^\d+ of 37 placed\.$/)
    .waitFor();
}
/** The word of a menu on the bar. */
const word = (page: Page, menu: string): Locator =>
  page.locator(`${id(menu)} > [data-id="button"]`);
const isOpen = async (page: Page, menu: string): Promise<boolean> =>
  (await word(page, menu).getAttribute("aria-expanded")) === "true";
/** Whether the cursor is on it. */
const hasCursor = (at: Locator): Promise<boolean> =>
  at.evaluate((element) => {
    const root = element.getRootNode() as Document | ShadowRoot;
    return element === root.activeElement;
  });
/** Whether the bar is one line, whole and inside the window. */
async function oneLine(page: Page, width: number): Promise<void> {
  const { height, past, lines } = await page
    .locator(id("rail"))
    .evaluate((bar) => {
      const box = bar.getBoundingClientRect();
      const tops = new Set(
        [...bar.querySelectorAll(".bar-part, .bar-messages")]
          .filter((part) => part.getClientRects().length > 0)
          .map((part) => Math.round(part.getBoundingClientRect().top))
      );
      const last = bar.lastElementChild?.getBoundingClientRect();
      return {
        height: box.height,
        past: (last?.right ?? 0) - box.right,
        lines: tops.size
      };
    });
  assert.ok(height < 60, `${String(width)}: ${String(height)} tall`);
  assert.ok(past <= 1, `${String(width)}: ${String(past)} past its edge`);
  assert.equal(lines, 1, `${String(width)}: on ${String(lines)} lines`);
}

describe("the seats bar, walked", () => {
  const chrome = useChrome();

  it("ELECT-5.16: by key, Build opens on its first row, the arrows move, and Escape closes it with the cursor back on its word", () =>
    chrome.walked(DESK, async (page) => {
      await assigned(page);
      const build = word(page, "build-menu");
      await build.focus();
      await page.keyboard.press("Enter");
      assert.ok(await isOpen(page, "build-menu"));
      const rows = page.locator(
        `${id("build-menu")} [role="menuitem"]:visible`
      );
      assert.ok((await rows.count()) >= 2);
      assert.equal(
        await rows.first().evaluate((row) => row === document.activeElement),
        true,
        await focused(page)
      );
      await page.keyboard.press("ArrowDown");
      assert.equal(
        await rows.nth(1).evaluate((row) => row === document.activeElement),
        true,
        await focused(page)
      );
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("End");
      assert.equal(
        await rows.last().evaluate((row) => row === document.activeElement),
        true,
        await focused(page)
      );
      await picture(page, "build-open-1440");
      await page.keyboard.press("Escape");
      assert.equal(await isOpen(page, "build-menu"), false);
      assert.ok(await hasCursor(build), await focused(page));
      // Arrow Up on the word opens it on the last row.
      await page.keyboard.press("ArrowUp");
      assert.ok(await isOpen(page, "build-menu"));
      assert.equal(
        await rows.last().evaluate((row) => row === document.activeElement),
        true
      );
      await page.keyboard.press("Tab");
      assert.equal(await isOpen(page, "build-menu"), false);
    }));

  it("a press anywhere else closes a menu, and so does another opening; its rows are the ones it was drawn with", () =>
    chrome.walked(DESK, async (page) => {
      await assigned(page);
      await word(page, "build-menu").click();
      assert.ok(await isOpen(page, "build-menu"));
      await page.locator(id("work")).click({ position: { x: 5, y: 5 } });
      assert.equal(await isOpen(page, "build-menu"), false);
      await word(page, "build-menu").click();
      await word(page, "primary").click();
      assert.equal(await isOpen(page, "build-menu"), false);
      assert.ok(await isOpen(page, "primary"));
      await picture(page, "primary-open-1440");
      // The same menu, opened again, has the same rows: nothing is drawn twice.
      const rows = page.locator(`${id("primary")} [data-value]`);
      const was = await rows.count();
      await page.keyboard.press("Escape");
      await word(page, "primary").click();
      assert.equal(await rows.count(), was);
      assert.equal(await page.locator(id("primary")).count(), 1);
    }));

  it("Versions and Download, rows inside a row of the menu: Right opens one on its first row, Escape closes it back on its row", () =>
    chrome.walked(DESK, async (page) => {
      await assigned(page);
      await page.locator(id("primary")).first().click();
      await page.locator(id("finalize")).click();
      await page
        .locator(id("status"))
        .getByText(/Finalized/)
        .waitFor();
      await word(page, "primary").focus();
      await page.keyboard.press("Enter");
      const sub = page.locator(`${id("versions")} > [data-id="button"]`);
      await sub.focus();
      await page.keyboard.press("ArrowRight");
      assert.equal(await sub.getAttribute("aria-expanded"), "true");
      await picture(page, "versions-open-1440");
      await page.keyboard.press("Escape");
      assert.equal(await sub.getAttribute("aria-expanded"), "false");
      assert.ok(await hasCursor(sub), await focused(page));
      assert.ok(await isOpen(page, "primary"));
      const download = page.locator(`${id("download")} > [data-id="button"]`);
      await download.focus();
      await page.keyboard.press("ArrowRight");
      assert.equal(await page.locator(id("download-rosters")).count(), 1);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      assert.equal(await isOpen(page, "primary"), false);
      assert.ok(await hasCursor(word(page, "primary")), await focused(page));
    }));

  for (const size of [DESK, PHONE]) {
    it(`stays one line at ${String(size.width)}, with Build open and with the main button's menu open`, () =>
      chrome.walked(size, async (page) => {
        await assigned(page);
        await oneLine(page, size.width);
        await word(page, "build-menu").click();
        await oneLine(page, size.width);
        await picture(page, `build-menu-${String(size.width)}`);
        await word(page, "primary").click();
        await oneLine(page, size.width);
        await picture(page, `primary-menu-${String(size.width)}`);
        // By camper: the view buttons are the bar's, and fold to a picker on a phone.
        await page.keyboard.press("Escape");
        await page
          .locator('[data-view="camper"], [data-id="view-picker"]')
          .locator("visible=true")
          .first()
          .click()
          .catch(() => undefined);
        await oneLine(page, size.width);
      }));
  }
});
