/**
 * A season with two programs in a real Chrome, at a desk and on a phone: each program's week built,
 * changed by hand, repeated and published, with only its own bunks and time blocks on every screen, and
 * kept out of the dock the Teens fill on Mondays (camps/two-programs.ts).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome, type Size } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

const SIZES: readonly (readonly [string, Size])[] = [
  ["1440", { width: 1440, height: 900 }],
  ["390", { width: 390, height: 844, touch: true }]
];
/** What is at the Lake Dock. */
const AT_THE_DOCK = /^(Swim|Canoeing)\*?$/;
/** Acorns' swim in Period 2 on Monday comes locked with the camp, so it stays (LOCK-4.3). */
const ACORNS = "0-1";
const BADGERS = "1-1";

type Cells = Readonly<Record<string, string>>;
const inPlace = (cells: Cells, at: 0 | 1): number =>
  new Set(Object.keys(cells).map((key) => key.split("-")[at])).size;

describe("a season with two programs, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  for (const [name, size] of SIZES) {
    const walked = (walk: (page: Page) => Promise<void>) => (): Promise<void> =>
      chrome.walked(
        size,
        async (page) => {
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          await walk(page);
        },
        { at: "try/two-programs/" }
      );
    /** The screen with this program's week chosen. */
    const showing = async (page: Page, screen: string, program: string) => {
      const week = weekOn(page, screen);
      const picker = week.within.locator('[data-id="program"]').first();
      await picker.waitFor();
      if (!(await picker.innerText()).includes(program)) {
        await picker.locator('[data-id="choose"] button').first().click();
        await picker
          .locator("[role=menuitemradio]", { hasText: program })
          .click();
      }
      await page.waitForTimeout(800);
      return week;
    };
    const settled = async (
      page: Page,
      week: ReturnType<typeof weekOn>
    ): Promise<Cells> => {
      await week.cells.first().waitFor();
      await page.waitForTimeout(1200);
      return week.all();
    };
    const generated = async (page: Page, program: string) => {
      await go(page, "generatedSchedule");
      const week = await showing(page, "generated-schedule", program);
      await week.within.locator('[data-id="generate"] button').click();
      return { week, cells: await settled(page, week) };
    };
    const publish = async (
      page: Page,
      week: ReturnType<typeof weekOn>
    ): Promise<void> => {
      const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
      const published = week.within.locator('[data-id="published-menu"]');
      await week.within.locator('[data-id="publish"]').click();
      await ask.or(published).first().waitFor();
      if (await ask.isVisible()) {
        await ask.locator('[data-id="yes"]').click();
      }
      await published.waitFor();
    };

    it(
      `Generated Schedule at ${name}: built around the Teens, changed by hand, repeated, published`,
      walked(async (page) => {
        const { week, cells } = await generated(page, "Day Camp");
        assert.equal(inPlace(cells, 1), 6);
        assert.match(cells[ACORNS] ?? "", AT_THE_DOCK);
        const beside = Object.entries(cells).filter(
          ([key, cell]) =>
            key !== ACORNS && /-[01]$/.test(key) && AT_THE_DOCK.test(cell)
        );
        assert.deepEqual(beside, []);
        // What a person chose is shown to them, and why.
        assert.match(
          (await week.at(ACORNS).getAttribute("title")) ?? "",
          /Lake Dock.*in use by Teen Swim/s
        );
        await picture(page, `two-1-built-${name}`);
        await week.type(BADGERS, "Swim");
        await week.shows(cells, { [BADGERS]: "Swim*" });
        assert.match(
          (await week.at(BADGERS).getAttribute("title")) ?? "",
          /in use by Teen Swim/
        );
        await picture(page, `two-2-by-hand-${name}`);

        const main = await week.all();
        const teens = await generated(page, "Teens");
        assert.deepEqual(
          [inPlace(teens.cells, 0), inPlace(teens.cells, 1)],
          [3, 2]
        );
        for (const at of ["0-0", "1-0", "2-0"]) {
          assert.equal(teens.cells[at], "Teen Swim");
        }
        await picture(page, `two-3-teens-${name}`);
        await publish(page, teens.week);
        await showing(page, "generated-schedule", "Day Camp");
        assert.deepEqual(await settled(page, week), main);

        await week.within.locator('[data-id="versions-button"]').click();
        await week.within.locator('[data-id="apply-weeks"]').click();
        const box = page.locator('[data-id="apply"]:visible');
        await box.locator('[data-id="yes"]').click();
        await box.locator('[data-id="close"]').waitFor();
        assert.match(await box.innerText(), /\d+ cells changed/);
        await box.locator('[data-id="close"]').click();
        await publish(page, week);
        await week.within.locator('[data-id="week"] [data-id="next"]').click();
        await page.waitForTimeout(1500);
        const next = await week.all();
        assert.equal(next[BADGERS], "Swim*");
        assert.deepEqual(Object.keys(next), Object.keys(main));
        await picture(page, `two-4-next-week-${name}`);

        await go(page, "schedules");
        const schedules = await showing(page, "schedules", "Teens");
        await schedules.within.getByText("Teen 1").first().waitFor();
        assert.equal(await schedules.within.getByText("Acorns").count(), 0);
        await picture(page, `two-5-schedules-${name}`);
      })
    );

    it(
      `Manual Build at ${name}: each program's own week, and the Teens' swim said beside it`,
      walked(async (page) => {
        for (const [program, blocks] of [
          ["Teens", 2],
          ["Day Camp", 6]
        ] as const) {
          await go(page, "manualBuild");
          const week = await showing(page, "manual-build", program);
          await week.within.locator('[data-id="start-week"] button').click();
          const cells = await settled(page, week);
          assert.equal(inPlace(cells, 1), blocks);
          if (program === "Day Camp") {
            await week.type(BADGERS, "Swim");
            await week.shows(cells, { [BADGERS]: "Swim" });
            assert.match(
              (await week.at(BADGERS).getAttribute("title")) ?? "",
              /in use by Teen Swim/
            );
          }
          await picture(
            page,
            `two-6-manual-${program === "Teens" ? "teens" : "main"}-${name}`
          );
        }
      })
    );
  }
});
