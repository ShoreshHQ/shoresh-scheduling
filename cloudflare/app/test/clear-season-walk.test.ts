/**
 * End-of-season Clear on a season of a real size: the trial's medium camp, its eight weeks built, seated
 * and finalized, then laid beside Generated Schedule gap by gap.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { BUILT } from "../build.ts";
import { picture, useChrome, resize, type Size } from "./chrome.ts";
import { measures } from "./measures.ts";
import { go, weekOn } from "./week-screens.ts";

const WEEKS = 8;
const WIDTHS = [1440, 768] as const;
const DESK: Size = { width: 1440, height: 900 };
const id = (name: string): string => `[data-id="${name}"]:visible`;

async function pickWeek(page: Page, nth: number): Promise<void> {
  const week = page.locator(id("week"));
  await week.locator('[data-id="button"]').click();
  await week.locator('[role="menuitemradio"]').nth(nth).click();
}

/** From the line between two zones to the first cell under it. */
const underLine = (page: Page, line: string, cell: string): Promise<number> =>
  page
    .locator(line)
    .first()
    .evaluate((one, at) => {
      const { bottom } = one.getBoundingClientRect();
      const tops: number[] = [];
      const look = (root: ParentNode): void => {
        for (const each of root.querySelectorAll("*")) {
          if (each.matches(at) && each.getClientRects().length > 0) {
            tops.push(each.getBoundingClientRect().top);
          }
          if (each.shadowRoot) {
            look(each.shadowRoot);
          }
        }
      };
      look(document);
      return Math.round(
        Math.min(...tops.filter((top) => top >= bottom)) - bottom
      );
    }, cell);

