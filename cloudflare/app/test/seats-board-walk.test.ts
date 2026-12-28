/**
 * The seats screen's board in a real Chrome, in the medium made-up camp: where the cursor goes from a cell
 * and a camper's name and back, that a change leaves the rest of the board where it was, and its look.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { focused, picture, useChrome } from "./chrome.ts";

const DESK = { width: 1440, height: 900 };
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
const hasCursor = (at: Locator): Promise<boolean> =>
  at.evaluate((element) => {
    const root = element.getRootNode() as Document | ShadowRoot;
    return element.contains(root.activeElement);
  });
const style = (at: Locator, name: string): Promise<string> =>
  at.evaluate(
    (element, of) => getComputedStyle(element).getPropertyValue(of),
    name
  );

describe("the seats board, walked", () => {
  const chrome = useChrome();

  it("ELECT-6.7: by key, a camper's name opens what they asked for with the cursor in it, and Escape goes back", () =>
    chrome.walked(DESK, async (page) => {
      await assigned(page);
      await page.locator('[data-view="camper"]').click();
      const names = page.locator(`${id("by-camper")} .name-button`);
      const name = names.nth(20);
      await name.focus();
      await page.keyboard.press("Enter");
      const panel = page.locator(`c-asked-for ${id("panel")}`);
      await panel.waitFor();
      assert.equal(await panel.count(), 1);
      assert.equal(await name.getAttribute("aria-expanded"), "true");
      assert.ok(await hasCursor(panel), await focused(page));
      await picture(page, "asked-for");
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "detached" });
      assert.ok(await hasCursor(name), await focused(page));
      assert.equal(await name.getAttribute("aria-expanded"), "false");

      // A press on another name closes the first's and opens its own; a press elsewhere closes it.
      await name.click();
      await panel.waitFor();
      await names.nth(3).click();
      await page.waitForTimeout(100);
      assert.equal(await panel.count(), 1);
      assert.equal(await names.nth(3).getAttribute("aria-expanded"), "true");
      await page.locator(`${id("by-camper")} .camper-head`).click();
      await panel.waitFor({ state: "detached" });
    }));

  it("ELECT-6.8: a cell opens its elective, a lock there leaves the board where it was, and Close goes back to the cell", () =>
    chrome.walked({ width: 1440, height: 420 }, async (page) => {
      await assigned(page);
      const cell = page
        .locator('tr[data-offering="of1"] button[data-cell]')
        .last();
      await cell.evaluate((element) => {
        (element as HTMLElement & { seen?: true }).seen = true;
      });
      const work = page.locator(id("work"));
      await cell.focus();
      const was = await work.evaluate((element) => element.scrollTop);
      await page.keyboard.press("Enter");
      const lock = page
        .locator('[data-group="here"] [data-id="lock"]:visible')
        .first();
      await lock.click();
      await page
        .locator('[data-group="here"] [data-id="lock"][aria-pressed="true"]')
        .waitFor();
      await page.locator(id("close")).click();
      assert.ok(await hasCursor(cell), await focused(page));
      assert.equal(
        await cell.evaluate(
          (element) => (element as HTMLElement & { seen?: true }).seen
        ),
        true
      );
      assert.equal(await work.evaluate((element) => element.scrollTop), was);
      await page.locator('[data-view="camper"]').click();
      const padlock = page.locator(`${id("by-camper")} .cell-lock svg`);
      assert.equal(await padlock.count(), 1);
      await page.setViewportSize(DESK);
      await padlock.scrollIntoViewIfNeeded();
      await picture(page, "board-by-camper");
      await page.setViewportSize({ width: 390, height: 844 });
      // A picture taken at once is part of each size.
      await page.waitForTimeout(300);
      await picture(page, "board-phone-by-camper");
    }));

  it("looks as today's own styles say", () =>
    chrome.walked(DESK, async (page) => {
      await assigned(page);
      const by = page.locator(id("by-offering"));
      const cell = by.locator(".seat-cell").first();
      assert.equal(await style(cell, "display"), "flex");
      assert.equal(await style(by.locator(".dot_on").first(), "width"), "7px");
      assert.equal(await style(by, "table-layout"), "fixed");
      await picture(page, "board-by-offering");
      await page.locator('[data-view="camper"]').click();
      const heads = page.locator(`${id("by-camper")} thead th`);
      assert.equal(await style(heads.first(), "position"), "sticky");
      // The names go by under the times, which stay in sight.
      const work = page.locator(id("work"));
      await work.evaluate((element) => {
        element.scrollTo(0, 400);
      });
      const [head, room] = await Promise.all([
        heads.first().boundingBox(),
        work.boundingBox()
      ]);
      assert.ok(head && room && Math.abs(head.y - room.y) <= 1);
    }));
});
