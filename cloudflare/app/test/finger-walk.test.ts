/**
 * A touch-screen laptop: a finger on the week at a desk's width, in a real Chrome (page/touch-drag.ts;
 * docs/protocol/lock.md, LOCK-4.14 and 4.15).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { picture, useChrome, type Size } from "./chrome.ts";
import { middle } from "./walk-steps.ts";
import { go, weekOn } from "./week-screens.ts";

/** A desk's width, low enough that the week and its bar scroll in their zone. */
const LAPTOP: Size = { width: 1440, height: 560 };

/** A finger's own events, sent as the browser gets them from the glass, on a screen that says it takes touch. */
async function finger(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 10
  });
  const send = (
    type: "touchStart" | "touchMove" | "touchEnd",
    ...at: { x: number; y: number }[]
  ) => session.send("Input.dispatchTouchEvent", { type, touchPoints: at });
  return {
    down: (at: { x: number; y: number }) => send("touchStart", at),
    move: (at: { x: number; y: number }) => send("touchMove", at),
    up: () => send("touchEnd")
  };
}

describe("a finger on the week, on a touch-screen laptop", () => {
  const chrome = useChrome();

  it("LOCK-4.14, LOCK-4.15: drags a tile onto a cell without the week moving under it, and held and lifted does what a tap does", () =>
    chrome.walked(
      LAPTOP,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await go(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        const week = weekOn(page, "generated-schedule");
        await week.cells.first().waitFor();
        await page.waitForTimeout(1200);
        const touch = await finger(page);
        const zone = week.within.locator(".below");
        await zone.evaluate((it) => {
          it.scrollTop = it.scrollHeight;
        });
        const scrolled = (): Promise<number> =>
          zone.evaluate((it) => it.scrollTop);
        const was = await scrolled();
        assert.ok(was > 20, "nothing to scroll: a jump can't show");
        const tiles = week.within.locator("c-build-palette button.tile");
        const held = (): Promise<number> =>
          week.within.locator("c-build-palette .tile_held").count();

        // Held a while and lifted where it was is a tap: the tile is picked up, and again let go.
        const press = async (of: Locator, ms: number): Promise<void> => {
          await touch.down(await middle(of));
          await page.waitForTimeout(ms);
          await touch.up();
          await page.waitForTimeout(300);
        };
        for (const [ms, holds] of [
          [50, 1],
          [50, 0],
          [600, 1],
          [600, 0]
        ] as const) {
          await press(tiles.nth(1), ms);
          assert.equal(await held(), holds, `after ${String(ms)} ms`);
        }
        assert.equal(await scrolled(), was, "a press moved the week");

        // A cell in view, clear of the names over the week, with something else in it.
        const name = (
          await tiles.nth(1).locator(".tile-name").innerText()
        ).trim();
        const before = await week.all();
        const edges = await zone.boundingBox();
        assert.ok(edges);
        let target = "";
        for (const [key, inIt] of Object.entries(before)) {
          const box = await week.at(key).boundingBox();
          if (
            box !== null &&
            box.y > edges.y + 45 &&
            box.y + box.height < edges.y + edges.height &&
            inIt !== name &&
            !/Lunch|Not at camp|\*/.test(inIt)
          ) {
            target = key;
            break;
          }
        }
        assert.ok(target, "no cell in view to drop on");
        const [from, to] = [
          await middle(tiles.nth(1)),
          await middle(week.at(target))
        ];
        await touch.down(from);
        await page.waitForTimeout(600);
        for (let n = 1; n <= 12; n++) {
          await touch.move({
            x: from.x + ((to.x - from.x) * n) / 12,
            y: from.y + ((to.y - from.y) * n) / 12
          });
          await page.waitForTimeout(25);
        }
        await picture(page, "finger-nearly-there");
        await touch.up();
        await page.waitForTimeout(500);
        await picture(page, "finger-dropped");
        assert.equal((await week.all())[target]?.replace("*", ""), name);
        assert.equal(await scrolled(), was, "the drag moved the week");
        assert.equal(await held(), 0, "nothing is held after a drag");
      },
      { at: "try/small/" }
    ));
});
