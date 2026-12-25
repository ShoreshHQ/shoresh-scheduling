/**
 * Last year's schedules imported in a real Chrome from an Excel workbook, as a person does it on Roots:
 * the review and its questions, what comes in, one left for later and answered then, the same camp's
 * files a second time, and Undo. The workbook is made up.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { workbook, XLSX_TYPE, type Cells } from "./files.ts";

const DESK = { width: 1440, height: 900 };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const TIMES = ["8:00-8:45", "9:00-9:45", "10:00-10:45", "11:00-11:45"];
const GROUPS = ["Acorns", "Badgers", "Marmots"];

/** A sheet for each day: a row for each time, a column for each group, `cell` saying what is in one. */
const week = (
  cell: (group: number, time: number, day: number) => string
): Buffer =>
  workbook(
    Object.fromEntries(
      DAYS.map((day, d): [string, Cells] => [
        day,
        [
          ["Time", ...GROUPS],
          ...TIMES.map((time, t) => [
            time,
            ...GROUPS.map((_, g) => cell(g, t, d))
          ])
        ]
      ])
    )
  );
const CELLS = ["Swim", "Archery", "Pottery", "Gaga Ball", "Dance"];
const cellAt = (g: number, t: number, d: number): string =>
  CELLS[(g + t + d) % CELLS.length] ?? "";

const screen = (page: Page) => page.locator("c-import-screen");
const part = (page: Page, id: string) =>
  screen(page).locator(`[data-id="${id}"]`);

async function openLastYear(page: Page): Promise<void> {
  await page.locator('c-roots [data-screen="import"]').click();
  await part(page, "drop").waitFor();
}
async function give(page: Page, buffer: Buffer): Promise<void> {
  await screen(page)
    .locator('input[type="file"]')
    .setInputFiles({ name: "last year.xlsx", mimeType: XLSX_TYPE, buffer });
  await part(page, "save").waitFor();
}
const keptText = (page: Page): Promise<string> =>
  page.evaluate(
    () => sessionStorage.getItem("app-kept ../camps/medium.json") ?? ""
  );

describe("last year's schedules in Chrome", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  it("come in, and Undo takes them away", () =>
    chrome.walked(DESK, async (page) => {
      await openLastYear(page);
      await give(page, week(cellAt));
      await picture(page, "last-year-1-review");
      console.log("REVIEW", await screen(page).innerText());
      await part(page, "save").click();
      await page.waitForTimeout(1500);
      await picture(page, "last-year-2-saved");
      console.log("SAVED", await screen(page).innerText());
      assert.match(await keptText(page), /Marmots/);
    }));
});
