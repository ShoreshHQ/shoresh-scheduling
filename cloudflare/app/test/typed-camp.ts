/** A small made-up camp typed by hand on a camp's own site, and what its screens then show. */
import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";
import { menuGo } from "./menu-go.ts";
import { weekOn } from "./week-screens.ts";

export const screenOf = (page: Page, screen: string): Locator =>
  page.locator(`[data-screen="${screen}"]:visible`).last();

/** The names in that screen's rows, the blank one left out. */
export async function namesOn(page: Page, screen: string): Promise<string[]> {
  await menuGo(page, screen);
  const rows = screenOf(page, screen).locator("tr[data-row]");
  await rows.first().waitFor();
  const names = await Promise.all(
    (await rows.all()).map((row) => row.locator("input").first().inputValue())
  );
  return names.filter((name) => name !== "");
}

/** Typed into the last, blank row of that screen's first table, then Enter; waits till it is a row. */
async function add(
  page: Page,
  screen: string,
  name: string,
  more: (row: Locator) => Promise<void> = () => Promise.resolve()
): Promise<void> {
  await menuGo(page, screen);
  const row = screenOf(page, screen).locator("tr[data-row]").last();
  await row.locator("input").first().fill(name);
  await more(row);
  await row.locator("input").first().press("Enter");
  await page
    .getByRole("button", { name: `Delete ${name}` })
    .waitFor({ state: "attached" });
}

async function chooseBlock(page: Page, row: Locator, block: string) {
  await row.getByRole("combobox", { name: /Time block/i }).click();
  await page.getByRole("option", { name: block }).click();
}

const times = (start: string, end: string) => async (row: Locator) => {
  await row.locator('input[type="time"]').first().fill(start);
  await row.locator('input[type="time"]').last().fill(end);
};

export async function typeACamp(page: Page): Promise<void> {
  await page.locator('[data-id="camp-name"] input').fill("Maple Grove");
  await page.getByRole("button", { name: "Create camp" }).click();
  await page.locator('[data-field="name"] input').fill("Summer 2026");
  await page.locator('[data-field="start"] input').fill("2026-06-22");
  await page.locator('[data-field="end"] input').fill("2026-07-03");
  await page.getByRole("button", { name: /^Create/ }).click();
  await page.locator('c-roots [data-screen="import"]').first().waitFor();
  await menuGo(page, "weeks");
  await page.locator('[data-id="fill-weeks"]').click();
  await screenOf(page, "weeks")
    .getByRole("button", { name: /^Delete / })
    .first()
    .waitFor({ state: "attached" });
  await add(page, "programs", "Day Camp");
  await add(page, "divisions", "Juniors");
  await add(page, "groups", "Robins");
  await add(page, "groups", "Jays");
  await add(page, "timeBlocks", "Period 1", times("09:00", "10:00"));
  await add(page, "timeBlocks", "Period 2", times("10:00", "11:00"));
  await add(page, "timeBlocks", "Period 3", times("12:00", "13:00"));
  await add(page, "activities", "Archery");
  await add(page, "activities", "Pottery");
  await add(page, "fixedActivities", "Lunch", (row) =>
    chooseBlock(page, row, "Period 3")
  );
  await add(page, "recurringActivities", "Swim", async (row) => {
    await chooseBlock(page, row, "Period 2");
    await row
      .getByRole("checkbox", { name: /Tue|Day 2/ })
      .check({ force: true });
  });
}

/** The generated week's Tuesday, the swim's day: each cell by its place. */
export async function tuesday(page: Page) {
  const week = weekOn(page, "generated-schedule");
  await week.within.getByText("Tue", { exact: true }).first().click();
  await week.within.locator("c-schedule-grid [data-cell]").first().waitFor();
  await page.waitForTimeout(1200);
  const cells = await week.all();
  const names = Object.values(cells).join();
  assert.match(names, /Lunch/);
  assert.match(names, /Swim/);
  return cells;
}
