/** The drawer's Filter in a real browser: "Short of Goal", chosen inside the box (Greg 2026-12-25). */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Locator } from "playwright-core";
import { type Chrome, picture, startChrome } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

/** Whether all of it shows: inside the window, with nothing over any corner. */
const inFull = (list: Locator): Promise<boolean> =>
  list.evaluate((each) => {
    const { left, right, top, bottom } = each.getBoundingClientRect();
    const root = each.getRootNode() as ShadowRoot;
    const corners = [
      [left + 6, top + 6],
      [right - 6, top + 6],
      [left + 6, bottom - 6],
      [right - 6, bottom - 6]
    ] as const;
    return corners.every(([x, y]) => {
      const over = root.elementFromPoint(x, y);
      return over !== null && each.contains(over);
    });
  });

describe("the drawer's Filter, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  for (const width of [1440, 390, 320]) {
    it(`shows only what is short of its goal, at ${String(width)}`, () =>
      chrome.walked(
        { width: 1440, height: 900 },
        async (page) => {
          await go(page, "generatedSchedule");
          await page.locator('[data-id="generate"] button').click();
          const { within, cells } = weekOn(page, "generated-schedule");
          await cells.first().waitFor();
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(500);
          const drawer = within.locator("c-build-palette");
          const box = drawer.locator('[data-id="palette-filter"]');
          const list = drawer.locator('[data-id="filter-list"]');
          const names = drawer.locator(".tile .tile-name");
          const numbers = drawer.locator('.tile [data-id="tile-words"]');
          const all = await names.allTextContents();
          const at = String(width);
          await box.scrollIntoViewIfNeeded();
          await picture(page, `filter-rest-${at}`);
          const places = async () => ({
            box: await drawer.locator('[data-id="filter-box"]').boundingBox(),
            tile: await drawer.locator(".tile").first().boundingBox()
          });
          const rest = await places();
          const tray = () =>
            drawer.evaluate((each) => {
              const heights: number[] = [];
              for (let on = each.parentElement; on; on = on.parentElement) {
                heights.push(on.scrollHeight);
              }
              return heights.join();
            });
          const wasTray = await tray();

          await box.click();
          await list.waitFor();
          await page.waitForTimeout(200);
          await picture(page, `filter-open-${at}`);
          assert.ok(await inFull(list), "all of the list shows");
          const open = await places();
          assert.deepEqual(open.tile, rest.tile, "open, no tile moved");
          const [was, is] = [rest.box, open.box];
          assert.ok(was && is && rest.tile);
          assert.deepEqual([is.x, is.y, is.width], [was.x, was.y, was.width]);
          assert.ok(is.height > was.height && is.height <= rest.tile.height);
          const row = await list.boundingBox();
          assert.ok(row && row.y + row.height <= is.y + is.height + 0.5);
          assert.equal(await tray(), wasTray, "nothing to scroll came with it");
          const reach = await list
            .locator('[data-id="short-only"]')
            .evaluate((each) => {
              const { left, top, height } = each.getBoundingClientRect();
              const root = each.getRootNode() as ShadowRoot;
              return [-11.5, 11.5].every((by) => {
                const y = top + height / 2 + by;
                const at = root.elementFromPoint(left + 20, y);
                return at !== null && each.contains(at);
              });
            });
          assert.ok(reach, "a finger has 24 px for the row");
          const said = await list.innerText();
          assert.match(said, /^Short\s+\d+$/);
          const count = Number(/\d+/.exec(said)?.[0]);

          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("Enter");
          const off = drawer.locator('[data-id="short-off"]');
          await off.waitFor();
          await page.waitForTimeout(200);
          await picture(page, `filter-on-${at}`);
          assert.equal(await names.count(), count);
          assert.equal(await numbers.count(), count, "each says how far");
          for (const words of await numbers.allTextContents()) {
            const [placed, goal] = words.split(" of ").map(Number);
            assert.ok((placed ?? 0) < (goal ?? 0), words);
          }
          assert.equal(await box.getAttribute("placeholder"), "Short");
          assert.deepEqual(await places(), rest, "chosen, nothing moved");

          await page.keyboard.type("arch");
          await off.waitFor({ state: "detached" });
          assert.deepEqual(await names.allTextContents(), ["Archery"]);
          await box.fill("");
          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("Enter");
          await off.click();
          await off.waitFor({ state: "detached" });
          assert.deepEqual(await names.allTextContents(), all);
        },
        { at: "try/medium/" }
      ));
  }
});
