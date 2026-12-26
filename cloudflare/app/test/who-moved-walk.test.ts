/**
 * Whom Assign moved because their elective closed (ELECT-4.13), in the medium made-up camp: nobody, one
 * camper and thirty, in the list "212 of 214 placed" opens to, on a computer and on a phone.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { BUILT } from "../build.ts";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };
const id = (name: string): string => `[data-id="${name}"]:visible`;

/** The elective most campers are in is closed that week, with this many of them still in it. */
const closeWith = (page: Page, left: number): Promise<number> =>
  page.evaluate((many) => {
    interface Seat {
      camper: string;
      offering: string;
    }
    interface Kept {
      camp: { seasons: { setup: { weekExceptions: object[] } }[] };
      rows: { kind: string; row: object | null }[];
    }
    const key =
      Object.keys(sessionStorage).find((one) => one.startsWith("app-kept")) ??
      "";
    const all = JSON.parse(sessionStorage.getItem(key) ?? "") as Kept;
    const of = (kind: string): object[] =>
      all.rows.flatMap((one) =>
        one.kind === kind && one.row !== null ? [one.row] : []
      );
    const [run] = of("electiveRuns") as { week: string }[];
    const inEach = new Map<string, Seat[]>();
    for (const seat of of("seats") as Seat[]) {
      inEach.set(seat.offering, [...(inEach.get(seat.offering) ?? []), seat]);
    }
    const [most, other] = [...inEach].sort(
      ([, a], [, b]) => b.length - a.length
    );
    // One seat for each camper stays: that many campers are moved, not that many seats.
    const staying = new Set<string>();
    for (const seat of most?.[1] ?? []) {
      if (staying.size < many && !staying.has(seat.camper)) {
        staying.add(seat.camper);
      } else {
        seat.offering = other?.[0] ?? "";
      }
    }
    all.camp.seasons[0]?.setup.weekExceptions.push({
      id: "closed-in-week",
      activity: most?.[0].replace("offered-", ""),
      location: null,
      group: null,
      fixedActivity: null,
      recurringActivity: null,
      week: run?.week
    });
    sessionStorage.setItem(key, JSON.stringify(all));
    return staying.size;
  }, left);

const press = (page: Page, name: string): Promise<void> =>
  page
    .locator(`${id(name)} button`)
    .first()
    .click();

describe("who moved, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome(BUILT);
  });
  after(() => chrome.stop());

  for (const many of [0, 1, 30]) {
    it(`is there with ${String(many)} moved, by name, each opening where they are now`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          await go(page, "generatedSchedule");
          await page.locator(`${id("generate")} button`).click();
          await weekOn(page, "generated-schedule").cells.first().waitFor();
          await page.waitForTimeout(900);
          await go(page, "electiveSeats");
          const said = page
            .locator(id("status"))
            .getByText(/^\d+ of \d+ placed\.$/);
          await page.locator(id("primary")).click();
          await said.waitFor();
          await page.waitForTimeout(900);
          if (many > 0) {
            assert.equal(await closeWith(page, many), many);
          }
          await page.reload();
          await page.locator(id("build-menu")).waitFor();
          await press(page, "build-menu");
          await page.locator(id("assign-again")).click();
          await said.waitFor();

          const moved: Locator = page.locator('[data-list="moved"] button');
          for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 900 });
            await page.waitForTimeout(500);
            await press(page, "build-menu");
            await press(page, "placed");
            await page.waitForTimeout(300);
            await picture(page, `17-moved-${String(many)}-${String(width)}`);
            assert.equal(await moved.count(), many);
            if (many > 0) {
              // The last of them can be reached, whole and inside the window.
              const last = moved.last();
              await last.scrollIntoViewIfNeeded();
              const box = await last.boundingBox();
              assert.ok(box !== null && box.x >= 0, String(width));
              assert.ok(box.x + box.width <= width, String(width));
              assert.ok(box.y + box.height <= 900, String(width));
              await picture(
                page,
                `17-moved-${String(many)}-${String(width)}-last`
              );
              const camper = String(await last.getAttribute("data-camper"));
              await last.click();
              await page
                .locator(
                  `[data-group="here"] [data-id="name"][data-camper="${camper}"]:visible`
                )
                .waitFor();
              await page.locator(id("close")).click();
            } else {
              await page.keyboard.press("Escape");
              await page.keyboard.press("Escape");
            }
          }
        },
        { at: "try/medium/" }
      ));
  }
});
