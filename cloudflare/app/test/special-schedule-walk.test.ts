/**
 * The schedule inside a special day and event, and a rainy day, in a real Chrome, in both made-up camps,
 * as a person uses them.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };
const FILE = [
  "Time,Red,Gold",
  "9:00 AM - 9:45 AM,Swim,Tug of war",
  "10:00 AM - 10:45 AM,Relay races,Swim"
].join("\n");

/** Adds one in the blank row of its table, and opens its schedule from its details. */
async function openNew(page: Page, table: string, name: string): Promise<void> {
  await go(page, "specialEvents");
  const input = page
    .locator(`[data-id="${table}"] tr[data-row]`)
    .last()
    .locator("input")
    .first();
  await input.fill(name);
  await input.press("Enter");
  await page
    .getByRole("button", { name: `Delete ${name}` })
    .waitFor({ state: "attached" });
  await openAgain(page, name);
}
async function openAgain(page: Page, name: string): Promise<void> {
  await page
    .getByRole("button", {
      name: new RegExp(`${name}.*details|Details.*${name}`, "i")
    })
    .first()
    .click();
  await page.locator('[data-id="open-schedule"]').click();
  await page.locator('[data-id="plan-name"]').getByText(name).waitFor();
}
const inForm = async (
  page: Page,
  values: Readonly<Record<string, string>>
): Promise<void> => {
  for (const [field, value] of Object.entries(values)) {
    await page.locator(`[data-id="form-${field}"] input`).fill(value);
  }
  await page.locator('[data-id="form-save"] button').click();
  await page.locator('[data-id="frame-form"]').waitFor({ state: "detached" });
};

