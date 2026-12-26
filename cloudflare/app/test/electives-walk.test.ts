/**
 * Electives in a real Chrome, in the medium made-up camp: a linked choice made, changed and deleted, and
 * the seats screen with the campers who chose: seated, locked, moved, finalized, downloaded, changed again,
 * cleared, and when the core never answers.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { EMPTY_PAGE, keepFirst, keptIn } from "./kept-in-tab.ts";
import { downloaded } from "./workbook.ts";

const DESK = { width: 1440, height: 900 };

const go = (page: Page, screen: string): Promise<void> =>
  page.locator(`c-menu [data-screen="${screen}"]`).click();
const id = (name: string): string => `[data-id="${name}"]:visible`;

async function buildTheWeek(page: Page): Promise<void> {
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"] button').click();
  await page.locator('[data-id="publish-menu"]:visible').waitFor();
  await page.waitForTimeout(900);
}

/** How many linked choices the tab keeps. */
const kept = async (page: Page): Promise<object[]> =>
  (await keptIn(page)).rows.flatMap(({ kind, row }) =>
    kind === "linkedChoices" && row !== null ? [row] : []
  );
async function keeps(page: Page, wanted: object[]): Promise<void> {
  const now = async (): Promise<object[]> =>
    (await kept(page)).map((row) => {
      const said = row as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(wanted[0] ?? {}).map((field) => [field, said[field]])
      );
    });
  for (
    let n = 0;
    JSON.stringify(await now()) !== JSON.stringify(wanted) && n < 60;
    n++
  ) {
    await page.waitForTimeout(100);
  }
  assert.deepEqual(await now(), wanted);
}

