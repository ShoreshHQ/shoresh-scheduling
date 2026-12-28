/**
 * The app's one whole path in a real Chrome: Roots, rename a group, generate the week, reload, by
 * mouse, by keyboard alone and by touch, under the page's own policy. It stops at the first thing
 * that isn't so, and at anything the browser complains about (chrome.ts).
 */
import assert from "node:assert/strict";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { focused, picture, useChrome } from "./chrome.ts";
import { dragTo } from "./gestures.ts";
import { keptIn, room } from "./kept-in-tab.ts";
import {
  BUILT_CELL,
  row,
  menu,
  goByTouch,
  saved,
  opened,
  cellsOf,
  keptWeek,
  built,
  DESK,
  TABLET,
  PHONE,
  GENERATE
} from "./walk-steps.ts";
import { twoOf, weekOn } from "./week-screens.ts";
import { mustKeepTheWordingRule } from "./wording-check.ts";

const FIRST_GROUP = '[data-screen="groups"] lightning-input input';

/** Tab until the cursor is on this, as a person would. */
async function tabTo(page: Page, what: RegExp, most = 80): Promise<number> {
  for (let n = 1; n <= most; n++) {
    await page.keyboard.press("Tab");
    if (what.test(await focused(page))) {
      return n;
    }
  }
  throw new Error(`${String(most)} Tabs never reached ${String(what)}`);
}

/** What has the keyboard's place, once it has had a moment to be put on the heading. */
async function focusedAfterOpening(page: Page): Promise<string> {
  for (let n = 0; n < 50 && (await focused(page)) === ""; n++) {
    await page.waitForTimeout(100);
  }
  return focused(page);
}

/** After a reload the same week is there, with the group's new name. */
async function keptAfterReload(page: Page, cells: string[]): Promise<void> {
  await page.reload();
  await page.locator(BUILT_CELL).first().waitFor();
  await page
    .locator("c-schedule-grid")
    .getByText("Acorn Owls")
    .first()
    .waitFor();
  await page.waitForTimeout(800);
  assert.deepEqual(await cellsOf(page), cells);
}

