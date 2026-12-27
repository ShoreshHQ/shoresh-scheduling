/**
 * The app's one whole path in a real Chrome: Roots, rename a group, generate the week, reload, by
 * mouse, by keyboard alone and by touch, under the page's own policy. It stops at the first thing
 * that isn't so, and at anything the browser complains about (chrome.ts).
 */
import assert from "node:assert/strict";
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { BUILT_FOR_WALKS, versionIn } from "../build.ts";
import { notYet } from "../../test/app-doors.ts";
import {
  focused,
  picture,
  startChrome,
  type Chrome,
  type Size
} from "./chrome.ts";
import { dragTo, finger } from "./gestures.ts";
import { EMPTY_PAGE, keepFirst, keptIn, room } from "./kept-in-tab.ts";
import { twoOf, weekOn } from "./week-screens.ts";
import { mustKeepTheWordingRule } from "./wording-check.ts";

const FIRST_GROUP = '[data-screen="groups"] lightning-input input';
const BUILT_CELL = "c-schedule-grid [data-cell]";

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

/** A narrow page's one row over the app. */
const row = (page: Page) => page.getByRole("button", { name: /^Menu/ });

const menu = (page: Page, screen: string) =>
  page.locator(`c-menu [data-screen="${screen}"]`);

/** By finger to a screen, through the closed menu where the page is narrow. */
async function goByTouch(page: Page, screen: string): Promise<void> {
  if (await row(page).isVisible()) {
    await row(page).tap();
  }
  await menu(page, screen).tap();
}

const saved = (page: Page) =>
  page.locator('[data-id="saved"]:visible', { hasText: "Saved" }).first();

/** What has the keyboard's place, once it has had a moment to be put on the heading. */
async function focusedAfterOpening(page: Page): Promise<string> {
  for (let n = 0; n < 50 && (await focused(page)) === ""; n++) {
    await page.waitForTimeout(100);
  }
  return focused(page);
}

/** Roots drawn, so the camp is there. */
const opened = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();

const cellsOf = async (page: Page): Promise<string[]> =>
  (await page.locator(BUILT_CELL).allInnerTexts()).map((text) => text.trim());

/** This camp's week is built and kept in this tab. */
async function keptWeek(page: Page, camp: string): Promise<void> {
  for (
    let n = 0;
    ((await keptIn(page, camp)).camp?.schedules.length ?? 0) === 0;
    n++
  ) {
    assert.ok(n < 100, "no week was ever kept");
    await page.waitForTimeout(100);
  }
}