describe("electives, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  it("shows the campers and what they chose, once the week is built", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await go(page, "electiveSeats");
      await page.locator(id("no-run")).waitFor();
      await picture(page, "1-no-seats-yet");
      await buildTheWeek(page);
      await go(page, "electiveSeats");
      const offered = page.locator(id("by-offering"));
      await offered.waitFor();
      // Drama isn't confirmed, so nobody can sit there.
      assert.deepEqual(await offered.locator(".offer-name").allInnerTexts(), [
        "Archery",
        "Nature Walk",
        "Ropes Course"
      ]);
      await picture(page, "2-by-offering");
      await page.locator('[data-view="camper"]').click();
      const campers = page.locator(id("by-camper"));
      await campers.waitFor();
      assert.equal(await campers.locator(".camper-name").count(), 37);
      const words = await campers.innerText();
      for (const said of ["Acorns", "Pickle Moonbeam", "Kestrels"]) {
        assert.ok(words.includes(said), said);
      }
      await picture(page, "3-by-camper");
      await page.reload();
      await page.locator(id("by-offering")).waitFor();
    }));

  it("makes, changes and deletes a linked choice, and has it after a reload", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      await go(page, "electives");
      const list = page.locator('[data-screen="electives"]:visible');
      const details = page.locator(`c-elective-details ${id("details")}`);
      const open = async (): Promise<void> => {
        await list
          .locator('[data-row-key="row-of1"][data-id="details"]')
          .click();
        await details.waitFor();
      };
      await open();
      await details.locator(id("add-linked-choice")).click();
      const period = details.locator(id("period"));
      await period.first().waitFor();
      await picture(page, "4-new-linked-choice");
      // The one time the set sits.
      assert.equal(await period.count(), 1);
      await period.click();
      await keeps(page, [
        {
          name: "Archery",
          appliesTo: "All",
          periods: [{ weekday: "Wednesday", timeBlock: "b2" }]
        }
      ]);
      await details
        .getByRole("radio", { name: "Only these" })
        .check({ force: true });
      await details
        .getByRole("checkbox", { name: "Middle Camp" })
        .check({ force: true });
      await keeps(page, [{ appliesTo: "OnlyThese", divisions: ["div2"] }]);
      const name = details.locator(id("choice-name")).locator("input");
      await name.fill("All Bows");
      await name.press("Enter");
      await keeps(page, [{ name: "All Bows" }]);
      await picture(page, "5-linked-choice");

      await page.reload();
      await open();
      assert.equal(await name.inputValue(), "All Bows");
      await details.locator(id("delete-linked-choice")).click();
      const sure = page.getByRole("button", { name: "Delete All Bows" }).last();
      await sure.waitFor();
      await page
        .getByText("A sheet that names it then counts as Archery.")
        .first()
        .waitFor();
      await picture(page, "6-delete");
      await sure.click();
      await keeps(page, []);
    }));

  it("assigns the seats, locks and moves a camper, and has them after a reload", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      await go(page, "electiveSeats");
      const says = page.locator(id("status"));
      await page.locator(id("primary")).click();
      await says.getByText(/^\d+ of 37 placed\.$/).waitFor();
      await picture(page, "7-assigned");
      const cell = (offering: string): Locator =>
        page.locator(`tr[data-offering="${offering}"] button[data-cell]`);
      const people = page.locator(`${id("people")} .person`);
      // Nature Walk's ten seats are all taken in Lower Camp, and two campers are left without.
      await cell("of3").first().click();
      await people.first().waitFor();
      assert.equal(await people.count(), 10);
      await page
        .locator(`${id("counter")} button`)
        .first()
        .click();
      const problems = page.locator(id("problems"));
      await problems.waitFor();
      assert.ok((await problems.locator(".problem-row").count()) >= 2);
      await picture(page, "8-who-is-left");
      await page.keyboard.press("Escape");

      // The last division's Archery: one locked where they are, another moved to Nature Walk.
      await cell("of1").last().click();
      const first = people.first();
      const lock = first.locator(".lock-button");
      await lock.waitFor();
      await lock.click();
      await page
        .locator(`${id("people")} .lock-button[aria-pressed="true"]`)
        .waitFor();
      const before = await people.count();
      const mover = people.nth(before - 1);
      const name = await mover.locator(".person-name").innerText();
      await mover.locator("c-rail-pop.move button").first().click();
      await mover.getByRole("menuitem", { name: "Nature Walk" }).click();
      await says.getByText(`Moved ${name} to Nature Walk, locked.`).waitFor();
      assert.equal(await people.count(), before - 1);
      await cell("of3").last().click();
      const moved = page.locator(`${id("people")} .person`, { hasText: name });
      await moved.waitFor();
      assert.equal(
        await moved.locator(".lock-button").getAttribute("aria-pressed"),
        "true"
      );
      await picture(page, "9-moved-and-locked");

      await page.reload();
      await cell("of3").last().click();
      await moved.waitFor();
      await go(page, "roots");
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await page.waitForTimeout(900);
      await picture(page, "10-roots-seats");
    }));

  it("finalizes, downloads every list, starts a new version, and clears the season", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      await go(page, "electiveSeats");
      const says = page.locator(id("status"));
      const primary = page.locator(id("primary"));
      const state = page.locator(`${id("state")} button`).first();
      await primary.click();
      await says.getByText(/^\d+ of 37 placed\.$/).waitFor();
      await primary.click();
      await says.getByText(/^Finalized: Final/).waitFor();
      await picture(page, "12-final");

      const menu = page.locator(`${id("download")} button`).first();
      const book = async (which: string) => {
        await menu.click();
        const file = await downloaded(page, () =>
          page.locator(id(`download-${which}`)).click()
        );
        assert.match(file.name, /^Chugim.*\.xlsx$/);
        return file;
      };
      const rosters = await book("rosters");
      assert.ok(rosters.sheets.length >= 3);
      for (const one of ["Archery", "Nature Walk", "Ropes Course"]) {
        assert.ok(rosters.words.includes(one), one);
      }
      const { words: schedules } = await book("schedules");
      // Their group's whole week, with their elective in its place.
      for (const one of ["Pickle Moonbeam", "Lunch", "Archery"]) {
        assert.ok(schedules.includes(one), one);
      }
      for (const list of ["report", "campers"]) {
        assert.ok((await book(list)).words.includes("Pickle Moonbeam"), list);
      }

      await state.click();
      await page.locator(id("new-version")).click();
      await says.getByText(/^A new draft of these seats/).waitFor();
      await state.click();
      await page.locator(id("clear-open")).click();
      const why = page.locator(id("clear-why"));
      await why.waitFor();
      assert.match(await why.innerText(), /still being worked on/);
      await picture(page, "13-clear-waits");
      await page.locator(id("clear-cancel")).click();
      await primary.click();
      await says.getByText(/^\d+ of 37 placed\.$/).waitFor();
      await primary.click();
      await says.getByText(/^Finalized: Final/).waitFor();

      await menu.click();
      await page.locator(id("clear-open")).click();
      await page.locator(id("clear-table")).waitFor();
      await picture(page, "14-clear");
      await page.locator(id("clear-go")).click();
      await says.getByText(/^Cleared these seats/).waitFor();
      await picture(page, "15-cleared");
      await page.reload();
      await page.locator(id("no-run")).waitFor();
    }));

  /** A core that hears nothing while `deaf`, whatever it is asked, and a minute that is then three seconds. */
  const mayBeDeaf = (page: Page): Promise<unknown> =>
    page.addInitScript(() => {
      const isDeaf = (): boolean =>
        (globalThis as { deaf?: boolean }).deaf === true;
      globalThis.Worker = class extends Worker {
        override postMessage(message: unknown): void {
          if (!isDeaf()) {
            super.postMessage(message);
          }
        }
      };
      const wait = globalThis.setTimeout.bind(globalThis);
      Object.assign(globalThis, {
        setTimeout: (then: () => void, ms?: number) =>
          wait(then, ms === 60_000 && isDeaf() ? 3_000 : ms)
      });
    });
  const deaf = (page: Page, isSo: boolean): Promise<void> =>
    page.evaluate((now) => {
      Object.assign(globalThis, { deaf: now });
    }, isSo);
  /** The cells of the week on Generated Schedule's card, none while it is only an outline. */
  const drawn = (page: Page): Locator =>
    page.locator(
      'c-roots [data-card="generatedSchedule"] c-roots-glimpse rect:not([class*="s400"])'
    );
  /** Roots' card, as its picture says it. */
  const cardSays = (page: Page, card: string): Locator =>
    page.locator(`c-roots [data-card="${card}"] c-roots-glimpse text`);

  it("gives up on a core that never answers, says so, and does it all at the next press", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await buildTheWeek(page);
        await go(page, "electiveSeats");
        const assign = page.locator(id("primary"));
        const said = page.locator(id("error"));
        const says = page.locator(id("status"));
        await assign.waitFor();
        await deaf(page, true);
        await assign.click();
        assert.equal(await assign.isDisabled(), true);
        await said.waitFor();
        assert.match(await said.innerText(), /^Seats weren't assigned\./);
        assert.equal(await assign.isDisabled(), false);
        await picture(page, "11-the-core-never-answered");
        await deaf(page, false);
        await assign.click();
        await says.getByText(/^\d+ of 37 placed\.$/).waitFor();

        // A lock by hand, which is also the core's to check.
        const cell = page
          .locator('tr[data-offering="of1"] button[data-cell]')
          .last();
        await cell.click();
        const lock = page.locator(`${id("people")} .lock-button`).first();
        await lock.waitFor();
        await deaf(page, true);
        await lock.click();
        await said.waitFor();
        assert.doesNotMatch(await said.innerText(), /can't tell whether/);
        await picture(page, "16-a-lock-not-kept");
        assert.equal(await lock.getAttribute("aria-pressed"), "false");
        // Roots: the schedules at once, and only the seats unread.
        await go(page, "roots");
        await cardSays(page, "electiveSeats")
          .getByText("Couldn't be read")
          .waitFor();
        // Heard as well as drawn.
        assert.equal(
          await page
            .locator('c-roots [data-card="electiveSeats"]')
            .getAttribute("aria-label"),
          "Elective seats. Couldn't be read."
        );
        assert.ok((await drawn(page).count()) > 5, "the schedule isn't drawn");
        await page.waitForTimeout(900);
        await picture(page, "17-roots-seats-unread");
        await deaf(page, false);
        await go(page, "electiveSeats");
        await cell.click();
        await lock.click();
        await page
          .locator(`${id("people")} .lock-button[aria-pressed="true"]`)
          .waitFor();
        await go(page, "roots");
        await cardSays(page, "electiveSeats").getByText("Archery").waitFor();
      },
      {
        // Its support code, said for whoever helps the camp.
        allowed: [/: not shown to the director /, /: not kept in this camp/],
        start: mayBeDeaf
      }
    ));

  it("draws Roots' schedules while the core is still coming, and its seats once it is there", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      const held = Promise.withResolvers<undefined>();
      await page.route("**/engine.wasm", async (route) => {
        await held.promise;
        await route.continue();
      });
      await page.reload();
      await go(page, "roots");
      await drawn(page).nth(5).waitFor();
      assert.equal(await cardSays(page, "electiveSeats").count(), 0);
      held.resolve(undefined);
      await cardSays(page, "electiveSeats").getByText("Archery").waitFor();
    }));

  it("marks a linked choice's periods as guessed, and Looks right takes the mark off", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      await go(page, "electives");
      const list = page.locator('[data-screen="electives"]:visible');
      const details = page.locator(`c-elective-details ${id("details")}`);
      const open = async (): Promise<void> => {
        await list
          .locator('[data-row-key="row-of1"][data-id="details"]')
          .click();
        await details.waitFor();
      };
      await open();
      await details.locator(id("add-linked-choice")).click();
      await details.locator(id("period")).first().click();
      await keeps(page, [{ name: "Archery" }]);
      // What an import would have guessed about that choice's periods.
      const recordId = ((await kept(page)) as { id: string }[])[0]?.id ?? "";
      const rows = (await keptIn(page)).rows;
      const here = page.url();
      const guessed = {
        kind: "learned",
        id: "learned-00000001",
        row: {
          id: "learned-00000001",
          question: `guessed|old|x|x|x|periods|${recordId}`,
          answer: "x",
          shape: null,
          fromSuggestion: false,
          fromLearned: false,
          guess: `${recordId}|periods`,
          savedAt: "2026-07-03T12:01:00.000Z",
          answeredOn: "2026-07-03",
          byYou: true,
          byName: null,
          inBin: false
        }
      };
      await keepFirst(page, new URL(`/${EMPTY_PAGE}`, here).href, [
        ...rows,
        guessed
      ]);
      // A reload stays on its screen: the Electives list, as it was left.
      await page.goto(here);
      await list
        .locator('[data-row-key="row-of1"][data-id="details"]')
        .waitFor();
      await open();
      const mark = details.locator('[data-id="periods-guess"]');
      await mark.waitFor();
      await picture(page, "18-periods-guessed");
      await mark.locator('[data-id="guess-mark"]').click();
      await mark.locator('[data-id="looks-right"]').click();
      await mark.waitFor({ state: "detached" });
      await page.reload();
      await open();
      await details.locator(id("period")).first().waitFor();
      assert.equal(await mark.count(), 0, "the mark stays off");
    }));
});
