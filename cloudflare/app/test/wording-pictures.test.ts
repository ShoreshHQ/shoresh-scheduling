/**
 * Three screens whose words follow the one wording rule, at a desk's width and a phone's: Generated
 * Schedule before and while built (its Build menu open) and Camp Setup's season menu. Each ends with
 * the walks' own wording check (chrome.ts), so a heading, button, tab or menu item that breaks the
 * rule on these screens fails here by name; the pictures are kept with PICTURES=<folder>.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome, type Size } from "./chrome.ts";
import { namesOnPage } from "./wording-check.ts";

const DESK: Size = { width: 1440, height: 900 };
const PHONE: Size = { width: 390, height: 844, touch: true };
const BUILT_CELL = "c-schedule-grid [data-cell]";

describe("the wording rule on three screens", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  for (const [name, size] of [
    ["1440", DESK],
    ["390", PHONE]
  ] as const) {
    it(`Generated Schedule, its Build menu and Camp Setup's season menu, at ${name}`, () =>
      chrome.walked(size, async (page) => {
        const press = (what: ReturnType<Page["locator"]>) =>
          size.touch === true ? what.tap() : what.click();
        const toScreen = async (screen: string): Promise<void> => {
          const row = page.getByRole("button", { name: /^Menu/i });
          if (await row.isVisible()) {
            await press(row);
          }
          await press(page.locator(`c-menu [data-screen="${screen}"]`));
        };
        await page.locator('c-roots [data-card="weeks"]').waitFor();

        await toScreen("generatedSchedule");
        await page.locator('[data-id="generate"]').waitFor();
        await page.waitForTimeout(600);
        await picture(page, `wording-${name}-1-generated-schedule`);
        assert.ok(
          (await namesOnPage(page)).some(
            ({ name: shown }) => shown === "Generate a Schedule"
          )
        );

        await press(page.locator('[data-id="generate"]'));
        await page.locator(BUILT_CELL).first().waitFor();
        await page.waitForTimeout(1500);
        await press(
          page.locator('[data-id="build-menu"] [data-id="button"]').first()
        );
        await page.locator('[data-id="build-TryAnother"]').waitFor();
        await page.waitForTimeout(300);
        await picture(page, `wording-${name}-2-build-menu`);
        const shown = (await namesOnPage(page)).map(({ name: one }) => one);
        for (const word of [
          "Try Another",
          "Fill the Open Cells",
          "Start Over"
        ]) {
          assert.ok(shown.includes(word), `${word} is in the Build menu`);
        }
        await page.keyboard.press("Escape");

        const season = page.locator('[data-id="season-menu"]');
        if (!(await season.isVisible())) {
          await press(page.getByRole("button", { name: /^Menu/i }));
        }
        await press(season);
        await page.locator('[data-id="new-season"]').waitFor();
        await page.waitForTimeout(300);
        await picture(page, `wording-${name}-3-season-menu`);
        assert.ok(
          (await namesOnPage(page)).some(
            ({ name: one }) => one === "Season Actions"
          )
        );
      }));
  }
});
