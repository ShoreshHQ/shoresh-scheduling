/**
 * One week against another and against setup in a real Chrome: a week applied to the next, a schedule
 * started from another week, a week updated to match setup, and a line said to be fine.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { go, twoOf, weekOn } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };

const generated = async (page: Page) => {
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"] button').click();
  const week = weekOn(page, "generated-schedule");
  await week.cells.first().waitFor();
  await page.waitForTimeout(1200);
  return week;
};

describe("a week, another week and setup, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  /** One that is no rain plan and in no elective set, so setup lets it be deleted. */
  for (const [key, gone] of [
    ["small", "Dance"],
    ["medium", "Swim"]
  ] as const) {
    const walked = (walk: (page: Page) => Promise<void>) => (): Promise<void> =>
      chrome.walked(
        DESK,
        async (page) => {
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          await walk(page);
        },
        { at: `try/${key}/` }
      );

    it(
      `repeats a week of the ${key} camp on the next, and starts one from it`,
      walked(async (page) => {
        await go(page, "weeks");
        const weeks = page.locator('[data-screen="weeks"]');
        const field = (name: string) =>
          weeks.locator(`[data-field^="${name}"] input`);
        await field("Name").first().waitFor();
        for (const name of ["StartDate", "EndDate"]) {
          const next = new Date(await field(name).first().inputValue());
          next.setUTCDate(next.getUTCDate() + 7);
          await field(name).last().fill(next.toISOString().slice(0, 10));
        }
        await field("Name").last().fill("Another one");
        await picture(page, `29-${key}-weeks`);
        await field("Name").last().press("Enter");
        await page
          .getByRole("button", { name: "Delete Another one" })
          .waitFor({ state: "attached" });
        await picture(page, `30-${key}-weeks`);
        const week = await generated(page);
        const { one } = twoOf(await week.all());
        await week.type(one, gone);
        await week.shows(await week.all(), { [one]: `${gone}*` });
        await week.within.locator('[data-id="versions-button"]').click();
        await week.within.locator('[data-id="apply-weeks"]').click();
        const box = page.locator('[data-id="apply"]:visible');
        await box.waitFor();
        await page.waitForTimeout(1200);
        await picture(page, `31-${key}-apply-preview`);
        assert.match(
          await box.locator(".week").first().innerText(),
          /Another one/
        );
        await box.locator('[data-id="yes"]').click();
        await box.locator('[data-id="close"]').waitFor();
        assert.match(await box.innerText(), /\d+ cells changed/);
        await picture(page, `32-${key}-applied`);
        await box.locator('[data-id="close"]').click();
        const first = await week.all();
        const next = '[data-id="week"] [data-id="next"]';
        await week.within.locator(next).click();
        await page.waitForTimeout(1500);
        // All that could go there is there, and locked: only a set time stands in its way.
        const second = await week.all();
        const column = Object.keys(first).filter((at) => at.startsWith("0-"));
        for (const at of column) {
          const name = (first[at] ?? "").replace("*", "");
          assert.match(
            second[at] ?? "",
            new RegExp(`^(${name}\\*|Lunch|Flag Raising)$`)
          );
        }
        assert.ok(column.some((at) => second[at]?.endsWith("*")));
        await picture(page, `39-${key}-next-week`);

        await go(page, "manualBuild");
        const manual = weekOn(page, "manual-build");
        const begin = manual.within.locator('[data-id="start-week"] button');
        await begin.waitFor();
        await begin.click();
        await manual.cells.first().waitFor();
        await page.waitForTimeout(1200);
        const blank = await manual.all();
        // Not the first: the next week has Flag Raising there.
        const [, cell = ""] = column.filter((at) => blank[at] === "Open");
        await manual.type(cell, gone);
        await manual.shows(blank, { [cell]: gone });
        await manual.within.locator(next).click();
        await page.waitForTimeout(800);
        await manual.within.locator('[data-id="start-from"] button').click();
        await manual.within
          .locator("lightning-menu-item", { hasText: "Week 1" })
          .click();
        await manual.cells.first().waitFor();
        await page.waitForTimeout(1200);
        assert.equal((await manual.all())[cell], gone);
        await picture(page, `39-${key}-started-from-another-week`);
      })
    );

    it(
      `updates a week of the ${key} camp to match setup, one change and then all`,
      walked(async (page) => {
        const week = await generated(page);
        const built = await week.all();
        const { one } = twoOf(built);
        await week.type(one, gone);
        await week.shows(built, { [one]: `${gone}*` });
        await go(page, "activities");
        await page
          .locator('[data-screen="activities"] lightning-input input')
          .first()
          .waitFor();
        await page
          .getByRole("button", { name: `Delete ${gone}` })
          .first()
          .click({ force: true });
        await page.waitForTimeout(600);
        await picture(page, `33-${key}-delete`);
        await page
          .locator("dialog, [role=dialog], [role=alertdialog]")
          .getByRole("button", { name: `Delete ${gone}` })
          .click();
        await page.waitForTimeout(800);
        await go(page, "generatedSchedule");
        await page.waitForTimeout(1500);
        await picture(page, `34-${key}-dots`);
        await page.locator('[data-id="menu-update-to-match"]').click();
        const box = page.locator('[data-id="setup-match"] [data-id="change"]');
        await box.first().waitFor();
        await picture(page, `35-${key}-update-to-match`);
        const count = await box.count();
        assert.ok(count > 2);
        assert.match(
          await box.first().innerText(),
          new RegExp(`${gone} \\(Locked\\) → Open\\s+Deleted from setup`)
        );
        await box.first().locator('[data-id="update-one"]').click();
        for (let n = 0; (await box.count()) !== count - 1; n++) {
          assert.ok(n < 50, "the first change was never made");
          await page.waitForTimeout(100);
        }
        const after = await week.all();
        assert.equal(after[one], "Open");
        await page
          .locator('[data-id="setup-match"] [data-id="update-all"]')
          .click();
        await box.first().waitFor({ state: "detached" });
        await page.waitForTimeout(800);
        assert.ok(!Object.values(await week.all()).includes(gone));
        // Kept once, as it was before the first of them.
        await week.within.locator('[data-id="versions-button"]').click();
        assert.deepEqual(
          await week.within.locator(".version-name").allInnerTexts(),
          ["Before Update to match setup"]
        );
        await picture(page, `36-${key}-updated`);
      })
    );

    it(
      `takes a line of the ${key} camp's week as fine`,
      walked(async (page) => {
        const week = await generated(page);
        await week.within
          .locator('[data-id="counter"] [data-id="button"]')
          .click();
        await page.waitForTimeout(500);
        await picture(page, `37-${key}-lines`);
      })
    );
  }
});
