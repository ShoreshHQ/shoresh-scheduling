/**
 * Campers dragged on Elective Seats, in a real Chrome (a week's activities: bar-drag-walk.test.ts). The
 * mouse is `hand` (gestures.ts), which lets go as quickly as a person does (docs/protocol/core.md,
 * CORE-6.41).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { useChrome } from "./chrome.ts";
import { finger, hand, type At } from "./gestures.ts";
import { go } from "./week-screens.ts";

const id = (name: string): string => `[data-id="${name}"]:visible`;

async function point(of: Locator, across = 0.5, down = 0.5): Promise<At> {
  const box = await of.boundingBox();
  assert.ok(box);
  return { x: box.x + box.width * across, y: box.y + box.height * down };
}

/** An elective open over the seats, assigned, with the others along the bottom. */
async function opened(page: Page): Promise<void> {
  await page.locator('c-roots [data-card="weeks"]').waitFor();
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  await page.locator(id("publish-menu")).waitFor();
  await page.waitForTimeout(900);
  await go(page, "electiveSeats");
  await page.locator(id("primary")).click();
  await page
    .locator(id("status"))
    .getByText(/^\d+ of 37 placed\.$/)
    .waitFor();
  await page
    .locator('tr[data-offering="of1"] button[data-cell]')
    .last()
    .click();
  await page.locator(id("tile")).nth(1).waitFor();
  await page.waitForTimeout(400);
}

describe("campers dragged, walked", () => {
  const chrome = useChrome();

  for (const by of ["mouse", "finger"] as const) {
    it(`a camper let go on an elective, on Placed Here or between two is moved, by ${by}`, () =>
      chrome.walked(
        { width: 1024, height: 768, touch: by === "finger" },
        async (page) => {
          await opened(page);
          const mouse = await hand(page);
          const touch = await finger(page);
          const drag = async (from: At, to: At): Promise<void> => {
            if (by === "mouse") {
              await mouse.drag(from, to);
            } else {
              await touch.down(from);
              await page.waitForTimeout(600);
              for (let n = 1; n <= 12; n++) {
                await touch.move({
                  x: from.x + ((to.x - from.x) * n) / 12,
                  y: from.y + ((to.y - from.y) * n) / 12
                });
                await page.waitForTimeout(25);
              }
              await touch.up();
            }
            await page.waitForTimeout(500);
          };
          const here = page.locator('[data-group="here"]:visible');
          const placed = here.locator(".person[draggable=true]").first();
          const seats = async (n: number): Promise<number> =>
            Number(
              /\d+/.exec(
                await page
                  .locator(`${id("tile")} .tile-words`)
                  .nth(n)
                  .innerText()
              )?.[0]
            );
          const tile = page.locator(id("tile")).nth(0);
          // Four campers there may be moved: three let go on it, one beside it.
          for (const [across, down] of [
            [0.03, 0.5],
            [0.2, 0.25],
            [0.9, 0.85]
          ] as const) {
            const was = await seats(0);
            await drag(
              await point(placed, 0.4),
              await point(tile, across, down)
            );
            assert.equal(await seats(0), was + 1, `${String(across)} across`);
          }
          const [was, next] = [await seats(0), await seats(1)];
          const edge = await point(tile, 1);
          await drag(await point(placed, 0.4), { x: edge.x + 1.5, y: edge.y });
          assert.deepEqual(
            [await seats(0), await seats(1)],
            [was + 1, next],
            "between two, the nearer"
          );
          const from = page
            .locator(
              ':is([data-group="none"], [data-group="elsewhere"]) .person[draggable=true]'
            )
            .first();
          const who = (await from.getAttribute("data-camper")) ?? "";
          await drag(await point(from, 0.4), await point(here, 0.02, 0.3));
          assert.equal(
            await here.locator(`.person[data-camper="${who}"]`).count(),
            1,
            "onto Placed Here"
          );
        },
        { at: "try/medium/" }
      ));
  }

  it("let go just under an elective scrolled out of the list, the one that shows takes them", () =>
    chrome.walked(
      { width: 1024, height: 768 },
      async (page) => {
        await opened(page);
        const mouse = await hand(page);
        const list = page.locator(id("tiles"));
        const [hidden, shows] = [
          page.locator(id("tile")).nth(0),
          page.locator(id("tile")).nth(1)
        ];
        // The sample camp has two there: one above the other in a low list, they scroll as many do.
        const tall = (await hidden.boundingBox())?.height ?? 0;
        await list.evaluate((it, high) => {
          it.style.gridTemplateColumns = "1fr";
          it.style.boxSizing = "border-box";
          it.style.maxHeight = `${String(high)}px`;
        }, tall + 8);
        await page.waitForTimeout(200);
        const placed = page
          .locator('[data-group="here"]:visible .person[draggable=true]')
          .first();
        await placed.scrollIntoViewIfNeeded();
        const edge = await point(list, 0.5, 0);
        const foot = await point(hidden, 0.5, 1);
        // Its foot ends a pixel above the list's edge.
        await list.evaluate(
          (it, far) => {
            it.scrollTop += far;
          },
          foot.y - edge.y + 1
        );
        await page.waitForTimeout(200);
        const gone = edge.y - (await point(hidden, 0.5, 1)).y;
        assert.ok(gone >= 0 && gone < 2, `scrolled ${String(gone)} past it`);
        const seats = async (of: Locator): Promise<number> =>
          Number(/\d+/.exec(await of.locator(".tile-words").innerText())?.[0]);
        const was = [await seats(hidden), await seats(shows)];
        await mouse.drag(await point(placed, 0.4), {
          x: foot.x,
          y: edge.y + 1.5
        });
        await page.waitForTimeout(500);
        assert.deepEqual(
          [await seats(hidden), await seats(shows)],
          [was[0], (was[1] ?? 0) + 1]
        );
      },
      { at: "try/medium/" }
    ));
});
