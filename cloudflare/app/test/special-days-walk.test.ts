/** Special days and events in a real Chrome, in both made-up camps, as a person uses them. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { publishMenu } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };
const go = (page: Page, screen: string): Promise<void> =>
  page.locator(`c-menu [data-screen="${screen}"]`).click();

/** Adds one in the blank row of its table: `special-days` or `special-events`. */
async function add(page: Page, table: string, name: string): Promise<void> {
  const rows = page.locator(`[data-id="${table}"] tr[data-row]`);
  await rows.last().locator("input").first().fill(name);
  await rows.last().locator("input").first().press("Enter");
  await page
    .getByRole("button", { name: `Delete ${name}` })
    .waitFor({ state: "attached" });
}

describe("special days and events, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  for (const [key, blocks] of [
    ["small", 5],
    ["medium", 6]
  ] as const) {
    it(`are set up in the ${key} camp, and there after a reload`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await go(page, "specialEvents");
          await add(page, "special-days", "Color War");
          await picture(page, `special-1-added-${key}`);
          await add(page, "special-events", "Carnival");
          await page.reload();
          const names = page.locator(
            '[data-screen="specialEvents"] tr[data-row] lightning-input input'
          );
          await names.first().waitFor();
          assert.equal(await names.first().inputValue(), "Color War");
          await page
            .getByRole("button", {
              name: /Color War.*details|Details.*Color War/i
            })
            .first()
            .click();
          const details = page.locator('c-special-details [data-id="details"]');
          await details.waitFor();
          const words = await details.innerText();
          assert.match(words, /Whole camp/);
          assert.match(words, /Lunch/);
          assert.match(words, new RegExp(`Period ${String(blocks)}`));
          await picture(page, `special-2-details-${key}`);
        },
        { at: `try/${key}/` }
      ));

    it(`replace a day of the ${key} camp's week: built round it, published with it, and taken off`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          const screen = page.locator('[data-id="generated-schedule"]:visible');
          const cells = async (): Promise<string[]> =>
            (
              await screen
                .locator("c-schedule-grid [data-cell]")
                .allInnerTexts()
            ).filter((text) => text.trim() !== "");
          const openDetails = async (): Promise<void> => {
            await go(page, "specialEvents");
            await page
              .getByRole("button", {
                name: /Color War.*details|Details.*Color War/i
              })
              .first()
              .click();
          };
          await go(page, "specialEvents");
          await add(page, "special-days", "Color War");
          await openDetails();
          await page.locator('[data-id="put-on-day"]').click();
          await page.locator('[data-id="place-day"]').selectOption("Tuesday");
          await page.locator('[data-id="put"]').click();
          const said = page.locator('[data-id="place-said"]');
          await said.getByText(/^"Color War" is on .+ · .+\.$/).waitFor();
          await picture(page, `special-3-put-${key}`);

          // Built, with the special day in its place and Color War's name on it.
          await go(page, "generatedSchedule");
          await screen.locator('[data-id="generate"] button').click();
          await screen.locator("c-schedule-grid [data-cell]").first().waitFor();
          await screen.getByText("Color War").first().waitFor();
          assert.ok((await cells()).length > 10);
          // Its own schedule has nothing of the week's to look at: Build's mark is the week's alone.
          const mark = screen
            .getByRole("button", { name: /^Build, needs a look/ })
            .locator(".mark");
          await mark.waitFor();
          await screen.locator('[data-id="day-pills"] button').nth(1).click();
          await mark.waitFor({ state: "detached" });
          await screen.locator('[data-id="day-pills"] button').first().click();
          await mark.waitFor();
          await picture(page, `special-4-built-${key}`);

          const out = publishMenu(screen);
          // Published with it: taking it off is then a change to publish.
          await out.publish();
          const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
          await ask.or(out.published).first().waitFor();
          if (await ask.isVisible()) {
            await ask.locator('[data-id="yes"]').click();
          }
          await out.published.waitFor();
          await openDetails();
          await page.locator('[data-id="take-off"]').first().click();
          await said.getByText(/has its regular schedule again/).waitFor();
          await go(page, "generatedSchedule");
          await out.publish();
          await ask.waitFor();
          assert.match(await ask.innerText(), /Color War → the regular day/);
          await picture(page, `special-5-taken-off-${key}`);
        },
        { at: `try/${key}/` }
      ));
  }
});