describe("the app, walked", () => {
  const chrome = useChrome();

  it("by mouse", (t) =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      // Opened, the keyboard is on Roots' heading, so a screen reader says it is there.
      assert.match(await focusedAfterOpening(page), /^H2 Roots$/);
      const cards = await page.evaluate(() => Math.round(performance.now()));
      t.diagnostic(`Roots' cards by ${String(cards)} ms`);
      await page.waitForTimeout(2500);
      await picture(page, "1-roots");
      // The dot field is alive: under a moving pointer its picture changes.
      const dots = page.locator("c-dot-field canvas").first();
      const drawn = (): Promise<string> =>
        dots.evaluate((el) => (el as HTMLCanvasElement).toDataURL());
      const still = await drawn();
      const box = await page.locator("c-dot-field").first().boundingBox();
      assert.ok(box);
      await page.mouse.move(box.x + 330, box.y + 520);
      await page.mouse.move(box.x + 380, box.y + 540, { steps: 8 });
      await page.waitForTimeout(150);
      assert.notEqual(await drawn(), still);

      const field = page.locator(FIRST_GROUP).first();
      await menu(page, "groups").click();
      await field.waitFor();
      assert.equal(await field.inputValue(), "Acorns");
      await field.fill("Acorn Owls");
      await field.press("Enter");
      await saved(page).waitFor();
      await picture(page, "2-groups");

      await menu(page, "generatedSchedule").click();
      const from = Date.now();
      await page.locator(GENERATE).click();
      await page.locator(BUILT_CELL).first().waitFor();
      t.diagnostic(`generated in ${String(Date.now() - from)} ms`);
      const cells = await built(page);
      await keptAfterReload(page, cells);
      await picture(page, "3-week-after-reload");
      await menu(page, "roots").click();
      await page.waitForTimeout(1500);
      await picture(page, "4-roots-built");
    }));

  it("by keyboard alone", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await tabTo(page, /^A Bunks/);
      await page.keyboard.press("Enter");
      await page.locator(FIRST_GROUP).first().waitFor();
      await page.waitForTimeout(900);
      assert.match(await focused(page), /^H2 Bunks/);
      await tabTo(page, /^INPUT .*Acorns$/);
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Acorn Owls");
      // The next field is a choice: opened, moved in and left by key, choosing nothing.
      await page.keyboard.press("Tab");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await picture(page, "5-keyboard-choice");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      await tabTo(page, /Badgers$/);
      await saved(page).waitFor();
      await page.keyboard.press("Home");
      for (
        let n = 0;
        !(await focused(page)).startsWith("A Generated Schedule");
        n++
      ) {
        assert.ok(n < 60, "Shift+Tab never came back to the menu");
        await page.keyboard.press("Shift+Tab");
      }
      await page.keyboard.press("Enter");
      await page.locator(GENERATE).waitFor();
      await tabTo(page, /^BUTTON .*Generate a Schedule/);
      await page.keyboard.press("Enter");
      const cells = await built(page);
      assert.notEqual(await focused(page), "", "the cursor was lost");
      await keptAfterReload(page, cells);
    }));

  for (const [name, size] of [
    ["1024", TABLET],
    ["390", PHONE]
  ] as const) {
    it(`by touch, ${name} wide`, () =>
      chrome.walked(size, async (page) => {
        await opened(page);
        await page.waitForTimeout(2500);
        await picture(page, `6-roots-${name}`);
        await goByTouch(page, "groups");
        const field = page.locator(FIRST_GROUP).first();
        await field.tap();
        await field.fill("Acorn Owls");
        await field.press("Enter");
        await saved(page).waitFor();
        await picture(page, `7-groups-${name}`);
        await goByTouch(page, "generatedSchedule");
        await page.locator(GENERATE).tap();
        const cells = await built(page);
        await keptAfterReload(page, cells);
      }));
  }

  it("stops a build when told to, and changes nothing", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "generatedSchedule").click();
      // Clicked from inside the page, as soon as it is there: the core is quick.
      await page.evaluate(() => {
        const look = (): void => {
          const all = (root: ParentNode): HTMLElement[] =>
            [...root.querySelectorAll<HTMLElement>("*")].flatMap((el) => [
              el,
              ...(el.shadowRoot ? all(el.shadowRoot) : [])
            ]);
          const stop = all(document).find(
            (el) => el.dataset["id"] === "stop-build"
          );
          if (stop === undefined) {
            requestAnimationFrame(look);
          } else {
            stop.click();
            stop.querySelector("button")?.click();
          }
        };
        requestAnimationFrame(look);
      });
      await page.locator(GENERATE).click();
      await page.waitForTimeout(2500);
      assert.equal(await page.locator('[data-id="busy"]').count(), 0);
      assert.equal((await keptIn(page)).camp, null);
      // And the next build is whole.
      await page.locator(GENERATE).click();
      await built(page);
    }));

  it("shows a hand edit a full tab didn't keep as not kept, and the week as it was", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "generatedSchedule").click();
      await page.locator(GENERATE).click();
      const cells = await built(page);
      await room(page, false);
      const movable = page.locator(`${BUILT_CELL}[draggable=true]`);
      await dragTo(page, movable.nth(0), movable.nth(1));
      const refusal = page.locator(".scheduler-refusal:visible").first();
      await refusal.waitFor();
      await picture(page, "18-refused-hand-edit");
      const says = await refusal.innerText();
      assert.match(says, /This browser didn't keep it\./);
      assert.doesNotMatch(says, /can't tell/);
      assert.deepEqual(await cellsOf(page), cells);
      await page.reload();
      await page.locator(BUILT_CELL).first().waitFor();
      await page.waitForTimeout(1200);
      assert.deepEqual(await cellsOf(page), cells);
      // The tab still works, full or not, and keeps the next edit there is room for.
      await room(page, false);
      await dragTo(page, movable.nth(0), movable.nth(1));
      await refusal.waitFor();
      await room(page, true);
      await dragTo(page, movable.nth(0), movable.nth(1));
      let moved = cells;
      for (let n = 0; String(moved) === String(cells); n += 1) {
        assert.ok(n < 100, "the edit there is room for was never made");
        await page.waitForTimeout(100);
        moved = await cellsOf(page);
      }
      await page.waitForTimeout(1200);
      moved = await cellsOf(page);
      await page.reload();
      await page.locator(BUILT_CELL).first().waitFor();
      await page.waitForTimeout(1200);
      assert.deepEqual(await cellsOf(page), moved);
    }));

  for (const key of ["small", "medium"] as const) {
    it(`starts a week over that has a cell put by hand, which locks it, and says nothing is wrong: ${key}`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await opened(page);
          await menu(page, "generatedSchedule").click();
          await page.locator(GENERATE).click();
          await built(page, key);
          // Two cells that really trade (a different activity each, of one group), and they did: this
          // screen has no "Saved" to wait for, so the cells themselves are what is looked at.
          const week = weekOn(page, "generated-schedule");
          const now = await week.all();
          const { one, other } = twoOf(now);
          await week.drag(week.at(one), week.at(other));
          await week.shows(now, {
            [one]: `${now[other] ?? ""}*`,
            [other]: `${now[one] ?? ""}*`
          });
          const padlock = page.locator("c-schedule-grid .cell-lock");
          assert.ok((await padlock.count()) > 0, "the dragged cell is locked");
          await week.choose("build-menu", '[data-id="build-StartOver"]');
          await page.waitForTimeout(1500);
          await picture(page, "19-started-over-with-a-lock");
          assert.equal(
            await page.locator(".scheduler-refusal:visible").count(),
            0,
            "Start over was refused"
          );
          // The two that were traded are not where they were put, and nothing is locked.
          await padlock.first().waitFor({ state: "detached" });
          const after = await week.all();
          assert.notEqual(
            after[one],
            `${now[other] ?? ""}*`,
            "the activities went"
          );
          assert.notEqual(
            after[other],
            `${now[one] ?? ""}*`,
            "the activities went"
          );
          assert.equal(await padlock.count(), 0, "no cell stays locked");
        },
        { at: `try/${key}/` }
      ));
  }

  it("starts a week over that has a special day on it, leaving that day as it is", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await menu(page, "generatedSchedule").click();
        await page.locator(GENERATE).click();
        await built(page, "small");
        const week = weekOn(page, "generated-schedule");
        const before = Object.values(await week.all()).filter(
          (text) => text !== "" && text !== "Open"
        );
        await week.choose("build-menu", '[data-id="build-StartOver"]');
        await page.waitForTimeout(1500);
        assert.equal(
          await page.locator(".scheduler-refusal:visible").count(),
          0,
          "Start over was refused"
        );
        const left = Object.values(await week.all()).filter(
          (text) => text !== "" && text !== "Open"
        );
        assert.ok(left.length < before.length, "the activities went");
        await picture(page, "19-started-over-special-day");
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
                specialDays: [
                  {
                    id: "zoo",
                    name: "Zoo",
                    notes: null,
                    plan: null,
                    sortOrder: 1
                  }
                ],
                specialDates: [
                  {
                    id: "zoo-date",
                    week: "w1",
                    day: "Tuesday",
                    specialDay: "zoo",
                    specialEvent: null
                  }
                ]
              }
            }));
            await route.fulfill({ json: { camp: { ...camp, seasons }, rows } });
          })
      }
    ));

  it("adds, changes and deletes a row of setup, and has it so after a reload", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "staff").click();
      const names = page.locator('[data-screen="staff"] lightning-input input');
      const named = (): Promise<string[]> =>
        names.evaluateAll((all) =>
          all.map((one) => (one as HTMLInputElement).value)
        );
      await names.first().waitFor();
      const before = await named();
      // The table's last row is the blank one, for a new person.
      await names.last().fill("Robin Example");
      await names.last().press("Enter");
      await page.getByRole("button", { name: "Delete Robin Example" }).waitFor({
        state: "attached"
      });
      await page.reload();
      await names.first().waitFor();
      assert.ok((await named()).includes("Robin Example"));
      await picture(page, "20-added-row");
      const at = (await named()).indexOf("Robin Example");
      await names.nth(at).fill("Robin Sample");
      await names.nth(at).press("Enter");
      await saved(page).waitFor();
      await names.nth(at).hover();
      await page
        .getByRole("button", { name: "Delete Robin Sample" })
        .first()
        .click();
      const sure = page
        .locator("dialog, [role=dialog], [role=alertdialog]")
        .getByRole("button", { name: "Delete Robin Sample" });
      await picture(page, "21-delete-question");
      await sure.click();
      await page.waitForTimeout(800);
      assert.deepEqual(await named(), before);
      await page.reload();
      await names.first().waitFor();
      assert.deepEqual(await named(), before);
    }));

  /** What each row of that screen's tables is called, in order; the last is the blank one. */
  const namesIn = async (page: Page, screen: string): Promise<string[]> => {
    const rows = page.locator(`[data-screen="${screen}"] tr[data-row]`);
    await rows.first().waitFor();
    return Promise.all(
      (await rows.all()).map((row) => row.locator("input").first().inputValue())
    );
  };
  const rowOf = async (
    page: Page,
    screen: string,
    name: string
  ): Promise<Locator> => {
    const at = (await namesIn(page, screen)).lastIndexOf(name);
    assert.notEqual(at, -1, name);
    return page.locator(`[data-screen="${screen}"] tr[data-row]`).nth(at);
  };
  /** The week generated here: that day of it, and still so after a reload. */
  const generatedDay = async (page: Page, day: string): Promise<string[]> => {
    await menu(page, "generatedSchedule").click();
    await page.locator(GENERATE).click();
    await built(page);
    const cellsThen = async (): Promise<string[]> => {
      await page
        .locator("c-generated-schedule")
        .getByText(day, { exact: true })
        .first()
        .click();
      await page.waitForTimeout(800);
      return cellsOf(page);
    };
    const cells = await cellsThen();
    await page.reload();
    await page.locator(BUILT_CELL).first().waitFor();
    assert.deepEqual(await cellsThen(), cells);
    return cells;
  };
  const howMany = (cells: readonly string[], name: string): number =>
    cells.filter((text) => text === name).length;

  it("adds a recurring activity, with its time block and day, and builds a week with it", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "recurringActivities").click();
      const blank = await rowOf(page, "recurringActivities", "");
      await blank.locator("input").first().fill("Story Circle");
      await blank.getByRole("combobox", { name: /Time block/i }).click();
      await page.getByRole("option", { name: "Period 2" }).click();
      await blank.getByRole("checkbox", { name: /Tue|Day 2/ }).check({
        force: true
      });
      await blank.locator("input").first().press("Enter");
      await page
        .getByRole("button", { name: "Delete Story Circle" })
        .waitFor({ state: "attached" });
      await page.reload();
      const row = await rowOf(page, "recurringActivities", "Story Circle");
      assert.match(await row.innerText(), /Period 2/);
      await picture(page, "33-recurring-added");
      const cells = await generatedDay(page, "Day 2");
      // Upper Camp's, added in its section, but for the Jays, who come in the afternoon.
      assert.equal(howMany(cells, "Story Circle"), 2);
      await picture(page, "34-recurring-built");
    }));

  it("merges two locations that a fixed and a recurring activity use, and builds a week after", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "locations").click();
      const hall = await rowOf(page, "locations", "Dining Hall");
      await hall.locator("input").first().fill("Lake Dock");
      await hall.locator("input").first().press("Enter");
      await saved(page).waitFor();
      await page
        .getByRole("button", { name: /Same location\?/ })
        .first()
        .click();
      const question = page.locator('[data-id="same-location"]');
      await question.getByRole("radio").first().check({ force: true });
      await question.locator('[data-id="fits"] input').fill("12");
      await picture(page, "35-same-location");
      await question.locator('[data-id="merge"]').click();
      await question.waitFor({ state: "detached" });
      await page.reload();
      assert.equal(
        (await namesIn(page, "locations")).filter(
          (name) => name === "Lake Dock"
        ).length,
        1
      );
      const cells = await generatedDay(page, "Day 5");
      assert.ok(howMany(cells, "Lunch") > 0);
      assert.ok(howMany(cells, "Cabin Clean-Up") > 0);
      // Both now happen at the one that was kept, so it can't be deleted yet.
      await menu(page, "locations").click();
      const kept = await rowOf(page, "locations", "Lake Dock");
      await kept.hover();
      await page.getByRole("button", { name: "Delete Lake Dock" }).click();
      await page
        .getByText(/"Cabin Clean-Up", "Lunch"|"Lunch", "Cabin Clean-Up"/)
        .first()
        .waitFor();
      await picture(page, "36-merged-built");
    }));

  /** Set in the date field with this label, as its picker sets it. */
  const pickDay = (page: Page, field: string, day: string): Promise<void> =>
    page.locator(`[data-field="${field}"] input`).fill(day);
  const season = (page: Page) =>
    page.locator('[data-id="season-picker"]').first();

  it("starts a camp from blank: its name, a season, its weeks, and all there after a reload", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.getByRole("link", { name: "Start From Blank" }).click();
        const name = page.locator('[data-id="camp-name"] input');
        await name.waitFor();
        await picture(page, "23-blank-camp");
        await name.fill("Maple Grove");
        await page.getByRole("button", { name: "Create camp" }).click();
        await page.locator('[data-field="name"] input').waitFor();
        await picture(page, "24-blank-season");
        await page.locator('[data-field="name"] input').fill("Summer 2031");
        await pickDay(page, "start", "2031-06-23");
        await pickDay(page, "end", "2031-07-04");
        await page.getByRole("button", { name: /^Create/ }).click();
        await opened(page);
        await picture(page, "25-blank-roots");
        await menu(page, "staff").click();
        const person = page
          .locator('[data-screen="staff"] lightning-input input')
          .last();
        await person.fill("Robin Example");
        await person.press("Enter");
        await page
          .getByRole("button", { name: "Delete Robin Example" })
          .waitFor({ state: "attached" });
        await page.reload();
        await page
          .getByRole("button", { name: "Delete Robin Example" })
          .waitFor({ state: "attached" });
        assert.match(await season(page).innerText(), /Summer 2031/);
        assert.equal(
          await page.locator('span[data-id="camp-name"]').innerText(),
          "Maple Grove"
        );
      },
      { at: "try/" }
    ));

  it("copies a season, goes between the two, and deletes the copy", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await page.locator('[data-id="season-menu"]').click();
      await page.locator('[data-id="copy-season"]').waitFor();
      await mustKeepTheWordingRule(page);
      await page.locator('[data-id="copy-season"]').click();
      const start = page.locator('[data-id="start"] input');
      await start.waitFor();
      await page.locator("c-copy-season input").first().fill("Next Summer");
      await start.fill("2027-07-05");
      await page.locator('[data-id="new-weeks"]').waitFor();
      await picture(page, "26-copy-season");
      await page.locator('[data-id="copy"]').click();
      await season(page).getByText("Next Summer").first().waitFor();
      await page.locator('[data-id="edit-season"]').click();
      await page.getByText('Copied from "Medium Camp".').waitFor();
      await page.locator('[data-id="edit-season"]').click();
      await menu(page, "groups").click();
      const first = page.locator(FIRST_GROUP).first();
      await first.fill("Acorn Owls");
      await first.press("Enter");
      await saved(page).waitFor();
      await season(page).locator("button, input").first().click();
      await page.getByRole("option", { name: "Medium Camp" }).click();
      // The other season's own first group, not the one renamed.
      await page.waitForTimeout(800);
      assert.notEqual(await first.inputValue(), "Acorn Owls");
      await season(page).locator("button, input").first().click();
      await page.getByRole("option", { name: "Next Summer" }).click();
      await page.locator('[data-id="edit-season"]').click();
      await page
        .getByRole("button", { name: "Delete Season", exact: true })
        .click();
      const sure = page
        .locator("dialog, [role=dialog], [role=alertdialog]")
        .getByRole("button", { name: "Delete Season" });
      await page
        .getByRole("heading", { name: "Delete Next Summer?" })
        .waitFor();
      await sure.waitFor();
      await picture(page, "27-delete-season");
      await sure.click();
      await season(page).getByText("Medium Camp").first().waitFor();
    }));

  for (const [where, size] of [
    ["desk", DESK],
    ["phone", PHONE]
  ] as const) {
    it(`says it is a preview, and has a way back to the choice: ${where}`, () =>
      chrome.walked(size, async (page) => {
        await opened(page);
        // Roots' cards come up from under the page.
        await page.waitForTimeout(2000);
        const said = page.getByText("This is a preview", { exact: true });
        assert.equal(await said.count(), 1);
        await said.scrollIntoViewIfNeeded();
        const [app, note] = [
          await page.locator("c-app").boundingBox(),
          await said.boundingBox()
        ];
        assert.ok(app && note && note.y >= app.y + app.height - 1);
        // Nothing is under it but the page's own edge.
        const under = await said.evaluate(
          (el) =>
            document.documentElement.scrollHeight -
            scrollY -
            el.getBoundingClientRect().bottom
        );
        assert.ok(under < 40, String(under));
        await picture(page, `28-preview-${where}`);
        const back = page.getByRole("link", { name: "All Camps" });
        await back.scrollIntoViewIfNeeded();
        await picture(page, `29-way-back-${where}`);
        await back.click();
        await page.getByRole("heading", { name: "Choose a Camp" }).waitFor();
        await picture(page, `30-choice-${where}`);
      }));
  }

  it("shows an empty box by an edge of 3 to 1 or more", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      /** The edge against what is behind it, as they are drawn. */
      const contrast = (box: Locator): Promise<number> =>
        box.evaluate((el) => {
          const parts = (colour: string): number[] =>
            (colour.match(/[\d.]+/g) ?? []).map(Number);
          const light = (colour: string): number =>
            parts(colour)
              .slice(0, 3)
              .map((one) => one / 255)
              .map((one) =>
                one <= 0.03928 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4
              )
              .reduce(
                (sum, one, i) => sum + one * ([0.2126, 0.7152, 0.0722][i] ?? 0),
                0
              );
          let at: Element | null = el;
          let behind = "rgba(0, 0, 0, 0)";
          while (at !== null && parts(behind)[3] === 0) {
            behind = getComputedStyle(at).backgroundColor;
            const root = at.getRootNode();
            at =
              at.parentElement ??
              (root instanceof ShadowRoot ? root.host : null);
          }
          const { boxShadow, borderTopColor, borderTopWidth } =
            getComputedStyle(el);
          const edge =
            borderTopWidth === "0px"
              ? (/rgba?\([^)]*\)/.exec(boxShadow)?.[0] ?? behind)
              : borderTopColor;
          return (light(behind) + 0.05) / (light(edge) + 0.05);
        });
      await page.locator('[data-id="season-menu"]').click();
      await page.locator('[data-id="new-season"]').click();
      const name = page.locator('[data-field="name"] input');
      await name.waitFor();
      assert.ok((await contrast(name)) >= 3);
      await picture(page, "31-empty-boxes");
      await page.getByRole("button", { name: "Cancel" }).click();
      await menu(page, "programs").click();
      const day = page.locator(".chip-box:not(:checked) + .chip-face").first();
      await day.waitFor();
      assert.ok((await contrast(day)) >= 3, String(await contrast(day)));
      await picture(page, "32-empty-days");
    }));

  it("says once that what this tab kept couldn't be read, and opens the camp as it started", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        const news = page.getByRole("alert").filter({
          hasText:
            "Your changes in this tab couldn't be read, so this camp is back to how it started."
        });
        await news.waitFor();
        assert.equal(await news.count(), 1);
        await picture(page, "22-changes-lost");
        await page.reload();
        await opened(page);
        await page.waitForTimeout(800);
        assert.equal(await news.count(), 0);
      },
      {
        start: (page) =>
          page.addInitScript(() => {
            if (sessionStorage.getItem("damaged-once") === null) {
              sessionStorage.setItem("damaged-once", "yes");
              sessionStorage.setItem("app-kept medium", "[{");
            }
          }),
        allowed: ["What this tab kept can't be read, so it isn't used."]
      }
    ));

  it("says a full tab didn't keep a built week, and shows none", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await room(page, false);
      await menu(page, "generatedSchedule").click();
      await page.locator(GENERATE).click();
      const refusal = page.locator(".scheduler-refusal:visible").first();
      await refusal.waitFor();
      await picture(page, "19-full-tab");
      const says = await refusal.innerText();
      assert.match(says, /This browser didn't keep it\./);
      assert.doesNotMatch(says, /can't tell/);
      assert.deepEqual(
        (await cellsOf(page)).filter((text) => text !== ""),
        []
      );
      assert.equal(await saved(page).count(), 0);
    }));

  it("says in setup when each set time meets, as the week has it", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      for (const [name, says] of [
        ["Fixed Activities", /Lunch[^]*Period 5/],
        ["Recurring Activities", /Cabin Clean-Up[^]*Period 6[^]*Day 5/],
        ["Electives", /Chugim[^]*Period 3[^]*Day 3[^]*Lower Camp/]
      ] as const) {
        await page.locator("c-menu").getByText(name, { exact: true }).click();
        await page.waitForTimeout(900);
        await picture(page, `17-${name.toLowerCase().replace(" ", "-")}`);
        // What a field holds is not in its page's text.
        const shown = await page.evaluate(() => {
          const all = (root: ParentNode): Element[] =>
            [...root.querySelectorAll("*")].flatMap((el) => [
              el,
              ...(el.shadowRoot ? all(el.shadowRoot) : [])
            ]);
          return all(document)
            .filter((el) => el.getClientRects().length > 0)
            .flatMap((el) =>
              el instanceof HTMLInputElement
                ? el.value
                : [...el.childNodes]
                    .filter((one) => one.nodeType === Node.TEXT_NODE)
                    .map((one) => (one.textContent ?? "").trim())
            )
            .filter((text) => text !== "")
            .join("\n");
        });
        assert.match(shown, says);
        assert.doesNotMatch(shown, /changed since/);
      }
    }));

  it("shows how far a build is, and what it is doing", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await menu(page, "generatedSchedule").click();
        await page.locator(GENERATE).click();
        await built(page);
        const { parts, says } = await page.evaluate(
          () =>
            (window as unknown as { seen: { parts: number[]; says: string[] } })
              .seen
        );
        assert.ok(
          parts.some((part) => part > 0 && part < 100),
          parts.join()
        );
        assert.ok(
          says.some((one) => /\w/.test(one)),
          "it never said what it was doing"
        );
      },
      {
        start: async (page) => {
          // All that is put on the page, as it is put: this camp's build is over in a few frames.
          await page.addInitScript(() => {
            const seen = { parts: [] as number[], says: [] as string[] };
            Object.assign(window, { seen });
            const { value: put } = Object.getOwnPropertyDescriptor(
              Element.prototype,
              "setAttribute"
            ) as { value: (name: string, value: string) => void };
            Element.prototype.setAttribute = function (name, value) {
              if (name === "aria-valuenow") {
                seen.parts.push(Number(value));
                const line = this.closest(".busy")?.querySelector(
                  '[data-id="busy-now"]'
                );
                seen.says.push(line?.textContent ?? "");
              }
              put.call(this, name, value);
            };
          });
          // The core says how far it is every so often by its clock, and is done sooner: its clock is
          // made to run fast.
          await page.route("**/core-worker.js", async (route) => {
            const own = await (await route.fetch()).text();
            await route.fulfill({
              contentType: "text/javascript",
              body: `let at = 0; Performance.prototype.now = () => (at += 40);\n${own}`
            });
          });
        }
      }
    ));

  it("shows a screen's word in passing, and keeps a problem until it is closed", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      const say = (detail: object): Promise<boolean> =>
        page.locator("c-roots").evaluate(
          (el, sent) =>
            el.dispatchEvent(
              new CustomEvent("lightning__showtoast", {
                detail: sent,
                bubbles: true,
                composed: true
              })
            ),
          detail
        );
      await say({ title: "Renamed.", variant: "success" });
      await say({
        title: "The list could not be downloaded",
        message: "Try again.",
        variant: "error"
      });
      await picture(page, "10-pop-ups");
      const problem = page.getByRole("alert").filter({ hasText: "Try again." });
      await problem.waitFor();
      await page.getByText("Renamed.").waitFor({ state: "detached" });
      await problem.getByRole("button", { name: "Close" }).click();
      // Closed, by pointer or by key, the cursor is back where it was.
      const place = menu(page, "groups");
      for (const close of [
        () => problem.getByRole("button", { name: "Close" }).click(),
        () => problem.getByRole("button", { name: "Close" }).press("Enter")
      ]) {
        await say({
          title: "Not renamed",
          message: "Try again.",
          variant: "error"
        });
        await place.focus();
        await close();
        assert.equal(await problem.count(), 0);
        assert.match(await focused(page), /^A Bunks/);
      }
    }));

  it("shows the screen first on a phone, its menu closed to one row", () =>
    chrome.walked(PHONE, async (page) => {
      await opened(page);
      const says = () => row(page).getAttribute("aria-expanded");
      const roots = page.locator("c-roots");
      assert.equal(await says(), "false");
      assert.equal(await page.locator("c-menu").isVisible(), false);
      assert.ok(((await roots.boundingBox())?.y ?? 999) < 100);
      await row(page).tap();
      assert.equal(await says(), "true");
      assert.ok(await menu(page, "roots").isVisible());
      await picture(page, "13-menu-open-390");
      await row(page).tap();
      assert.equal(await says(), "false");

      // Choosing a screen, here by key, closes it, and the cursor is on that screen.
      await row(page).focus();
      await page.keyboard.press("Enter");
      await tabTo(page, /^A Bunks/);
      await page.keyboard.press("Enter");
      await page.locator(FIRST_GROUP).first().waitFor();
      assert.equal(await says(), "false");
      assert.equal(await page.locator("c-menu").isVisible(), false);
      await page.waitForTimeout(900);
      assert.match(await focused(page), /^H2 Bunks/);

      // Wide, the menu is beside the screen as ever, with no row.
      await page.setViewportSize(DESK);
      assert.ok(await page.locator("c-menu").isVisible());
      assert.equal(await row(page).isVisible(), false);
    }));

  it("shows the form for a new season first on a phone, and for a copy", () =>
    chrome.walked(PHONE, async (page) => {
      await opened(page);
      for (const [choice, form] of [
        ["new-season", '[data-field="name"] input'],
        ["copy-season", "c-copy-season input"]
      ] as const) {
        await row(page).tap();
        await page.locator('[data-id="season-menu"]').tap();
        await page.locator(`[data-id="${choice}"]`).waitFor();
        await mustKeepTheWordingRule(page);
        await page.locator(`[data-id="${choice}"]`).tap();
        const first = page.locator(form).first();
        await first.waitFor();
        assert.equal(await row(page).getAttribute("aria-expanded"), "false");
        assert.ok(((await first.boundingBox())?.y ?? 999) < 400, choice);
        await picture(page, `33-${choice}-390`);
        await page.getByRole("button", { name: "Cancel" }).tap();
      }
    }));

  it("says on the closed menu that something in it needs a look", () =>
    chrome.walked(
      PHONE,
      async (page) => {
        await opened(page);
        await page
          .getByRole("button", { name: "Menu Needs a look", exact: true })
          .waitFor();
      },
      {
        start: (page) =>
          page.route("**/medium.json", async (route) => {
            const { camp, rows } = (await (await route.fetch()).json()) as {
              camp: KeptCamp;
              rows: object[];
            };
            const seasons = camp.seasons.map(({ setup, ...season }) => ({
              ...season,
              setup: {
                ...setup,
                programs: setup.programs.map((one) => ({ ...one, days: [] }))
              }
            }));
            await route.fulfill({
              json: { camp: { ...camp, seasons }, rows }
            });
          })
      }
    ));

  it("offers no support code when something fails that it can't explain", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await menu(page, "generatedSchedule").click();
        // A week no one has built is laid down by the core, so it can't open without it.
        const refusal = page.locator(".scheduler-refusal:visible").first();
        await refusal.waitFor();
        await picture(page, "16-not-explained");
        assert.doesNotMatch(
          await refusal.innerText(),
          /support|\w{3}-\w{3}\./i
        );
      },
      {
        start: async (page) => {
          await page.route("**/engine.wasm", (route) =>
            route.fulfill({ contentType: "application/wasm", body: "broken" })
          );
          await page.addInitScript(() => {
            // Its code and what went wrong are said there: new each time.
            console.error = () => undefined;
          });
        }
      }
    ));

  it("shows where the cursor is in high contrast, which takes shadows away", () =>
    chrome.walked(DESK, async (page) => {
      await page.emulateMedia({ forcedColors: "active" });
      await opened(page);
      await menu(page, "groups").click();
      await page.locator(FIRST_GROUP).first().waitFor();
      await page.waitForTimeout(900);
      const seen = new Set<string>();
      for (let n = 0; n < 40; n++) {
        await page.keyboard.press("Tab");
        const [what, line] = await page.evaluate(() => {
          let at = document.activeElement;
          while (at?.shadowRoot?.activeElement) {
            at = at.shadowRoot.activeElement;
          }
          if (at === null || at === document.body) {
            return ["", ""];
          }
          const { outlineStyle, outlineWidth } = getComputedStyle(at);
          return [at.tagName, `${outlineStyle} ${outlineWidth}`];
        });
        if (what !== "") {
          seen.add(what);
          assert.equal(line, "solid 2px", what);
        }
      }
      assert.ok(seen.has("INPUT") && seen.has("BUTTON"));
      await picture(page, "14-high-contrast");
    }));

  it("opens each camp at the trial's own addresses, and keeps each its own", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const top = new URL("/", page.url()).href;
        const at = (): string => page.url().slice(top.length);
        assert.equal(at(), "try/");
        const kept = new Map<string, string[]>();
        for (const [name, key] of [
          ["Small Camp", "small"],
          ["Medium Camp", "medium"]
        ] as const) {
          await page.goto(`${top}try/`);
          await page.getByRole("link", { name }).click();
          await opened(page);
          assert.equal(at(), `try/${key}/`);
          assert.equal(await page.title(), `${name} · Shoresh`);
          await menu(page, "generatedSchedule").click();
          await page.locator(GENERATE).click();
          await keptWeek(page, key);
          await page.waitForTimeout(1200);
          kept.set(key, await cellsOf(page));
          await picture(page, `18-${key}`);
        }
        assert.notDeepEqual(kept.get("small"), kept.get("medium"));
        // The other camp again, by its address as people have it, with no last slash.
        await page.goto(`${top}try/small`);
        assert.equal(at(), "try/small/");
        await menu(page, "generatedSchedule").click();
        await page.locator(BUILT_CELL).first().waitFor();
        await page.waitForTimeout(1200);
        assert.deepEqual(await cellsOf(page), kept.get("small"));
        const status = (where: string) =>
          page.evaluate(
            async (one) => (await fetch(one, { redirect: "manual" })).type,
            where
          );
        assert.equal(await status("/try"), "opaqueredirect");
      },
      { at: "try" }
    ));

  it("is sent squeezed, with every licence", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      for (const file of ["app.js", "engine.wasm", "app.css"]) {
        const headers = await page.evaluate(
          async (name) =>
            Object.fromEntries(
              (
                await fetch(
                  new URL(
                    name,
                    document.querySelector<HTMLScriptElement>(
                      "script[src*='app.js']"
                    )?.src ?? ""
                  )
                )
              ).headers
            ),
          file
        );
        assert.match(headers["content-encoding"] ?? "", /^(gzip|br)$/, file);
        assert.doesNotMatch(headers["cache-control"] ?? "", /no-transform/);
        assert.ok(headers["content-security-policy"], file);
      }
      // Nothing may be put into a page on its way.
      for (const where of ["../", "./", "../small/", "../blank/"]) {
        const headers = await page.evaluate(
          async (one) => Object.fromEntries((await fetch(one)).headers),
          where
        );
        assert.match(headers["cache-control"] ?? "", /no-transform/, where);
        assert.equal(headers["content-encoding"], undefined, where);
        assert.ok(headers["content-security-policy"], where);
      }
      const sample = await page.evaluate(async () => {
        const reply = await fetch(
          new URL(
            "sample-camp/sample-camp.xlsx",
            document.querySelector<HTMLScriptElement>("script[src*='app.js']")
              ?.src ?? ""
          )
        );
        return `${String(reply.status)} ${reply.headers.get("content-type") ?? ""}`;
      });
      assert.match(sample, /^200 .*spreadsheetml/);
      const licences = await page.evaluate(async () => {
        const link = document.querySelector<HTMLLinkElement>("[rel=license]");
        return (await fetch(link?.href ?? "")).text();
      });
      for (const whose of [
        "@lwc/engine-dom",
        "@lwc/synthetic-shadow",
        "serde_json",
        "Inter,",
        "Copyright (c) 2016 The Polymer Project Authors",
        "Copyright (c) 2014 The Polymer Authors",
        "hashbrown 0",
        "dlmalloc 0"
      ]) {
        assert.ok(licences.includes(whose), whose);
      }
      assert.match(licences, /Copyright .*Salesforce/i);
    }));
});
