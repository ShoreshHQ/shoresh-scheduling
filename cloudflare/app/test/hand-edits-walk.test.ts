/**
 * A week changed by hand in a real Chrome, in both made-up camps: cells dragged, swapped, cleared, typed,
 * locked, undone and redone on Generated Schedule, and a schedule made by hand on Manual Build.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import { focused, picture, useChrome } from "./chrome.ts";
import { go, twoOf, weekOn } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };
const TABLET = { width: 1024, height: 768, touch: true };

const opened = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();
const generated = async (page: Page) => {
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  const week = weekOn(page, "generated-schedule");
  await week.cells.first().waitFor();
  await page.waitForTimeout(1200);
  return week;
};

describe("a week changed by hand, walked", () => {
  const chrome = useChrome();

  for (const key of ["small", "medium"] as const) {
    it(`in the ${key} camp's generated week, by mouse`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await opened(page);
          const week = await generated(page);
          const { one, other } = twoOf(await week.all());
          const built = await week.all();
          const [first = "", second = ""] = [built[one], built[other]];

          await week.drag(week.at(one), week.at(other));
          const swapped = { [one]: second, [other]: first };
          await week.shows(built, swapped);
          await picture(page, `20-${key}-swapped`);

          await week.choose("edit-menu", '[data-id="undo"]');
          await week.shows(built, {});
          await week.choose("edit-menu", '[data-id="redo"]');
          await week.shows(built, swapped);
          await page.keyboard.press("ControlOrMeta+z");
          await week.shows(built, {});

          const [name, again] = (
            await week.within
              .locator("c-build-palette [draggable=true]")
              .allInnerTexts()
          )
            .map((text) => text.split("\n")[0] ?? "")
            .filter(
              (text) => /^(Dance|Swim|Music)$/.test(text) && text !== first
            );
          assert.ok(name && again);
          await week.drag(week.tile(name), week.at(one));
          await week.shows(built, { [one]: name });

          // LOCK-1.1: it shows no padlock, and is changed again by hand as any other cell.
          await week.drag(week.tile(again), week.at(one));
          await week.shows(built, { [one]: again });
          await page.keyboard.press("ControlOrMeta+z");
          await week.shows(built, { [one]: name });

          // Locked by the menu, it has one. A locked cell is refused in words, and stays.
          await week.at(one).focus();
          await week.choose("edit-menu", '[data-id^="lock-"] >> nth=0');
          await week.shows(built, { [one]: `${name}*` });
          await week.at(one).focus();
          await page.keyboard.press("Enter");
          const notice = week.within.locator('[data-id="notice"]');
          await notice.waitFor();
          assert.match(await notice.innerText(), /^Locked: /);
          await picture(page, `21-${key}-locked-is-refused`);
          await page.keyboard.press("Delete");
          await page.waitForTimeout(500);
          await week.shows(built, { [one]: `${name}*` });

          // Unlocked by the menu, then cleared.
          await week.at(one).focus();
          await week.choose("edit-menu", '[data-id^="lock-"] >> nth=0');
          await week.shows(built, { [one]: name });
          await week.at(one).focus();
          await page.keyboard.press("Delete");
          const cleared = { [one]: "Open" };
          await week.shows(built, cleared);

          await page.reload();
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          await week.shows(built, cleared);
          await picture(page, `22-${key}-kept-after-a-reload`);
        },
        { at: `try/${key}/` }
      ));

    it(`in the ${key} camp's manual schedule, from blank to published`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await opened(page);
          await go(page, "manualBuild");
          const week = weekOn(page, "manual-build");
          await week.within.locator('[data-id="start-week"] button').click();
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          const blank = await week.all();
          const open = Object.keys(blank).filter(
            (one) => blank[one] === "Open"
          );
          const [one = "", two = "", three = ""] = open;
          assert.ok(three);
          const tile = week.within.locator("c-build-palette [draggable=true]");
          const name = (await tile.allInnerTexts())
            .map((text) => text.split("\n")[0] ?? "")
            .find((text) => /^(Dance|Swim|Music)$/.test(text));
          assert.ok(name);
          await week.drag(week.tile(name), week.at(one));
          await week.shows(blank, { [one]: name });
          // One that isn't in setup is added to it.
          await week.type(two, "Kickball");
          const placed = { [one]: name, [two]: "Kickball" };
          await week.shows(blank, placed);
          await picture(page, `23-${key}-manual-schedule`);

          // A version, a change after it, and the version back.
          const panel = week.within.locator('[data-id="versions-panel"]');
          const line = panel.locator(".version").filter({
            has: page.locator(".version-name", { hasText: "First go" })
          });
          await week.out.versions();
          await panel.locator('[data-id="save-name"]').fill("First go");
          await panel.locator('[data-id="save-button"]').click();
          await line.waitFor();
          await picture(page, `24-${key}-manual-versions`);
          await page.keyboard.press("Escape");
          await week.type(three, name);
          await week.shows(blank, { ...placed, [three]: name });
          if (!(await panel.isVisible())) {
            await week.out.versions();
          }
          await line.locator('[data-action="open"]').click();
          await week.shows(blank, placed);

          await page.keyboard.press("Escape");
          await week.out.publish();
          const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
          const { published } = week.out;
          await ask.or(published).first().waitFor();
          if (await ask.isVisible()) {
            await ask.locator('[data-id="yes"]').click();
          }
          await published.waitFor();
          await page.reload();
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          await week.shows(blank, placed);
        },
        { at: `try/${key}/` }
      ));
  }

  it("clears a manual week, which is kept first as a version of its own", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await go(page, "manualBuild");
        const week = weekOn(page, "manual-build");
        await week.within.locator('[data-id="start-week"] button').click();
        await week.cells.first().waitFor();
        await page.waitForTimeout(1200);
        const blank = await week.all();
        const [one = ""] = Object.keys(blank).filter(
          (key) => blank[key] === "Open"
        );
        await week.type(one, "Kickball");
        await week.shows(blank, { [one]: "Kickball" });
        await week.choose("edit-menu", '[data-id="clear-week"]');
        await week.within
          .locator('[data-id="clear-ask"] [data-id="yes"]')
          .click();
        await week.shows(blank, {});
        await week.out.versions();
        await week.within
          .locator('[data-id="versions-panel"] .version-name')
          .filter({ hasText: /^Before Clear/ })
          .waitFor();
        await picture(page, "25-manual-cleared");
      },
      { at: "try/small/" }
    ));

  for (const screen of ["generated-schedule", "manual-build"] as const) {
    it(`places a special event by hand, called what setup calls it: ${screen}`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await opened(page);
          const week = weekOn(page, screen);
          if (screen === "manual-build") {
            await go(page, "manualBuild");
            await week.within.locator('[data-id="start-week"] button').click();
          } else {
            await go(page, "generatedSchedule");
            await page.locator('[data-id="generate"]').click();
          }
          await week.cells.first().waitFor();
          await page.waitForTimeout(1200);
          const before = await week.all();
          // An Open cell, or where this week has none, one an activity is in: it is put over.
          const one =
            Object.keys(before).find((key) => before[key] === "Open") ??
            twoOf(before).one;
          await week.drag(week.tile("Carnival"), week.at(one));
          await week.shows(before, { [one]: "Carnival" });
          await picture(page, `26-carnival-${screen}`);
        },
        {
          at: "try/small/",
          start: (page) =>
            page.route("**/small.json", async (route) => {
              const { camp, rows } = (await (await route.fetch()).json()) as {
                camp: KeptCamp;
                rows: object[];
              };
              const seasons = camp.seasons.map(({ setup, ...season }) => ({
                ...season,
                setup: {
                  ...setup,
                  specialEvents: [
                    {
                      id: "carnival",
                      name: "Carnival",
                      notes: null,
                      plan: null,
                      sortOrder: 1,
                      location: null
                    }
                  ]
                }
              }));
              await route.fulfill({
                json: { camp: { ...camp, seasons }, rows }
              });
            })
        }
      ));
  }

  it("by keyboard alone: placed, copied, undone and redone", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      const week = await generated(page);
      const built = await week.all();
      const { one, other } = twoOf(built);
      await week.type(one, "Archery");
      await week.shows(built, { [one]: "Archery" });
      assert.ok(await focused(page));
      await page.keyboard.press("ControlOrMeta+c");
      await week.at(other).focus();
      await page.keyboard.press("ControlOrMeta+v");
      const both = { [one]: "Archery", [other]: "Archery" };
      await week.shows(built, both);
      await page.keyboard.press("ControlOrMeta+z");
      await page.keyboard.press("ControlOrMeta+z");
      await week.shows(built, {});
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await week.shows(built, both);
    }));

  it("by finger, as by mouse", () =>
    chrome.walked(TABLET, async (page) => {
      await opened(page);
      const week = await generated(page);
      const built = await week.all();
      const { one, other } = twoOf(built);
      await week.drag(week.at(one), week.at(other), true);
      await week.shows(built, {
        [one]: built[other] ?? "",
        [other]: built[one] ?? ""
      });
      await picture(page, "25-swapped-by-finger");
    }));

  it("fills what is open around what is changed by hand", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      const week = await generated(page);
      const built = await week.all();
      const { one, other } = twoOf(built);
      await week.type(one, "Archery");
      await week.shows(built, { [one]: "Archery" });
      await week.at(other).focus();
      await page.keyboard.press("Delete");
      await week.shows(built, { [one]: "Archery", [other]: "Open" });
      await week.choose("build-menu", '[data-id="build-FillOpen"]');
      for (let n = 0; (await week.all())[other] === "Open"; n++) {
        assert.ok(n < 100, "nothing filled it");
        await page.waitForTimeout(100);
      }
      assert.equal((await week.all())[one], "Archery");
      await picture(page, "26-filled");
    }));
});