describe("Clear on a season of eight weeks, walked", () => {
  const chrome = useChrome(BUILT);

  it("is Generated Schedule's grid at every width, its counts whole and its labels held still", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await go(page, "generatedSchedule");
        const { cells } = weekOn(page, "generated-schedule");
        for (let nth = 0; nth < WEEKS; nth++) {
          if (nth > 0) {
            await pickWeek(page, nth);
          }
          await page.locator(id("generate")).click();
          await cells.first().waitFor();
          await page.waitForTimeout(900);
        }
        const beside: Record<number, Record<string, string>> = {};
        const tray: Record<number, number> = {};
        for (const width of WIDTHS) {
          await resize(page, { width, height: 844 });
          await page.waitForTimeout(500);
          beside[width] = await measures(page, ".bar", {
            week: ".grid_header .head:not(.corner)",
            label: ".row-head",
            cell: ".cell_activity .cell-inner",
            name: ".cell_activity .cell-name"
          });
          tray[width] = await underLine(
            page,
            ".scheduler-hairline:has(+ .drawer-zone)",
            ".tile"
          );
          await picture(page, `16-season-schedule-${String(width)}`);
        }
        await resize(page, DESK);

        await go(page, "electiveSeats");
        const says = page.locator(id("status"));
        const primary = page.locator(id("primary"));
        for (let nth = 0; nth < WEEKS; nth++) {
          await pickWeek(page, nth);
          await primary.filter({ hasText: "Assign" }).click();
          await says.getByText(/^\d+ of \d+ placed\.$/).waitFor();
          await page.locator(`${id("primary")} > [data-id="button"]`).click();
          await page.locator(id("finalize")).click();
          await says.getByText(/^Finalized: Final/).waitFor();
        }
        await page
          .locator(`${id("build-menu")} > [data-id="button"]`)
          .first()
          .click();
        await page.locator(id("clear-open")).click();
        const table = page.locator(id("clear-table"));
        await table.waitFor();
        assert.equal(await table.locator(".clear-week").count(), WEEKS);
        // What stays is the season's: one cell across every week. No linked choices, so no row of 0.
        const stays = table.locator("[data-stay]");
        assert.deepEqual(
          await stays.evaluateAll((rows) =>
            rows.map((row) => row.getAttribute("data-stay"))
          ),
          ["sets", "offerings"]
        );
        assert.equal(await stays.locator("[role=cell]").count(), 2);

        const laid: [number, object, object][] = [];
        for (const width of WIDTHS) {
          await resize(page, { width, height: 844 });
          await page.waitForTimeout(500);
          await picture(page, `16-season-clear-${String(width)}`);
          const cut = await table
            .locator(".clear-word, .clear-count")
            .evaluateAll((words) =>
              words
                .filter((word) => {
                  const box = word.getBoundingClientRect();
                  const cell = (
                    word.parentElement ?? word
                  ).getBoundingClientRect();
                  return word.scrollWidth > word.clientWidth + 1 &&
                    getComputedStyle(word).display !== "inline"
                    ? true
                    : box.left < cell.left - 0.5 ||
                        box.right > cell.right + 0.5;
                })
                .map((word) => word.textContent)
            );
          assert.deepEqual(cut, [], String(width));
          const parts = {
            week: ".clear-week",
            label: ".clear-label",
            name: ".clear-cell_across .clear-count"
          };
          const going = await measures(page, ".bar", {
            ...parts,
            cell: ".clear-cell_going"
          });
          const now = {
            ...going,
            cell: (
              await measures(page, ".bar", {
                ...parts,
                cell: ".clear-cell_across"
              })
            )["cell"],
            "line to what's under it": await underLine(
              page,
              ".clear-line",
              ".clear-cell_across"
            )
          };
          const there = {
            ...beside[width],
            "line to what's under it": tray[width]
          };
          // The schedule's bunks go on past the edge, and a narrow one's names take two lines; a
          // narrow Clear says what goes over its weeks.
          const differs = [
            "cells to the edge",
            ...(width === 1440 ? [] : ["bar to weeks", "row's height"])
          ];
          for (const one of differs) {
            Reflect.deleteProperty(now, one);
            Reflect.deleteProperty(there, one);
          }
          laid.push([width, now, there]);
        }
        assert.deepEqual(
          laid.map(([width, now]) => [width, now]),
          laid.map(([width, , there]) => [width, there])
        );

        // The narrowest window: the weeks go sideways to the last one, and the labels stay where they are.
        // Measured from the weeks' own edges, so the menu beside them can be open or folded.
        const label = table.locator(".clear-label").first();
        const weeks = page.locator(id("clear-scroll"));
        const inView = async (): Promise<void> => {
          const [area, name] = [
            await weeks.boundingBox(),
            await label.boundingBox()
          ];
          assert.ok(area !== null && name !== null);
          // A count across the season is in the middle of the weeks in view: what is right of the labels.
          const middle = (name.x + name.width + area.x + area.width) / 2;
          for (const count of await stays.locator(".clear-count").all()) {
            const box = await count.boundingBox();
            assert.ok(box !== null && box.x > name.x + name.width);
            assert.ok(box.x + box.width < area.x + area.width);
            const off = box.x + box.width / 2 - middle;
            console.log("count off the middle", off);
            assert.ok(Math.abs(off) <= 8, `${String(off)} off the middle`);
          }
        };
        await inView();
        const last = table.locator(".clear-week").last();
        await weeks.evaluate((one) => {
          one.scrollLeft = one.scrollWidth;
        });
        await page.waitForTimeout(300);
        await picture(page, "16-season-clear-768-last-week");
        await inView();
        const [area, held, end] = [
          await weeks.boundingBox(),
          await label.boundingBox(),
          await last.boundingBox()
        ];
        assert.ok(area !== null && held !== null && end !== null);
        const off = held.x - area.x;
        assert.ok(off >= 0 && off < 20, `label ${String(off)} past the edge`);
        assert.ok(
          end.x > held.x + held.width &&
            end.x + end.width <= area.x + area.width
        );

        await resize(page, DESK);
        await page.locator(id("clear-go")).click();
        await says.getByText(/^Cleared .+ campers\.$/).waitFor();
      },
      { at: "try/medium/" }
    ));
});
