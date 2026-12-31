/** The week screens, Settings and the dialogs at a desk's width and the narrowest, and whether they fit (fit-walk.ts). */
import { it } from "node:test";
import {
  LEARNED,
  LEARNED_ROWS,
  fitWalk,
  generate,
  generated,
  shot,
  to
} from "./fit-walk.ts";
import { twoOf, weekOn } from "./week-screens.ts";

fitWalk("week", ({ w, at, walk }) => {
  it(`roots, ${w}`, () =>
    walk(async (page) => {
      await page.waitForTimeout(2500);
      await shot(page, at("roots"), [
        { has: 'c-roots [data-card="weeks"]:visible' }
      ]);
    }));

  it(`settings, ${w}`, () =>
    walk(
      async (page) => {
        await to(page, "learned");
        const all = page.locator('[data-screen="learned"]:visible').last();
        await page.getByRole("button", { name: "Getting started" }).click();
        await shot(
          page,
          at("settings-getting-started"),
          ["items", { has: '[data-screen="learned"]:visible c-learned' }],
          all
        );
      },
      { allowed: LEARNED }
    ));

  it(`settings with what was learned, ${w}`, () =>
    walk(
      async (page) => {
        await to(page, "learned");
        await page
          .locator(
            '[data-screen="learned"]:visible c-learned [data-id="lines"] > li'
          )
          .first()
          .waitFor();
        await shot(
          page,
          at("settings-learned"),
          [
            "items",
            {
              has: '[data-screen="learned"]:visible c-learned [data-id="lines"] > li'
            }
          ],
          page.locator('[data-screen="learned"]:visible').last()
        );
      },
      {
        allowed: LEARNED,
        start: (page) =>
          page.addInitScript((kept) => {
            const key = "app-kept ../camps/medium.json";
            if (sessionStorage.getItem(key) === null) {
              sessionStorage.setItem(
                key,
                JSON.stringify({ camp: null, rows: kept })
              );
            }
          }, LEARNED_ROWS)
      }
    ));

  it(`generated schedule: start, built, Build, Versions, typing, ${w}`, () =>
    walk(async (page) => {
      await generated(page);
      await shot(page, at("gs-start"), [
        "items",
        { has: '[data-id="generate"]:visible' }
      ]);
      const week = await generate(page);
      await shot(page, at("gs-built"), [
        "bar",
        "items",
        { has: 'c-generated-schedule [data-id="rail"]:visible' }
      ]);
      await week.within
        .locator('[data-id="build-menu"] [data-id="button"]')
        .first()
        .click();
      await shot(page, at("gs-build-menu"), [
        "bar",
        { has: 'c-generated-schedule [data-id="rail"]:visible' }
      ]);
      await page.keyboard.press("Escape");
      await week.out.versions();
      await shot(page, at("gs-versions"), [
        "foot",
        "items",
        { has: 'c-generated-schedule [data-id="rail"]:visible' }
      ]);
      await page.keyboard.press("Escape");
      const { one } = twoOf(await week.all());
      await week.at(one).focus();
      await page.keyboard.press("Enter");
      await week.within.locator('[data-id="slot-input"]').fill("S");
      await page.waitForTimeout(400);
      await shot(page, at("gs-name-suggestions"), [
        "bar",
        { has: 'c-generated-schedule [data-id="rail"]:visible' }
      ]);
      await page.keyboard.press("Escape");
    }));

  it(`manual build start, ${w}`, () =>
    walk(async (page) => {
      await to(page, "manualBuild");
      await weekOn(page, "manual-build")
        .within.locator('[data-id="start-week"]')
        .waitFor();
      await shot(page, at("manual-start"), [
        { has: '[data-id="start-week"]:visible' }
      ]);
    }));

  it(`deleted from setup: Update to match setup, ${w}`, () =>
    walk(async (page) => {
      const week = await generated(page).then(() => generate(page));
      const built = await week.all();
      const { one } = twoOf(built);
      await week.type(one, "Swim");
      await week.shows(built, { [one]: "Swim" });
      await to(page, "activities");
      await page
        .locator('[data-screen="activities"] lightning-input input')
        .first()
        .waitFor();
      await page
        .getByRole("button", { name: "Delete Swim" })
        .first()
        .click({ force: true });
      await page.waitForTimeout(600);
      await page
        .locator("dialog, [role=dialog], [role=alertdialog]")
        .getByRole("button", { name: "Delete Swim" })
        .click();
      await page.waitForTimeout(800);
      await to(page, "generatedSchedule");
      await page.waitForTimeout(1500);
      await page
        .locator('[data-id="menu-update-to-match"]')
        .evaluate((el: HTMLElement) => {
          el.click();
        });
      await page
        .locator('[data-id="setup-match"] [data-id="change"]')
        .first()
        .waitFor();
      await shot(page, at("update-to-match"), [
        "items",
        { has: '[data-id="setup-match"] [data-id="change"]:visible' }
      ]);
    }));

  it(`apply to other weeks, ${w}`, () =>
    walk(async (page) => {
      await to(page, "weeks");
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
      await field("Name").last().press("Enter");
      await page
        .getByRole("button", { name: "Delete Another one" })
        .waitFor({ state: "attached" });
      await generated(page);
      const week = await generate(page);
      await week.out.versions();
      await week.within.locator('[data-id="apply-weeks"]').click();
      await page.locator('[data-id="apply"]:visible').waitFor();
      await page.waitForTimeout(1200);
      await shot(page, at("apply-weeks"), [
        { has: '[data-id="apply"]:visible' }
      ]);
    }));
});
