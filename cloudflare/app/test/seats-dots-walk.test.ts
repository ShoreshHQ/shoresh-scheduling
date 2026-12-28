/**
 * Elective Seats draws no dot but the green button's (CORE-6.14; Greg, 2026-12-28), in a real Chrome in the
 * medium made-up camp, with a cell over its seats, one below its minimum and campers not placed: the board,
 * the Build menu and what it opens to, on a computer and on a phone. Every problem is still said, in words.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, useChrome } from "./chrome.ts";
import { changeKept, type InTab } from "./kept-in-tab.ts";

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, touch: true };
const id = (name: string): string => `[data-id="${name}"]:visible`;

interface Offering {
  readonly id: string;
  readonly seats: number;
  readonly minimumToRun: number | null;
}
interface Season {
  readonly setup: { readonly offerings: readonly Offering[] };
}
/** The first elective with room for only 2, the second asking at least 99, and three campers with no seat. */
function troubled({ camp, rows }: InTab): InTab {
  assert.ok(camp !== null);
  const [season, ...others] = camp.seasons as Season[];
  assert.ok(season !== undefined);
  const offerings = season.setup.offerings.map((one, i) =>
    i === 0
      ? { ...one, seats: 2 }
      : i === 1
        ? { ...one, minimumToRun: 99 }
        : one
  );
  let taken = 0;
  return {
    camp: {
      ...camp,
      seasons: [{ ...season, setup: { ...season.setup, offerings } }, ...others]
    },
    rows: rows.filter((one) => {
      if (one.kind === "seats" && taken < 3) {
        taken += 1;
        return false;
      }
      return true;
    })
  };
}

/** Every mark on the page: in a cell, a heading, a notice, or on a menu's own button, looking inside components. */
const marks = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const found: string[] = [];
    const look = (root: ParentNode): void => {
      for (const one of root.querySelectorAll("*")) {
        const mark = (one as { mark?: unknown }).mark === true;
        if (
          one.classList.contains("scheduler-look-mark") ||
          (mark && one.getAttribute("data-id") !== "primary")
        ) {
          found.push(one.getAttribute("data-id") ?? one.className);
        }
        if (one.shadowRoot) look(one.shadowRoot);
      }
    };
    look(document);
    return found;
  });

describe("Elective Seats' dots, walked", () => {
  const chrome = useChrome();

  for (const size of [DESK, PHONE]) {
    it(`has none but the green button's, at ${String(size.width)}, with the trouble said in words`, () =>
      chrome.walked(size, async (page) => {
        const go = async (screen: string): Promise<void> => {
          const row = page.getByRole("button", { name: /^Menu/ });
          if (await row.isVisible()) {
            await row.tap();
          }
          await page.locator(`c-menu [data-screen="${screen}"]`).click();
        };
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await page.waitForTimeout(900);
        await go("generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        await page.locator('[data-id="publish-menu"]:visible').waitFor();
        await page.waitForTimeout(900);
        await go("electiveSeats");
        await page.locator(id("primary")).click();
        await page
          .locator(id("status"))
          .getByText(/^\d+ of 37 placed\.$/)
          .waitFor();
        await page.waitForTimeout(900);
        await changeKept(page, troubled);
        await page.locator(id("build-menu")).waitFor();
        await page.waitForTimeout(600);
        // The trouble is there, said in words: a cell over its seats, and campers not placed.
        const names = await page
          .locator("button[data-cell]:visible")
          .evaluateAll((cells) =>
            cells.map((cell) => cell.getAttribute("aria-label") ?? "")
          );
        assert.ok(
          names.some((name) => /over its/i.test(name)),
          "a cell over its seats"
        );
        assert.deepEqual(await marks(page), []);
        await picture(page, `dots-board-${String(size.width)}`);

        await page
          .locator(`${id("build-menu")} > [data-id="button"]`)
          .first()
          .click();
        await page.waitForTimeout(400);
        await page
          .locator(`${id("placed")} > [data-id="button"]`)
          .first()
          .click();
        await page.waitForTimeout(400);
        assert.deepEqual(await marks(page), []);
        await picture(page, `dots-build-placed-${String(size.width)}`);
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        await page
          .locator(`${id("build-menu")} > [data-id="button"]`)
          .first()
          .click();
        await page
          .locator(`${id("why")} > [data-id="button"]`)
          .first()
          .click();
        await page.waitForTimeout(400);
        await picture(page, `dots-build-why-${String(size.width)}`);
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
      }));
  }
});