describe("special schedules and rainy days, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  for (const key of ["small", "medium"] as const) {
    it(`an event's own schedule is made by hand in the ${key} camp, and another from a file`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await openNew(page, "special-events", "Carnival");
          await page.locator('[data-id="add-station"]').click();
          await inForm(page, { name: "Blue" });
          await page.locator('[data-id="add-block"]').click();
          await inForm(page, { name: "Games", start: "09:00", end: "09:45" });
          const plan = weekOn(page, "special-schedule");
          await plan.cells.first().waitFor();
          const [cell = ""] = Object.keys(await plan.all());
          await plan.type(cell, "Face painting");
          await plan.shows({}, { [cell]: "Face painting" });
          await picture(page, `special-6-event-${key}`);

          await page.reload();
          await go(page, "specialEvents");
          await openAgain(page, "Carnival");
          await plan.cells.first().waitFor();
          await plan.shows({}, { [cell]: "Face painting" });

          await page.locator('c-special-schedule [data-id="back"]').click();
          await openNew(page, "special-events", "Sports Day");
          await page.locator('[data-id="import-file"]').setInputFiles({
            name: "sports-day.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(FILE)
          });
          await page.locator('[data-id="import-lines"]').waitFor();
          await picture(page, `special-7-imported-${key}`);
          assert.deepEqual(Object.values(await plan.all()).sort(), [
            "Relay races",
            "Swim",
            "Swim",
            "Tug of war"
          ]);
        },
        { at: `try/${key}/` }
      ));

    it(`a special day's schedule is changed in the ${key} camp, a time block too`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await openNew(page, "special-days", "Color War");
          const plan = weekOn(page, "special-schedule");
          await plan.cells.first().waitFor();
          const was = await plan.all();
          const cell = Object.keys(was).find((one) => was[one] === "Open");
          assert.ok(cell);
          await plan.type(cell, "Swim");
          await plan.shows(was, { [cell]: "Swim" });
          await plan.choose("edit-menu", '[data-id="undo"]');
          await plan.shows(was, {});
          await page.keyboard.press("Escape");
          await page.locator('[data-id="add-block"]').click();
          await inForm(page, {
            name: "Closing",
            start: "20:00",
            end: "20:30"
          });
          await page.getByText("Closing").first().waitFor();
          const more = Object.keys(await plan.all()).length;
          assert.ok(more > Object.keys(was).length);
          await picture(page, `special-8-day-${key}`);
        },
        { at: `try/${key}/` }
      ));

    it(`a day of the ${key} camp's week is made a rainy day, and undone`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await go(page, "generatedSchedule");
          await page.locator('[data-id="generate"] button').click();
          const week = weekOn(page, "generated-schedule");
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          const notice = week.within.locator('[data-id="tool-notice"]');
          const days = week.within.locator('[data-id="day-pills"] button');
          const rains = async () => {
            await days.first().click();
            await page.waitForTimeout(400);
            const dry = await week.all();
            await week.choose("edit-menu", '[data-id="rainy-day"]');
            await week.within
              .locator('[data-id="edit-menu"] [data-id^="rainy-day-"]')
              .first()
              .click();
            await notice.waitFor();
            await page.waitForTimeout(800);
            return {
              dry,
              wet: await week.all(),
              said: await notice.innerText()
            };
          };
          const first = await rains();
          assert.match(
            first.said,
            /^Rainy (Monday|Day 1): \d+ switched to rain plans, \d+ full/
          );
          assert.notDeepEqual(first.wet, first.dry);
          await picture(page, `special-9-rainy-${key}`);
          await week.within.locator('[data-id="tool-undo"]').click();
          await week.shows(first.dry, {});

          const { dry, wet, said } = await rains();
          assert.deepEqual(
            [dry, wet, said],
            [first.dry, first.wet, first.said]
          );
          // Still raining, nothing indoors has room any more: it is said, and the week stays.
          const again = await rains();
          assert.match(again.said, /^Rainy (Monday|Day 1): \d+ full/);
          assert.deepEqual(again.wet, wet);

          await page.reload();
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          await days.first().click();
          await week.shows(wet, {});
          // The dry week is there as a version, from before it first rained.
          await week.within.locator('[data-id="versions-button"]').click();
          // Only the newest kept by itself is listed until the others are asked for.
          await week.within.locator('[data-id="versions-unfold"]').click();
          const version = week.within
            .locator('[data-id="versions-panel"] .version')
            .filter({ hasText: "Before rainy" });
          await version.last().locator('[data-action="open"]').click();
          await days.first().click();
          await week.shows(dry, {});
        },
        { at: `try/${key}/` }
      ));
  }

  it("a set held in a special day's own schedule is assigned and finalized there, in the medium camp (ELECT-4.8)", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await openNew(page, "special-days", "Color War");
        const plan = weekOn(page, "special-schedule");
        await plan.cells.first().waitFor();
        const was = await plan.all();
        const cell = Object.keys(was).find((one) => was[one] === "Open");
        assert.ok(cell);
        await plan.type(cell, "Chugim");
        await page.keyboard.press("Escape");
        await go(page, "specialEvents");
        await page
          .getByRole("button", {
            name: /Color War.*details|Details.*Color War/i
          })
          .first()
          .click();
        await page.locator('[data-id="put-on-day"]').click();
        await page.locator('[data-id="place-day"]').selectOption("Wednesday");
        await page.locator('[data-id="put"]').click();
        await page
          .locator('[data-id="place-said"]')
          .getByText(/^"Color War" is on .+ · .+\.$/)
          .waitFor();
        await go(page, "generatedSchedule");
        await page.locator('[data-id="generate"] button').click();
        await page.locator('[data-id="publish"]:visible').waitFor();
        await page.waitForTimeout(900);
        await go(page, "electiveSeats");
        const says = page.locator('[data-id="status"]:visible');
        const primary = page.locator('[data-id="primary"]:visible');
        await primary.click();
        await says.getByText(/^\d+ of \d+ placed\.$/).waitFor();
        await picture(page, "special-10-assigned-on-a-special-day");
        await primary.click();
        await says.getByText(/^Finalized: Final/).waitFor();
        await picture(page, "special-11-final-on-a-special-day");
      },
      { at: "try/medium/" }
    ));
});
