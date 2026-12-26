/**
 * A cell joined across the bunks keeps its name in view, in the Medium Camp a visitor opens: on Tuesday at
 * Period 5 every bunk has the elective set at once, one cell across all 22, and its name must be on
 * the screen however far the week is scrolled sideways, from a large window to the smallest.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { BUILT } from "../build.ts";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

/** Wide to narrow: the screen sizes a camp person uses. */
const WIDTHS = [1440, 1024, 390, 320];
const AT = ["left", "middle", "right"] as const;

interface Box {
  readonly left: number;
  readonly right: number;
}

/** Where the week scrolls, and what of its width is in view and not under the times. */
async function inView(
  cell: Locator,
  at: (typeof AT)[number]
): Promise<{ readonly name: Box; readonly view: Box; readonly moved: number }> {
  return cell.evaluate((each, where) => {
    const box = (element: Element): Box => {
      const { left, right } = element.getBoundingClientRect();
      return { left, right };
    };
    const grid = each.closest("[data-id=schedule-grid]");
    // Up through the components' own shadows to what scrolls.
    const up = (element: Element): Element | null => {
      const root = element.getRootNode();
      return (
        element.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
      );
    };
    let scroller: Element | null = up(each);
    while (
      scroller !== null &&
      (scroller.scrollWidth <= scroller.clientWidth ||
        !/auto|scroll/.test(getComputedStyle(scroller).overflowX))
    ) {
      scroller = up(scroller);
    }
    // Nothing scrolls: the whole window is the view.
    const holder = scroller ?? document.documentElement;
    const room = holder.scrollWidth - holder.clientWidth;
    holder.scrollLeft =
      where === "left" ? 0 : where === "right" ? room : room / 2;
    const times = grid?.querySelector(".row-head");
    const frame = box(
      holder === document.documentElement ? document.body : holder
    );
    const left = Math.max(
      frame.left,
      times === null || times === undefined ? 0 : box(times).right
    );
    const right = Math.min(frame.right, window.innerWidth);
    const name = each.querySelector(".cell-name:not(.slds-assistive-text)");
    return {
      name: box(name ?? each),
      view: { left, right },
      moved: holder.scrollLeft
    };
  }, at);
}

describe("a cell across the bunks, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome(BUILT);
  });
  after(() => chrome.stop());

  it("shows its name in the part in view at every size, scrolled to either end and the middle", () =>
    chrome.walked(
      { width: 1440, height: 900 },
      async (page: Page) => {
        await page.getByRole("link", { name: "Medium Camp" }).click();
        await page.waitForURL("**/try/medium/");
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await go(page, "generatedSchedule");
        await page.locator('[data-id="generate"] button').click();
        const week = weekOn(page, "generated-schedule");
        await week.cells.first().waitFor();
        await week.within
          .locator('[data-id="day-pills"] button')
          .nth(1)
          .click();
        await page.waitForTimeout(600);
        const set = week.within
          .locator("c-schedule-grid [data-cell][aria-colspan]")
          .filter({ hasText: "Electives" })
          .first();
        await set.waitFor();
        assert.equal(await set.getAttribute("aria-colspan"), "22");
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(400);
          for (const at of AT) {
            await inView(set, at);
            await page.waitForTimeout(250);
            await picture(page, `wide-name-${String(width)}-${at}`);
            // The name moves with the scroll: read it again once it has settled.
            const after = await inView(set, at);
            assert.ok(
              after.name.right > after.name.left,
              `${String(width)} ${at}: the name has a box`
            );
            assert.ok(
              after.name.left >= after.view.left - 1 &&
                after.name.right <= after.view.right + 1,
              `${String(width)} ${at}: name ${String(after.name.left)}-${String(after.name.right)} outside ${String(after.view.left)}-${String(after.view.right)}`
            );
            // Twenty-two bunks never fit: the week does scroll, or the test proves nothing.
            assert.equal(
              after.moved > 0,
              at !== "left",
              `${String(width)} ${at}: scrolled ${String(after.moved)}`
            );
          }
        }
      },
      { at: "try/" }
    ));
});