/** Generated, saved in this tab, and settled. */
async function built(page: Page, camp = "medium"): Promise<string[]> {
  await page.locator(BUILT_CELL).first().waitFor();
  await keptWeek(page, camp);
  await page.waitForTimeout(1200);
  const cells = await cellsOf(page);
  assert.ok(cells.filter((text) => text !== "").length > 10);
  return cells;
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

const DESK: Size = { width: 1440, height: 900 };
const TABLET: Size = { width: 1024, height: 768, touch: true };
const PHONE: Size = { width: 390, height: 844, touch: true };
const GENERATE = '[data-id="generate"]';

/** What Settings asks that this page can't answer yet. */
const LEARNED = notYet(
  "LearnedController.getLearned",
  "LearnedController.getLearnedHistory"
);

const middle = async (what: Locator): Promise<{ x: number; y: number }> => {
  const box = await what.boundingBox();
  assert.ok(box);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

describe("the app, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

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

  it("drags by finger exactly what it drags by mouse", async () => {
    /** Each drag's request, as the door was asked it: a tile onto a cell, then a cell onto a cell. */
    const asked = async (size: Size): Promise<string[]> => {
      const all: string[] = [];
      await chrome.walked(size, async (page) => {
        await opened(page);
        await page.addInitScript(() => {
          const write = JSON.stringify;
          const sent: string[] = [];
          Object.assign(window, { sent });
          JSON.stringify = ((value: unknown, ...how: []) => {
            const text = write(value, ...how);
            if (
              typeof value === "object" &&
              value !== null &&
              "request" in value
            ) {
              sent.push(text);
            }
            return text;
          }) as typeof JSON.stringify;
        });
        await menu(page, "generatedSchedule").click();
        await page.locator(GENERATE).click();
        await built(page);
        const cells = page.locator(`${BUILT_CELL}[draggable=true]`);
        const tile = page.locator("c-build-palette [draggable=true]").nth(1);
        for (const from of [tile, cells.nth(0)]) {
          await page.reload();
          await cells.first().waitFor();
          await page.waitForTimeout(1200);
          await dragTo(page, from, cells.nth(from === tile ? 0 : 1), {
            byFinger: size.touch === true,
            nearlyThere: () =>
              picture(page, `9-dragged-by-finger-${String(all.length)}`)
          });
          await page.waitForFunction(
            () => (window as unknown as { sent: string[] }).sent.length > 0
          );
          all.push(
            ...(await page.evaluate(
              () => (window as unknown as { sent: string[] }).sent
            ))
          );
        }
      });
      return all;
    };
    const { width, height } = TABLET;
    const byMouse = await asked({ width, height });
    assert.equal(byMouse.length, 2);
    assert.notEqual(byMouse[0], byMouse[1]);
    assert.deepEqual(await asked(TABLET), byMouse);
  });

  it("takes a finger that scrolls, stretches, taps slowly or is cut off for what it is", () =>
    chrome.walked(TABLET, async (page) => {
      await opened(page);
      await goByTouch(page, "generatedSchedule");
      await page.locator(GENERATE).tap();
      await built(page);
      await page.evaluate(() => {
        const heard: string[] = [];
        Object.assign(window, { heard });
        for (const kind of [
          "dragstart",
          "drop",
          "dragend",
          "click",
          "contextmenu"
        ]) {
          document.addEventListener(kind, () => heard.push(kind));
        }
      });
      /**
       * What the page has heard since last asked. Chrome may answer a finger's event before the page
       * has run its listeners, so when something is expected, it waits (to a limit) until that many
       * events are there, and what is then wrong shows in the comparison, not as a wait that ran out.
       */
      const heard = async (...expected: string[]): Promise<string[]> => {
        if (expected.length > 0) {
          await page
            .waitForFunction(
              (count) =>
                (window as unknown as { heard: string[] }).heard.length >=
                count,
              expected.length,
              { timeout: 5000, polling: 25 }
            )
            .catch(() => undefined);
        }
        return page.evaluate(() =>
          (window as unknown as { heard: string[] }).heard.splice(0)
        );
      };
      const touch = await finger(page);
      const cells = page.locator(`${BUILT_CELL}[draggable=true]`);
      const from = await middle(cells.nth(0));
      const to = await middle(cells.nth(1));

      // Moved at once: a scroll, however long it stays.
      await touch.down(from);
      await touch.move({ x: from.x, y: from.y + 30 });
      await page.waitForTimeout(600);
      await touch.up();
      assert.deepEqual(await heard(), []);

      // Cut off by the system, over a cell that would take it: nothing is dropped.
      await touch.down(from);
      await page.waitForTimeout(400);
      await touch.move(to);
      // Meanwhile the browser's own long press waits.
      await touch.pressLong(to);
      await touch.cancel();
      assert.deepEqual(await heard("dragstart", "dragend"), [
        "dragstart",
        "dragend"
      ]);
      await touch.pressLong({ x: 5, y: 5 });
      assert.deepEqual(await heard("contextmenu"), ["contextmenu"]);

      // A second finger ends the drag, over a cell that would take it: nothing is dropped.
      await touch.down(from);
      await page.waitForTimeout(400);
      await touch.move(to);
      await touch.second(to, from);
      assert.deepEqual(await heard("dragstart", "dragend"), [
        "dragstart",
        "dragend"
      ]);
      // Nor does it pick anything up, however long both are held.
      await page.waitForTimeout(600);
      assert.deepEqual(await heard(), []);
      await touch.up();
      assert.deepEqual(await heard(), []);

      // Let go off the page, after a cell that would take it: nothing is dropped.
      await touch.down(from);
      await page.waitForTimeout(400);
      await touch.move(to);
      await touch.move({ x: -20, y: to.y });
      await touch.up();
      assert.deepEqual(await heard("dragstart", "dragend"), [
        "dragstart",
        "dragend"
      ]);

      // The handle that stretches a cell has the finger to itself.
      const handle = await page.evaluate(() => {
        const all = (root: ParentNode): Element[] =>
          [...root.querySelectorAll("*")].flatMap((el) => [
            el,
            ...(el.shadowRoot ? all(el.shadowRoot) : [])
          ]);
        const found = all(document).find((el) => {
          const box = el.getBoundingClientRect();
          return (
            getComputedStyle(el).touchAction === "none" &&
            box.width > 0 &&
            el.closest("[draggable=true]") !== null
          );
        });
        const box = found?.getBoundingClientRect();
        return box === undefined
          ? null
          : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      });
      assert.ok(handle, "no cell has a handle");
      await touch.down(handle);
      await page.waitForTimeout(600);
      await touch.up();
      assert.ok(!(await heard()).includes("dragstart"));

      // Held a little long without moving, a tap is still a tap.
      await page.keyboard.press("Escape");
      await heard();
      await touch.down(from);
      await page.waitForTimeout(400);
      await touch.up();
      assert.deepEqual(await heard("dragstart", "dragend", "click"), [
        "dragstart",
        "dragend",
        "click"
      ]);
    }));

  it("lets go of a finger's drag, dropping nothing, when what it carries is drawn away", () =>
    chrome.walked(TABLET, async (page) => {
      await opened(page);
      await goByTouch(page, "generatedSchedule");
      await page.locator(GENERATE).tap();
      await built(page);
      await page.evaluate(() => {
        const heard: string[] = [];
        Object.assign(window, { heard });
        for (const kind of ["dragstart", "drop", "dragend"]) {
          document.addEventListener(kind, () => heard.push(kind));
        }
        // What listens on the dragged cell itself (as a screen may), drawn away or not.
        Object.assign(window, { own: 0 });
        document.addEventListener("dragstart", (event) => {
          event.composedPath()[0]?.addEventListener("dragend", () => {
            (window as unknown as { own: number }).own++;
          });
        });
      });
      const touch = await finger(page);
      const week = weekOn(page, "generated-schedule");
      const cells = page.locator(`${BUILT_CELL}[draggable=true]`);
      const daily = page.getByRole("button", { name: "Daily", exact: true });
      const ghosts = (): Promise<number> =>
        page.evaluate(
          () => document.querySelectorAll("body > .dragged").length
        );
      /** What the screen shows and keeps: the week's cells, what Undo would undo, what the tab saved. */
      const result = async () => {
        await daily.click();
        await cells.first().waitFor();
        await page.waitForTimeout(800);
        const menu = week.within.locator(
          '[data-id="edit-menu"] [data-id="button"]'
        );
        await menu.first().click();
        const undo = await week.within
          .locator('[data-id="edit-menu"] [data-id="undo"]')
          .getAttribute("title");
        await menu.first().click();
        return {
          week: await week.all(),
          undo,
          kept: (await keptIn(page)).rows
        };
      };
      const before = await result();
      // Where a drop would take the cell out of the week, and where the redraw leaves the finger.
      const palette = await middle(page.locator("c-build-palette").first());
      for (const [how, end] of [
        ["lifted", () => touch.up()],
        ["cut off", () => touch.cancel()]
      ] as const) {
        for (const drawn of ["cell", "touched part of it"] as const) {
          const why = `${how}, ${drawn} drawn away`;
          await touch.down(await middle(cells.nth(0)));
          await page.waitForTimeout(400);
          await touch.move(palette);
          assert.equal(await ghosts(), 1, `${why}: nothing was picked up`);
          if (drawn === "cell") {
            // The week is drawn again by the mouse (another way of looking), and the cell is gone.
            await page
              .getByRole("button", { name: "Bunk", exact: true })
              .click();
          } else {
            // Only what the finger is on goes: the cell's own element stays.
            const gone = await page.evaluate(() => {
              const all = (root: ParentNode): Element[] =>
                [...root.querySelectorAll("*")].flatMap((el) => [
                  el,
                  ...(el.shadowRoot ? all(el.shadowRoot) : [])
                ]);
              const part = all(document).find(
                (el) =>
                  el.classList.contains("cell-inner") &&
                  el.parentElement?.getAttribute("draggable") === "true" &&
                  el.getClientRects().length > 0
              );
              part?.remove();
              return part !== undefined;
            });
            assert.ok(gone, `${why}: nothing to draw away`);
          }
          // The drag does not outlast it, though the finger is still down.
          await page.waitForFunction(
            () => document.querySelectorAll("body > .dragged").length === 0,
            undefined,
            { timeout: 5000, polling: 25 }
          );
          await end();
          const heard = await page.evaluate(() =>
            (window as unknown as { heard: string[] }).heard.splice(0)
          );
          assert.deepEqual(heard, ["dragstart", "dragend"], why);
          assert.equal(
            await page.evaluate(
              () => (window as unknown as { own: number }).own--
            ),
            1,
            `${why}: the dragged cell itself was not told`
          );
          if (drawn === "touched part of it") {
            // The week drawn anew gives the cell its part back.
            await page
              .getByRole("button", { name: "Bunk", exact: true })
              .click();
          }
          assert.deepEqual(await result(), before, `${why}: the week changed`);
        }
      }
      // And the next finger picks up as ever.
      await touch.down(await middle(cells.nth(0)));
      await page.waitForTimeout(400);
      assert.equal(await ghosts(), 1);
      await touch.up();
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

  it("keeps the terms out of Settings until they are this page's, with no blank left", async () => {
    const file = (name: string): string => readFileSync(name, "utf8");
    const [whole, html] = [
      file(path.join(versionIn(BUILT_FOR_WALKS), "app.js")),
      file(path.join(BUILT_FOR_WALKS, "try/medium/index.html"))
    ];
    const BLANKS = [
      "[WEBSITE]",
      "[EFFECTIVE DATE]",
      "[GOVERNING LAW]",
      "[SECURITY CONTACT]"
    ];
    /** Settings, with only these left blank, on a page that says the terms are its own, or doesn't. */
    const settings = (left: readonly string[], own: boolean, shown: boolean) =>
      chrome.walked(
        DESK,
        async (page) => {
          await opened(page);
          await menu(page, "learned").click();
          await page.locator('c-about [data-id="copyright"]').waitFor();
          const ways = page.getByRole("button", {
            name: /Terms of Use|AI Use Policy/
          });
          const about = page.locator("c-about");
          const says = await about.innerText();
          assert.equal(await ways.count(), shown ? 2 : 0, left.join());
          assert.equal(says.includes("The short version"), shown, left.join());
          assert.doesNotMatch(says, /\[[A-Z]/);
          if (shown) {
            await ways.first().click();
            await about.getByText("Effective filled.").waitFor();
          }
        },
        {
          allowed: LEARNED,
          start: async (page) => {
            await page.route("**/app.js", (route) =>
              route.fulfill({
                contentType: "text/javascript",
                body: BLANKS.filter((one) => !left.includes(one)).reduce(
                  (now, one) => now.replaceAll(one, "filled"),
                  whole
                )
              })
            );
            await page.route("**/medium/", (route) =>
              route.fulfill({
                contentType: "text/html",
                body: own
                  ? html.replace(/data-terms="[^"]*"/, 'data-terms="shown"')
                  : html
              })
            );
          }
        }
      );
    await settings([], true, true);
    await settings([], false, false);
    for (const one of BLANKS) {
      await settings([one], true, false);
    }
  });

  it("sets every built-in menu name on one line at 1440, with its tick", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      const tall = await page.locator("c-menu").evaluate((menu) => {
        const found: string[] = [];
        const rows = menu.shadowRoot?.querySelectorAll(".menu-action") ?? [];
        for (const row of rows) {
          const label = row.querySelector(".menu-label");
          if (label === null || row.getClientRects().length === 0) {
            continue;
          }
          const line = parseFloat(getComputedStyle(label).lineHeight);
          // Not "taller than": a line height that isn't a number must fail too.
          if (!(label.getBoundingClientRect().height <= line * 1.5)) {
            found.push(label.textContent.trim());
          }
        }
        return { found, count: rows.length };
      });
      assert.ok(
        tall.count > 10,
        `only ${String(tall.count)} menu rows were seen`
      );
      assert.deepEqual(tall.found, []);
      await picture(page, "12-menu-one-line");
    }));

  it("says in Settings only what is so on this page", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await menu(page, "learned").click();
        const all = page.locator('[data-screen="learned"]:visible').last();
        await page.getByRole("button", { name: "Getting started" }).click();
        await picture(page, "11-settings");
        const says = await all.innerText();
        for (const untrue of [
          /Salesforce/,
          /AppExchange/,
          /\badmin/i,
          /connect/i,
          /\bAI\b|artificial/,
          /export/i,
          /uninstall/i,
          /isn't here yet/
        ]) {
          assert.doesNotMatch(says, untrue);
        }
        // The steps that work here: the walks by mouse are their clicks (last-year.test.ts has the first, choices.test.ts the electives').
        assert.deepEqual(
          await page.locator("c-guide [data-click]").allInnerTexts(),
          [
            "▾",
            "New Season",
            "Create Season",
            "Roots",
            "Import Last Year",
            "Sample camp (made up).xlsx",
            "Generated Schedule",
            "Generate a Schedule",
            "Electives",
            "Import a List",
            "Sample electives (made up).csv",
            "Elective Seats",
            "Build",
            "Import Choices",
            "Sample choices (made up).csv",
            "Assign Seats",
            "Finalize",
            "Generated Schedule",
            "Publish"
          ]
        );
        assert.equal(
          await page.locator("c-about .notes-rule").isVisible(),
          false
        );
        const about = await page.locator("c-about").innerText();
        assert.ok(about.includes("The preview starts over after a day."));
        assert.doesNotMatch(about, /you close/);
        // Its parts are the ones whose licences the page gives, all of them.
        const parts = await page
          .locator('c-about [data-id="parts"] li')
          .allInnerTexts();
        const licences = await page.evaluate(async () =>
          (
            await fetch(
              new URL(
                "licences.txt",
                document.querySelector<HTMLScriptElement>(
                  "script[src*='app.js']"
                )?.src ?? ""
              )
            )
          ).text()
        );
        assert.deepEqual(
          parts.map((part) => part.replace(/ \([^(]*\)$/, "")),
          `\n${licences}`
            .split(`\n${"-".repeat(72)}\n`)
            .map((one) => /^\s*(.*), in /.exec(one)?.[1])
        );
        assert.match(
          (await page
            .locator('[data-id="licence-text"]')
            .getAttribute("href")) ?? "",
          /^\.\.\/v\/[0-9a-f]{12}\/licences\.txt$/
        );
      },
      { allowed: LEARNED }
    ));

  it("changes the camp's words, so every screen says them at once, and after a reload", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "campWords").click();
      const box = page.locator(
        'input[data-term="Group"][data-field="singular"]'
      );
      await box.waitFor();
      assert.equal(await box.inputValue(), "Bunk");
      await box.fill("Cabin");
      await box.press("Enter");
      await saved(page).waitFor();
      await picture(page, "30-camp-words-changed");
      // Every screen uses it at once: the menu's, and the screen's own.
      await menu(page, "groups").getByText("Cabins").first().waitFor();
      await menu(page, "groups").click();
      await page
        .locator('[data-screen="groups"]:visible')
        .getByText("Cabins")
        .first()
        .waitFor();
      await picture(page, "31-camp-words-on-a-screen");
      await page.reload();
      await menu(page, "groups").getByText("Cabins").first().waitFor();
      await menu(page, "campWords").click();
      assert.equal(await box.inputValue(), "Cabin");
    }));

  it("says what Shoresh learned: nothing at first, then each answer, changed, forgotten and brought back", async () => {
    const rows = [
      ["kind|Lunch 1", "recurring"],
      ["kind|Lunch 2", "recurring"],
      ["kind|Swim", "activity"],
      ["deleted|Activity||Riflery", "deleted"]
    ].map(([question, answer], at) => ({
      kind: "learned",
      id: `learned-0000000${String(at + 1)}`,
      row: {
        id: `learned-0000000${String(at + 1)}`,
        question,
        answer,
        shape: null,
        fromSuggestion: false,
        fromLearned: false,
        guess: null,
        savedAt: `2026-07-03T12:0${String(at)}:00.000Z`,
        answeredOn: "2026-07-03",
        byYou: true,
        byName: null,
        inBin: false
      }
    }));
    const learned = (page: Page) =>
      page.locator('[data-screen="learned"]:visible c-learned').last();
    await chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "learned").click();
      await learned(page).locator('[data-id="empty"]').waitFor();
      await picture(page, "40-learned-empty");
    });
    await chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await menu(page, "learned").click();
        const shown = learned(page).locator('[data-id="lines"] > li');
        await shown.first().waitFor();
        await picture(page, "41-learned-rows");
        const titles = (): Promise<string[]> =>
          learned(page).locator('[data-id="title"]').allInnerTexts();
        const before = await titles();
        assert.ok(before.length >= 3, before.join());
        // Change one answer, and undo it.
        const swim = learned(page).locator("li", { hasText: "Swim" }).first();
        await swim.locator('[data-id="change"]').click();
        await swim.locator('[data-id="choice"]').first().click();
        await swim.locator('[data-id="save"]').click();
        await learned(page).locator('[data-id="undo"]').first().waitFor();
        await picture(page, "42-learned-changed");
        await learned(page).locator('[data-id="undo"]').first().click();
        await learned(page).locator('[data-id="undo"]').first().waitFor({
          state: "detached"
        });
        // Forget one: it is kept as forgotten, and still is after a reload.
        const riflery = learned(page)
          .locator("li", { hasText: "Riflery" })
          .first();
        await riflery.locator('[data-id="forget"]').click();
        await learned(page).locator('[data-id="undo"]').first().waitFor();
        await picture(page, "43-learned-forgotten");
        await page.reload();
        await shown.first().waitFor();
        // Still there as forgotten, kept in the history, with no Forget left to press.
        const gone = learned(page)
          .locator("li", { hasText: "Riflery" })
          .first();
        await gone.waitFor();
        assert.match(await gone.innerText(), /Can come back/);
        assert.equal(await gone.locator('[data-id="forget"]').count(), 0);
        await picture(page, "44-learned-after-reload");
      },
      {
        start: (page, url) => keepFirst(page, url + EMPTY_PAGE, rows)
      }
    );
  });

  it("marks what an import guessed on its screen, and keeps the mark through a rename, until Looks right or a real change", async () => {
    const guess = (id: string, record: string, field: string, at: number) => ({
      kind: "learned",
      id,
      row: {
        id,
        question: `guessed|old|x|x|x|${field}|${record}`,
        answer: "x",
        shape: null,
        fromSuggestion: false,
        fromLearned: false,
        guess: `${record}|${field}`,
        savedAt: `2026-07-03T12:0${String(at)}:00.000Z`,
        answeredOn: "2026-07-03",
        byYou: true,
        byName: null,
        inBin: false
      }
    });
    const rows = [
      guess("learned-00000001", "g00", "division", 1),
      guess("learned-00000002", "g01", "division", 2),
      guess("learned-00000003", "loc0", "fits", 3)
    ];
    await chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        const marks = page.locator('[data-id="guess"]:visible');
        const marksLeft = async (n: number): Promise<void> => {
          for (
            let tries = 0;
            tries < 60 && (await marks.count()) !== n;
            tries++
          ) {
            await page.waitForTimeout(250);
          }
          assert.equal(await marks.count(), n);
        };
        await menu(page, "groups").click();
        await marks.first().waitFor();
        assert.equal(await marks.count(), 2);
        await picture(page, "50-guessed-on-a-screen");
        // A rename around a guess is no say on it: both marks stay.
        await menu(page, "divisions").click();
        const names = page.locator(
          '[data-screen="divisions"]:visible lightning-input input'
        );
        await names.first().waitFor();
        await names.first().fill("Juniors");
        await names.first().press("Enter");
        await saved(page).waitFor();
        await menu(page, "groups").click();
        await marks.first().waitFor();
        assert.equal(await marks.count(), 2);
        // Looks right on one: only that mark goes.
        await marks.first().locator('[data-id="guess-mark"]').click();
        await marks.first().locator('[data-id="looks-right"]').click();
        await marksLeft(1);
        await picture(page, "51-looks-right");
        // A real change to the number it guessed: that mark goes too.
        await menu(page, "locations").click();
        await marks.first().waitFor();
        const fit = page
          .locator(
            '[data-screen="locations"]:visible td:has([data-guess-field="fits"]) input'
          )
          .first();
        await fit.fill("9");
        await fit.press("Enter");
        await saved(page).waitFor();
        await marksLeft(0);
        await page.reload();
        await menu(page, "groups").click();
        await marks.first().waitFor();
        assert.equal(await marks.count(), 1);
      },
      {
        start: (page, url) => keepFirst(page, url + EMPTY_PAGE, rows)
      }
    );
  });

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
