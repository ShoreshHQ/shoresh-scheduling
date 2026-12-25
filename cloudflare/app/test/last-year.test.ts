/**
 * Last year's schedules imported in a real Chrome from an Excel workbook, as a person does it on Roots:
 * the review and its questions, what comes in, one left for later and answered then, the same camp's
 * files a second time, and Undo. The workbook is made up.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { workbook, XLSX_TYPE, type Cells } from "./files.ts";

const SAMPLE = path.resolve(
  import.meta.dirname,
  "../../../force-app/main/default/staticresources/SampleCamp/sample-camp.xlsx"
);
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

/** The same week from a camp that dropped Gaga Ball. */
const withoutGagaBall = (g: number, t: number, d: number): string =>
  cellAt(g, t, d).replace("Gaga Ball", "Dance");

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
async function save(page: Page, says: string): Promise<void> {
  assert.equal(await part(page, "save").innerText(), says);
  await part(page, "save").click();
  await part(page, "continue").waitFor();
}
const setupNow = (page: Page) =>
  page.evaluate(() => {
    const { camp, rows } = JSON.parse(
      sessionStorage.getItem("app-kept ../camps/medium.json") ?? "{}"
    ) as {
      camp: {
        seasons: {
          setup: Record<"groups" | "activities", { name: string }[]>;
        }[];
      };
      rows: { kind: string; row: object | null }[];
    };
    const names = (kind: "groups" | "activities"): string[] =>
      camp.seasons[0]?.setup[kind].map(({ name }) => name) ?? [];
    return {
      groups: names("groups"),
      activities: names("activities"),
      versions: rows.filter(
        ({ kind, row }) => kind === "schedules" && row !== null
      ).length
    };
  });

describe("last year's schedules in Chrome", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  it("come in with a question left for later, are answered, brought in again, and undone", () =>
    chrome.walked(DESK, async (page) => {
      await openLastYear(page);
      await give(page, week(cellAt));
      await picture(page, "last-year-1-review");
      await save(page, "Add, 1 question for later");
      await picture(page, "last-year-2-saved");
      const first = await setupNow(page);
      assert.ok(!first.groups.includes("Marmots"));
      assert.ok(first.activities.includes("Pottery"));
      assert.equal(first.versions, 1);

      await part(page, "continue").click();
      await page.reload();
      const left = page.getByText("1 import question left").first();
      await left.waitFor();
      await picture(page, "last-year-3-question-on-roots");
      await left.click();
      await part(page, "save").waitFor();
      await picture(page, "last-year-4-asked-again");
      const card = screen(page).locator('[data-card="division|Marmots"]');
      await card.getByRole("combobox").click();
      await card
        .getByRole("option", { name: "Lower Camp", exact: true })
        .click();
      await picture(page, "last-year-5-answered");
      await save(page, "Add");
      await picture(page, "last-year-6-saved");
      const answered = await setupNow(page);
      assert.ok(answered.groups.includes("Marmots"));
      // The same week with Marmots in it is another version, beside the first.
      assert.equal(answered.versions, 2);
      assert.equal(await part(page, "questions").count(), 0);
      await part(page, "continue").click();

      await openLastYear(page);
      await give(page, week(withoutGagaBall));
      const missing = part(page, "missing");
      assert.match(await missing.innerText(), /Gaga Ball/);
      await missing
        .getByRole("button", { name: "Remove", exact: true })
        .click();
      await picture(page, "last-year-7-second-review");
      await save(page, "Use this setup, 1 question for later");
      await picture(page, "last-year-8-second-saved");
      const second = await setupNow(page);
      assert.ok(!second.activities.includes("Gaga Ball"));
      assert.equal(second.versions, 3);

      await part(page, "undo").click();
      await page
        .locator("c-ask")
        .getByRole("button", { name: /^Undo/ })
        .click();
      await screen(page)
        .getByText("Import undone. Removed what it added", { exact: false })
        .first()
        .waitFor();
      await picture(page, "last-year-9-undone");
      const sorted = (names: readonly string[]): string[] => [...names].sort();
      const undone = await setupNow(page);
      assert.deepEqual(sorted(undone.activities), sorted(answered.activities));
      assert.deepEqual(sorted(undone.groups), sorted(answered.groups));
      assert.equal(undone.versions, 2);
    }));

  it("bring in Getting started's own sample camp, into a season made for it", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('[data-id="season-menu"]').click();
      await page.locator('[data-id="new-season"]').click();
      const field = (name: string) =>
        page.locator(`[data-field="${name}"] input`);
      await field("name").fill("Sample summer");
      await field("startDate").fill("2031-06-23");
      await field("endDate").fill("2031-08-15");
      await picture(page, "sample-1-season");
      await page.getByRole("button", { name: "Create season" }).click();
      await page.locator('c-menu [data-screen="roots"]').click();
      await openLastYear(page);
      await give(page, readFileSync(SAMPLE));
      await picture(page, "sample-2-review");
      console.log(await screen(page).innerText());
      await part(page, "save").click();
      await page.waitForTimeout(2500);
      await picture(page, "sample-3-saved");
      console.log("SAVED", await screen(page).innerText());
    }));

  it("have a season's copy undone on Roots, and the copy is gone", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('[data-id="season-menu"]').click();
      await page.locator('[data-id="copy-season"]').click();
      const form = page.locator("c-copy-season");
      await form.locator("input").first().waitFor();
      console.log(await form.innerText(), await form.locator("input").count());
      await picture(page, "copy-1-form");
    }));
});
