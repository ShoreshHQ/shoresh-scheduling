/**
 * A camp of its own comes back: signed in on the Worker on this computer, a small camp is typed by
 * hand, its week built and published; then the Worker and Chrome are both stopped, and a new browser
 * with a new profile, on a new Worker over the same records, finds it all.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { startLocal } from "../../local/server.ts";
import { picture, startChrome, type Served } from "./chrome.ts";
import { menuGo } from "./menu-go.ts";
import { DESK, GENERATE } from "./walk-steps.ts";
import { publishMenu, weekOn } from "./week-screens.ts";

const recordsIn = mkdtempSync(path.join(tmpdir(), "comes-back-"));
after(() => {
  rmSync(recordsIn, { recursive: true, force: true });
});

/** The Worker on this computer over the same records each time, the made-up owner signed in. */
async function signedIn(): Promise<Served> {
  const server = await startLocal({
    minutes: 3,
    signsOwnerIn: true,
    recordsIn,
    settings: { LOCAL_PEOPLE: undefined }
  });
  return { url: `${server.url}/`, stop: () => server.stop() };
}

const screenOf = (page: Page, screen: string): Locator =>
  page.locator(`[data-screen="${screen}"]:visible`).last();

/** The names in that screen's rows, the blank one left out. */
async function namesOn(page: Page, screen: string): Promise<string[]> {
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

async function typeACamp(page: Page): Promise<void> {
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
async function tuesday(page: Page) {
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

describe("a camp of its own, come back to", () => {
  it("is all there after the Worker and the browser are both started again", async () => {
    let cells: Readonly<Record<string, string>> = {};
    const campWords = ["Swim", "Lunch", "Archery", "Pottery"];
    const first = await startChrome(signedIn);
    try {
      await first.walked(
        DESK,
        async (page) => {
          await typeACamp(page);
          await menuGo(page, "generatedSchedule");
          await page.locator(GENERATE).click();
          cells = await tuesday(page);
          const out = publishMenu(weekOn(page, "generated-schedule").within);
          await out.publish();
          // A first publish asks only of what is open or marked.
          const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
          await ask.or(out.published).first().waitFor();
          if (await ask.isVisible()) {
            await ask.locator('[data-id="yes"]').click();
          }
          await out.published.waitFor();
          await picture(page, "comes-back-1-published");
        },
        { at: "app/", campWords }
      );
    } finally {
      await first.stop();
    }
    const again = await startChrome(signedIn);
    try {
      await again.walked(
        DESK,
        async (page) => {
          await page
            .locator('c-roots [data-card="weeks"]')
            .waitFor()
            .catch(() => assert.fail("the camp didn't come back"));
          assert.equal(
            await page.locator('span[data-id="camp-name"]').innerText(),
            "Maple Grove"
          );
          assert.deepEqual(await namesOn(page, "groups"), ["Robins", "Jays"]);
          assert.deepEqual(await namesOn(page, "fixedActivities"), ["Lunch"]);
          assert.deepEqual(await namesOn(page, "recurringActivities"), [
            "Swim"
          ]);
          await menuGo(page, "generatedSchedule");
          assert.deepEqual(await tuesday(page), cells);
          await publishMenu(
            weekOn(page, "generated-schedule").within
          ).published.waitFor();
          await picture(page, "comes-back-2-again");
        },
        { at: "app/", campWords }
      );
    } finally {
      await again.stop();
    }
  });
});
