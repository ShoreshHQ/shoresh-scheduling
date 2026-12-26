/** The two camps a visitor opens, the size of real ones, walked: chosen, built, rained on, published. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BUILT } from "../build.ts";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, touch: true };

describe("the camps of a real size, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome(BUILT);
  });
  after(() => chrome.stop());

  for (const [key, name, bunks] of [
    ["small", "Small Camp", 11],
    ["medium", "Medium Camp", 22]
  ] as const) {
    it(`the ${name}: chosen, a week built, a rainy day, published, there after a reload`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await page.getByRole("link", { name }).click();
          await page.waitForURL(`**/try/${key}/`);
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          await picture(page, `real-1-${key}-roots`);
          await go(page, "generatedSchedule");
          await page.locator('[data-id="generate"] button').click();
          const week = weekOn(page, "generated-schedule");
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          await picture(page, `real-2-${key}-week`);
          const built = await week.all();
          const heads = new Set(
            Object.keys(built).map((at) => at.split("-")[0])
          );
          assert.equal(heads.size, bunks);
          const open = Object.values(built).filter((one) => one === "Open");
          assert.ok(open.length <= 3, `${String(open.length)} open`);

          await week.choose("build-menu", '[data-id="rainy-day"]');
          await week.within
            .locator('[data-id="build-menu"] [data-id^="rainy-day-"]')
            .first()
            .click();
          // Room indoors for all of it: none is said to be full.
          await week.within
            .locator('[data-id="tool-notice"]', {
              hasText: /^Rainy Monday: \d+ switched to rain plans\W*Undo$/
            })
            .waitFor();
          await page.waitForTimeout(800);
          const wet = await week.all();
          assert.notDeepEqual(wet, built);
          await picture(page, `real-3-${key}-rainy-day`);

          const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
          const { published } = week.out;
          await week.out.publish();
          await ask.or(published).first().waitFor();
          if (await ask.isVisible()) {
            await ask.locator('[data-id="yes"]').click();
          }
          await published.waitFor();
          await page.reload();
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          assert.deepEqual(await week.all(), wet);
          await published.waitFor();
        },
        { at: "try/" }
      ));
  }
});

/** What each camp holds for a visitor to meet: a trip in Week 1, and Color War on its day in a later week. */
const MEETS = [
  {
    key: "small",
    name: "Small Camp",
    // The trip's day, by its place among the week's days.
    trip: { name: "Farm Trip", day: 2 },
    wars: [{ name: "Color War", week: 6, day: 2 }]
  },
  {
    key: "medium",
    name: "Medium Camp",
    trip: { name: "Farm Trip", day: 2 },
    wars: [
      { name: "Color War Break", week: 6, day: 4 },
      { name: "Color War Finale", week: 7, day: 4 }
    ]
  }
] as const;

describe("the camps' trips and Color War, met by a visitor", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome(BUILT);
  });
  after(() => chrome.stop());

  for (const { key, name, trip, wars } of MEETS) {
    for (const [size, wide] of [
      [DESK, 1440],
      [PHONE, 390]
    ] as const) {
      it(`the ${name} at ${String(wide)}: Generate on Week 1 keeps its ${trip.name}, and Color War is on its day`, () =>
        chrome.walked(
          size,
          async (page) => {
            await page.getByRole("link", { name }).click();
            await page.waitForURL(`**/try/${key}/`);
            // A narrow page keeps its menu closed to one row.
            if (size.width < 500) {
              await page.locator("button.menu-row").click();
            }
            await go(page, "generatedSchedule");
            const week = weekOn(page, "generated-schedule");
            const days = week.within.locator('[data-id="day-pills"] button');
            const day = async (at: number): Promise<void> => {
              if (size.width < 500) {
                // A narrow page picks the day from a menu in the bar.
                await week.within
                  .locator('[data-id="day-picker"] [data-id="button"]')
                  .click();
                await week.within
                  .locator('[data-id="day-picker"] [role="menuitemradio"]')
                  .nth(at)
                  .click();
              } else {
                await days.nth(at).click();
              }
              await page.waitForTimeout(500);
            };
            /** What the day shows of it, one entry for a cell. */
            const names = async (): Promise<string[]> =>
              Object.values(await week.all()).map((one) =>
                one.replace("*", "")
              );

            await week.within.locator('[data-id="generate"] button').waitFor();
            await picture(page, `trips-1-${key}-${String(wide)}-before`);

            await week.within.locator('[data-id="generate"] button').click();
            await week.cells.first().waitFor();
            await page.waitForTimeout(1200);
            await picture(page, `trips-2a-${key}-${String(wide)}-built`);
            await day(trip.day);
            const kept = (await names()).filter((one) => one === trip.name);
            await picture(page, `trips-2-${key}-${String(wide)}-generated`);
            // One block over its bunks and periods.
            assert.equal(kept.length, 1);
            // Built round it, Open nowhere on its day.
            assert.ok(
              (await names()).filter((one) => one === "Open").length <= 1
            );
            await picture(page, `trips-2-${key}-${String(wide)}-generated`);
            // The other days of the week have no trip.
            await day(0);
            assert.ok(!(await names()).includes(trip.name));

            for (const war of wars) {
              await week.week(war.week);
              await week.within
                .locator('[data-id="generate"] button')
                .waitFor();
              await week.within.locator('[data-id="generate"] button').click();
              await week.cells.first().waitFor();
              await page.waitForTimeout(1200);
              await day(war.day);
              // Its own schedule is on the day: the opening every war day starts with.
              await week.within
                .getByText("Color War Opening")
                .first()
                .waitFor();
              assert.ok((await names()).includes("Color War Opening"));
              await picture(
                page,
                `trips-3-${key}-${String(wide)}-${war.name.replaceAll(" ", "-").toLowerCase()}`
              );
              // Rainy Day offers the week's other four days and not Color War's, a day it replaces.
              await week.choose("build-menu", '[data-id="rainy-day"]');
              const rainy = week.within.locator(
                '[data-id="build-menu"] [data-id^="rainy-day-"]'
              );
              await rainy.first().waitFor();
              assert.equal(await rainy.count(), 4);
              await picture(
                page,
                `trips-5-${key}-${String(wide)}-${war.name.replaceAll(" ", "-").toLowerCase()}-rainy-day`
              );
              await page.keyboard.press("Escape");
            }
          },
          { at: "try/" }
        ));
    }
  }
});
