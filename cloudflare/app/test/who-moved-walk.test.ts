/**
 * Whom Assign moved because their elective closed (ELECT-4.13), in the medium made-up camp: nobody, one
 * camper and thirty, in the list "212 of 214 placed" opens to, on a computer and on a phone.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { BUILT } from "../build.ts";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { changeKept, type InTab } from "./kept-in-tab.ts";
import { go, weekOn } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };
const id = (name: string): string => `[data-id="${name}"]:visible`;

interface Seat {
  readonly camper: string;
  readonly offering: string;
}
interface Season {
  readonly setup: { readonly weekExceptions: readonly object[] };
}

/** The elective most campers are in is closed that week, with this many of them still in it. */
function closeWith({ camp, rows }: InTab, many: number): InTab {
  const of = (kind: string): object[] =>
    rows.flatMap((one) =>
      one.kind === kind && one.row !== null ? [one.row] : []
    );
  const inEach = new Map<string, number>();
  for (const { offering } of of("seats") as Seat[]) {
    inEach.set(offering, (inEach.get(offering) ?? 0) + 1);
  }
  const [most = "", other = ""] = [...inEach]
    .sort(([, a], [, b]) => b - a)
    .map(([offering]) => offering);
  // One seat for each camper stays: that many campers are moved, not that many seats.
  const staying = new Set<string>();
  const seated = rows.map((one) => {
    const seat = one.row as Seat | null;
    if (one.kind !== "seats" || seat?.offering !== most) {
      return one;
    }
    if (staying.size < many && !staying.has(seat.camper)) {
      staying.add(seat.camper);
      return one;
    }
    return { ...one, row: { ...seat, offering: other } };
  });
  assert.equal(staying.size, many);
  assert.ok(camp !== null);
  const [season, ...others] = camp.seasons as Season[];
  assert.ok(season !== undefined);
  const [run] = of("electiveRuns") as { week: string }[];
  const closed = {
    id: "closed-in-week",
    activity: most.replace("offered-", ""),
    location: null,
    group: null,
    fixedActivity: null,
    recurringActivity: null,
    week: run?.week
  };
  const setup = {
    ...season.setup,
    weekExceptions: [...season.setup.weekExceptions, closed]
  };
  return {
    camp: { ...camp, seasons: [{ ...season, setup }, ...others] },
    rows: seated
  };
}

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
          await changeKept(page, (kept) =>
            many > 0 ? closeWith(kept, many) : kept
          );
          await page.locator(id("build-menu")).waitFor();
          await press(page, "build-menu");
          await page.locator(id("assign-again")).click();
          await said.waitFor();

          const moved: Locator = page.locator('[data-list="moved"] button');
          for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 900 });
            await page.waitForTimeout(500);
            await press(page, "build-menu");
            if (many === 0) {
              // Everyone is placed and nobody was moved: there is no list to open.
              await page.locator(id("all-placed")).waitFor();
            } else {
              await press(page, "placed");
            }
            await page.waitForTimeout(300);
            await picture(page, `17-moved-${String(many)}-${String(width)}`);
            // One with nothing open for them has no seat, and is said there instead.
            const nowhere = page.locator('[data-list="not-placed"] button');
            assert.equal((await moved.count()) + (await nowhere.count()), many);
            assert.ok((await moved.count()) >= many * 0.8);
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
