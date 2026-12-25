/**
 * Electives in a real Chrome, in the medium made-up camp: a linked choice made, changed and deleted, and
 * the seats screen with the campers who chose.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";

const DESK = { width: 1440, height: 900 };

const go = (page: Page, screen: string): Promise<void> =>
  page.locator(`c-menu [data-screen="${screen}"]`).click();
const id = (name: string): string => `[data-id="${name}"]:visible`;

async function buildTheWeek(page: Page): Promise<void> {
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"] button').click();
  await page.locator('[data-id="publish"]:visible').waitFor();
  await page.waitForTimeout(900);
}

/** How many linked choices the tab keeps. */
const kept = (page: Page): Promise<object[]> =>
  page.evaluate(() => {
    const key = Object.keys(sessionStorage).find((one) =>
      one.startsWith("app-kept")
    );
    const { rows } = JSON.parse(
      (key === undefined ? null : sessionStorage.getItem(key)) ?? '{"rows":[]}'
    ) as { rows: { kind: string; row: object | null }[] };
    return rows.flatMap(({ kind, row }) =>
      kind === "linkedChoices" && row !== null ? [row] : []
    );
  });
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
      await page.evaluate((record: string) => {
        const key = Object.keys(sessionStorage).find((one) =>
          one.startsWith("app-kept")
        );
        const held = JSON.parse(sessionStorage.getItem(key ?? "") ?? "{}") as {
          rows: object[];
        };
        const id = "learned-00000001";
        held.rows.push({
          kind: "learned",
          id,
          row: {
            id,
            question: `guessed|old|x|x|x|periods|${record}`,
            answer: "x",
            shape: null,
            fromSuggestion: false,
            fromLearned: false,
            guess: `${record}|periods`,
            savedAt: "2026-07-03T12:01:00.000Z",
            answeredOn: "2026-07-03",
            byYou: true,
            byName: null,
            inBin: false
          }
        });
        sessionStorage.setItem(key ?? "", JSON.stringify(held));
      }, recordId);
      await page.reload();
      await open();
      const mark = details.locator('[data-id="periods-guess"]');
      await mark.waitFor();
      await picture(page, "7-periods-guessed");
      await mark.locator('[data-id="guess-mark"]').click();
      await mark.locator('[data-id="looks-right"]').click();
      await mark.waitFor({ state: "detached" });
      await page.reload();
      await open();
      await details.locator(id("period")).first().waitFor();
      assert.equal(await mark.count(), 0, "the mark stays off");
    }));
});
