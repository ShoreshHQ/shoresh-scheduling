/** The bar above a schedule in a real browser: one line, and what never moves (Greg 2026-12-25). */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { picture, useChrome, resize, type Size } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

const DESK: Size = { width: 1440, height: 900 };

interface Part {
  readonly left: number;
  readonly right: number;
  readonly middle: number;
}
/** Each part of the bar on screen, in order. A message at the window's foot (fixed) is not on the bar. */
const parts = (page: Page): Promise<Part[]> =>
  page.locator(".bar:visible > *:not([hidden])").evaluateAll((all) =>
    all
      .filter((part) => getComputedStyle(part).position !== "fixed")
      .map((part) => {
        const box = part.getBoundingClientRect();
        return {
          left: Math.round(box.left),
          right: Math.round(box.right),
          middle: Math.round(box.top + box.height / 2)
        };
      })
  );
const lines = (all: readonly Part[]): number =>
  new Set(all.map(({ middle }) => Math.round(middle / 10))).size;

/** How far the bar's last part goes past the bar's own margin. */
const pastMargin = (within: Locator): Promise<number> =>
  pastItsMargin(within.locator('[data-id="rail"]'));
const pastItsMargin = (bar: Locator): Promise<number> =>
  bar.evaluate((rail) => {
    const { right } = rail.getBoundingClientRect();
    const margin = parseFloat(getComputedStyle(rail).paddingRight);
    const last = rail.lastElementChild?.getBoundingClientRect();
    return (last?.right ?? right) - (right - margin);
  });

/** A view by its button, or from the drop-down a narrow bar folds them into. */
async function showView(within: Locator, name: string): Promise<void> {
  const views = within.locator(".bar-views");
  const button = views.locator("[data-view]:visible").getByText(name);
  if (await button.isVisible()) {
    await button.click();
    return;
  }
  await views.locator('[data-id="view-picker"] [data-id="button"]').click();
  await views.getByRole("menuitemradio", { name, exact: true }).click();
}

/** Whether a name on the bar is drawn whole. */
const isWhole = (name: Locator): Promise<boolean> =>
  name.evaluate(
    (word) => word.clientWidth > 0 && word.scrollWidth <= word.clientWidth
  );

/** The room left beside the green button's word. */
const besideTheGreen = (within: Locator) =>
  within.locator("button.scheduler-item_primary").evaluate((button) => {
    const word = button.querySelector(".label")?.getBoundingClientRect();
    return button.getBoundingClientRect().right - (word?.right ?? 0);
  });

/** The words of what has focus, however deep. */
const focusedWord = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => {
    let on = document.activeElement;
    while (on?.shadowRoot?.activeElement) {
      on = on.shadowRoot.activeElement;
    }
    return on?.textContent.trim();
  });

async function built(page: Page) {
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  const week = weekOn(page, "generated-schedule");
  await week.cells.first().waitFor();
  await page.waitForTimeout(1200);
  return week;
}

/** Its engine doesn't load, so a week that was never built can't be opened. */
const WITHOUT_THE_CORE = {
  start: async (page: Page): Promise<void> => {
    await page.route("**/engine.wasm", (route) =>
      route.fulfill({ contentType: "application/wasm", body: "broken" })
    );
    await page.addInitScript(() => {
      // Its code and what went wrong are said there: new each time.
      console.error = () => undefined;
    });
  }
};

describe("the bar above a schedule, walked", () => {
  const chrome = useChrome();

  /** The bar as it is, then after a copy has put its message there. */
  async function withAndWithout(page: Page, within: Locator) {
    const before = await parts(page);
    await within.locator("c-schedule-grid [data-cell]").nth(12).focus();
    await page.keyboard.press("ControlOrMeta+c");
    await within
      .getByText(/^Copied /)
      .first()
      .waitFor();
    return { before, after: await parts(page) };
  }

  it("is one line at every width, and a message moves nothing", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { within } = await built(page);
        for (const width of [1920, 1440, 1280, 1024, 900, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          const { before, after } = await withAndWithout(page, within);
          assert.equal(lines(before), 1, String(width));
          assert.deepEqual(after, before, String(width));
          assert.ok(
            before.every(({ left, right }) => left >= 0 && right <= width),
            `${String(width)}: ${JSON.stringify(before)}`
          );
        }
      },
      { at: "try/medium/" }
    ));

  for (const key of ["small", "medium"] as const) {
    it(`keeps every bar inside its margin and answering at the narrowest window, in the ${key} camp`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          const past: Record<string, number> = {};
          const isPast = (over: number): boolean => over > 0.5;
          const bar = page.locator('.bar[data-id="rail"]:visible');
          const narrow = async (screen: string): Promise<void> => {
            for (const width of [1440, 768] as const) {
              await resize(page, { width, height: 900 });
              const edit = page.locator(
                '[data-id="edit-menu"]:visible > [data-id="button"]'
              );
              await page.waitForTimeout(500);
              const name = `${screen}-${key}-${String(width)}`;
              await picture(page, `margin-${name}`);
              // Pressed by key, as one past the edge is out of the mouse's reach.
              await edit.press("Enter");
              await page
                .locator('[data-id="edit-menu"]:visible [aria-expanded="true"]')
                .first()
                .waitFor();
              await page.keyboard.press("Escape");
              past[name] = await pastItsMargin(bar);
            }
            // The measure sees a last part that is one pixel past.
            const byOne = 1 - (past[`${screen}-${key}-768`] ?? 0);
            await bar.evaluate((rail, more) => {
              (rail.lastElementChild as HTMLElement).style.translate =
                `${String(more)}px`;
            }, byOne);
            assert.ok(isPast(await pastItsMargin(bar)), screen);
            await bar.evaluate((rail) => {
              (rail.lastElementChild as HTMLElement).style.translate = "";
            });
            await resize(page, DESK);
          };
          await built(page);
          await narrow("generated");
          // The small camp has no electives, so no seats and no bar for them.
          if (key === "medium") {
            await go(page, "electiveSeats");
            await page.locator('[data-id="primary"]:visible').click();
            await page
              .locator('[data-id="status"]:visible')
              .getByText(/^\d+ of \d+ placed\.$/)
              .waitFor();
            await narrow("seats");
          }
          await go(page, "specialEvents");
          const day = page
            .locator('[data-id="special-days"] tr[data-row]')
            .last()
            .locator("input")
            .first();
          await day.fill("Color War");
          await day.press("Enter");
          await page
            .getByRole("button", {
              name: /Color War.*details|Details.*Color War/i
            })
            .first()
            .click();
          await page.locator('[data-id="open-schedule"]').click();
          await weekOn(page, "special-schedule").cells.first().waitFor();
          await narrow("special");
          console.log("past the margin", JSON.stringify(past));
          assert.deepEqual(
            Object.entries(past).filter(([, over]) => isPast(over)),
            []
          );
        },
        { at: `try/${key}/` }
      ));
  }

  it("keeps a mark wholly inside its button, level with the word and clear of it", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { within, out, cells } = await built(page);
        const bar = await parts(page);
        await out.publish();
        const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]');
        await yes.or(out.published).first().waitFor();
        if (await yes.isVisible()) {
          await yes.click();
        }
        await out.published.waitFor();
        await cells.nth(12).focus();
        await page.keyboard.press("Delete");
        const marks = within.locator(".bar .scheduler-item_marks > .mark");
        await marks.first().waitFor();
        // Only Publish has one: Build carries none (Greg, 2026-12-26), and its word sits as Edit's.
        assert.equal(await marks.count(), 1);
        assert.equal(
          await within
            .locator(
              '.bar [data-id="build-menu"] .mark, .bar [data-id="build-menu"] .scheduler-item_marks'
            )
            .count(),
          0,
          "Build has no mark"
        );
        assert.deepEqual(await parts(page), bar, "the marks moved nothing");
        for (const width of [1920, 1440, 1100, 900, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          await picture(page, `marks-${String(width)}`);
          // One at a time: read all at once, only one screen part's marks are found.
          const gaps = await Promise.all(
            (await marks.all()).map((mark) =>
              mark.evaluate((dot) => {
                const button = dot.parentElement;
                const word = button?.querySelector(".label");
                const [at, edge, text] = [dot, button, word].map(
                  (each) => each?.getBoundingClientRect() ?? new DOMRect()
                );
                const middle = (box = new DOMRect()): number =>
                  box.top + box.height / 2;
                return {
                  edge: (at?.left ?? 0) - (edge?.left ?? 0),
                  word: (text?.left ?? 0) - (at?.right ?? 0),
                  level: Math.abs(middle(at) - middle(text))
                };
              })
            )
          );
          assert.equal(gaps.length, 1, String(width));
          for (const { edge, word, level } of gaps) {
            const said = `${String(width)}: ${JSON.stringify(gaps)}`;
            assert.ok(edge >= 3 && word >= 3 && level <= 1, said);
          }
          const row = await parts(page);
          assert.equal(lines(row), 1, String(width));
          assert.ok(
            row.every(({ left, right }) => left >= 0 && right <= width),
            `${String(width)}: ${JSON.stringify(row)}`
          );
          const past = await pastMargin(within);
          assert.ok(past <= 0.5, `${String(width)}: ${String(past)} too wide`);
        }
      },
      { at: "try/medium/" }
    ));

  it("is one line inside its margin over a saved version too", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { out } = await built(page);
        await out.publish();
        const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]');
        await yes.or(out.published).first().waitFor();
        if (await yes.isVisible()) {
          await yes.click();
        }
        await out.published.waitFor();
        await go(page, "schedules");
        const saved = page.locator("c-schedules");
        await saved.locator("c-schedule-grid").first().waitFor();
        for (const width of [1920, 1440, 1100, 900, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          await picture(page, `saved-bar-${String(width)}`);
          assert.equal(lines(await parts(page)), 1, String(width));
          const past = await pastMargin(saved);
          assert.ok(past <= 0.5, `${String(width)}: ${String(past)} too wide`);
        }
      },
      { at: "try/medium/" }
    ));

  it("shows every menu's arrow and the week whole at the narrowest window, and keeps focus as it folds", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { within } = await built(page);
        const bar = within.locator('[data-id="rail"]');
        await bar.locator('[data-view="day"]').focus();
        for (const width of [900, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          const at = String(width);
          assert.equal(await focusedWord(page), "Daily", at);
          const menus = bar.locator('button[aria-haspopup="menu"]:visible');
          // At 900 the days are still buttons; at 768 they are folded into a menu of their own.
          assert.equal(await menus.count(), width === 768 ? 5 : 4, at);
          for (const menu of await menus.all()) {
            const arrow = await menu
              .locator(".scheduler-chevron")
              .boundingBox();
            assert.ok(arrow && arrow.width >= 10, `${at}: its arrow`);
          }
          assert.ok(
            await isWhole(within.locator('[data-id="week"] .label').first()),
            `${at}: the week's name is whole`
          );
          // A focus ring is 4 px outside its button: it never reaches the next word.
          const boxes = await Promise.all(
            (await menus.all()).map(async (menu) => ({
              button: await menu.boundingBox(),
              word: await menu.locator(".label").boundingBox()
            }))
          );
          const clear = boxes.slice(1).map(({ word }, n) => {
            const before = boxes[n]?.button;
            return (word?.x ?? 0) - ((before?.x ?? 0) + (before?.width ?? 0));
          });
          assert.ok(
            clear.every((gap) => gap >= 4),
            `${at}: ${JSON.stringify(clear)} between the menus`
          );
          const beside = await besideTheGreen(within);
          assert.ok(beside >= 6, `${at}: ${String(beside)} beside Publish`);
          await picture(page, `folded-${at}`);
        }
      },
      { at: "try/medium/" }
    ));

  it("has every arrow beside its word", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { within } = await built(page);
        const menus = within.locator(
          '[data-id="rail"] button[aria-haspopup="menu"]:visible'
        );
        for (const width of [1440, 1024, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          for (const menu of await menus.all()) {
            const word = await menu.locator(".label").boundingBox();
            const arrow = await menu
              .locator(".scheduler-chevron")
              .boundingBox();
            assert.ok(word && arrow);
            assert.ok(arrow.x >= word.x + word.width, String(width));
          }
        }
      },
      { at: "try/medium/" }
    ));

  it("never loses its last part to a long name at the narrowest window: the name gives way", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await go(page, "specialEvents");
        const rows = page.locator('[data-id="special-days"] tr[data-row]');
        const name = rows.last().locator("input").first();
        await name.fill("The Whole Camp's Color War Breakout");
        await name.press("Enter");
        await page
          .getByRole("button", {
            name: /Details.*Color War|Color War.*details/i
          })
          .first()
          .click();
        await page.locator('[data-id="open-schedule"]').first().click();
        const plan = page.locator("c-special-schedule");
        await plan.locator("c-schedule-grid").first().waitFor();
        for (const width of [900, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          await picture(page, `special-bar-${String(width)}`);
          const shown = await plan.locator(".plan-name").boundingBox();
          assert.ok(shown && shown.width >= 48, "some of its name shows");
          const past = await pastMargin(plan);
          assert.ok(past <= 0.5, `${String(width)}: ${String(past)} too wide`);
        }
      },
      { at: "try/medium/" }
    ));

  it("says which week for a camp with several programs too: the program's name gives way", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { within } = await built(page);
        // The trial copy can't open a week of two programs yet, so a second picker is stood in for:
        // the week's own button, with a program's name.
        await within
          .locator('c-rail-picker[data-id="week"]')
          .evaluate((week) => {
            const pop =
              week.shadowRoot?.querySelector("c-rail-pop")?.shadowRoot;
            const button = pop?.querySelector("button")?.cloneNode(true);
            const label = (button as Element).querySelector(".label");
            if (!pop || !button || !label) {
              throw new Error("the week has no button to copy");
            }
            label.textContent = "Specialty Camps";
            const program = week.cloneNode(false) as HTMLElement;
            program.dataset["id"] = "program";
            program.classList.add("scheduler-first-pick");
            program.append(button);
            week.before(program);
          });
        const menus = within.locator(
          '[data-id="rail"] button[aria-haspopup="menu"]:visible'
        );
        for (const width of [1024, 900, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          await picture(page, `programs-${String(width)}`);
          const past = await pastMargin(within);
          assert.ok(past <= 1, `${String(width)}: ${String(past)} too wide`);
          // Only the narrowest folds the days and the views into menus of their own.
          if (width === 768) {
            assert.equal(await menus.count(), 7, "every menu is there");
          }
          const week = within.locator('[data-id="week"] .label').first();
          assert.ok(await isWhole(week), `${String(width)}: which week`);
          const program = within.locator(".scheduler-first-pick button");
          const after = await week.boundingBox();
          const before = await program.boundingBox();
          const clear =
            (after?.x ?? 0) - ((before?.x ?? 0) + (before?.width ?? 0));
          assert.ok(clear >= 4, `${String(width)}: ${String(clear)} apart`);
          // The program's name begins.
          const name = await program.locator(".label").boundingBox();
          assert.ok((name?.width ?? 0) >= 24, String(width));
        }
        // With room for it, a long week's name is whole before the program's is.
        const long = within.locator('[data-id="week"] .label').first();
        await long.evaluate((label) => {
          label.textContent = "Week 1: Opening Days";
        });
        await resize(page, { width: 768, height: 900 });
        await page.waitForTimeout(500);
        await picture(page, "programs-long-768");
        assert.ok(await isWhole(long), "the long week's name");
      },
      { at: "try/medium/" }
    ));

  it("says a cut name in full once the keys are on it", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { within } = await built(page);
        await showView(within, "Bunk");
        await resize(page, { width: 768, height: 900 });
        await page.waitForTimeout(500);
        const bunk = within.locator('[data-id="group-picker"]');
        // No name in the camp is too long for this window: the picker is given one that is.
        await bunk.locator("c-rail-pop").evaluate((pop) => {
          Object.assign(pop, {
            label: "The Oldest Bunk of the Senior Division, Session Two"
          });
        });
        await page.waitForTimeout(300);
        assert.equal(await isWhole(bunk.locator(".label")), false);
        await within.locator('[data-id="week"] [data-id="button"]').focus();
        await page.keyboard.press("Tab");
        const whole = bunk.locator('[data-id="whole"]');
        await whole.waitFor();
        await picture(page, "whole-name-768");
        const box = await whole.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= 768);
        const name = await whole.innerText();
        assert.equal(await bunk.locator(".label").innerText(), name);
      },
      { at: "try/medium/" }
    ));

  it("shows why a week can't be opened, whole, in the bar's free room", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await go(page, "generatedSchedule");
        const refusal = page.locator("c-bar-note.scheduler-refusal:visible");
        await refusal.waitFor();
        await picture(page, "refusal-1440");
        const words = refusal.locator(".words");
        assert.match(await refusal.innerText(), /couldn't be opened\..+/s);
        assert.ok(await isWhole(words), await refusal.innerText());
      },
      WITHOUT_THE_CORE
    ));

  it("says all of a refusal on a special event's bar, or at the window's foot, and moves nothing", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const hours = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
        const manyRows = [
          "Time,Red,Gold",
          ...hours.map((h) => `${String(h)}:00 - ${String(h)}:45,Swim,Relay`)
        ].join("\n");
        await go(page, "specialEvents");
        const rows = page.locator('[data-id="special-events"] tr[data-row]');
        const name = rows.last().locator("input").first();
        await name.fill("Sports Day");
        await name.press("Enter");
        await page
          .getByRole("button", { name: /Details.*Sports|Sports.*details/i })
          .first()
          .click();
        await page.locator('[data-id="open-schedule"]').first().click();
        const plan = page.locator("c-special-schedule");
        const file = plan.locator('[data-id="import-file"]');
        await file.setInputFiles({
          name: "sports-day.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(manyRows)
        });
        await plan.locator("c-schedule-grid [data-cell]").first().waitFor();
        await page.waitForTimeout(3000);
        for (const width of [1440, 1024, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          const before = await parts(page);
          await file.setInputFiles({
            name: "picture.png",
            mimeType: "image/png",
            buffer: Buffer.from("not a schedule")
          });
          const refusal = plan.locator('[data-id="error"]');
          await refusal.waitFor();
          await page.waitForTimeout(300);
          await picture(page, `special-refused-${String(width)}`);
          assert.deepEqual(await parts(page), before, "nothing moved");
          const at = String(width);
          assert.ok(await isWhole(refusal.locator(".words")), `${at}: whole`);
          const box = await refusal.boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= width, at);
          assert.ok(box.y >= 0 && box.y + box.height <= 900, at);
          // It stays on the bar while it is whole on the two lines its place gives it (Greg,
          // 2026-12-30: even gaps, two lines), else it goes to the foot.
          if (box.y < 600) {
            // On the bar, inside it.
            const rail = await plan.locator('[data-id="rail"]').boundingBox();
            assert.ok(
              rail &&
                box.y >= rail.y &&
                box.y + box.height <= rail.y + rail.height + 1,
              `${at}: on the bar, inside it`
            );
          }
        }
        // With it there, no cell the keys reach is under it (WCAG 2.4.11).
        for (const width of [1024, 768] as const) {
          await resize(page, { width, height: 600 });
          await page.waitForTimeout(500);
          const cells = plan.locator("c-schedule-grid [data-cell]");
          const count = await cells.count();
          assert.ok(count >= 20, "a day longer than the window");
          for (let at = 0; at < count; at += 1) {
            await cells.nth(at).focus();
            const cell = await cells.nth(at).boundingBox();
            const note = await plan.locator('[data-id="error"]').boundingBox();
            assert.ok(cell && note);
            // At the foot, no cell is under it; on the bar it is above them all.
            if (note.y > 400) {
              assert.ok(
                cell.y + cell.height <= note.y,
                `${String(width)}: cell ${String(at)} is under the refusal`
              );
            } else {
              // On the bar: above every cell, and whole there.
              assert.ok(
                note.y + note.height <= cell.y,
                `${String(width)}: the refusal on the bar is over cell ${String(at)}`
              );
            }
          }
          await picture(page, `special-refused-focus-${String(width)}`);
        }
      },
      { at: "try/medium/" }
    ));

  it("gives its place to the newest message, whole, and still has the older one read out", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const week = await built(page);
        const { within } = week;
        await week.choose("build-menu", '[data-id="rainy-day"]');
        await within
          .locator('[data-id="build-menu"] [data-id^="rainy-day-"]')
          .first()
          .click();
        const older = within.locator('[data-id="tool-notice"]');
        await older.waitFor();
        // A message that comes by itself, as a save's does, while the keys are on this one's Undo:
        // the Undo stays until they leave it.
        await older.locator("button").focus();
        // Its button is whole, in the message's place or with it at the window's foot (WEEK-6.4).
        const note = await older.boundingBox();
        const undo = await older.locator("button").boundingBox();
        assert.ok(
          note &&
            undo &&
            undo.x >= note.x - 1 &&
            undo.x + undo.width <= note.x + note.width + 1,
          JSON.stringify({ note, undo })
        );
        await within
          .locator("c-week-editor")
          .evaluate((editor: HTMLElement & { say(words: string): void }) => {
            editor.say("Saved again.");
          });
        await page.waitForTimeout(300);
        assert.equal(await focusedWord(page), "Undo");
        assert.ok(await older.locator("button").isVisible(), "Undo is there");
        await within.locator("c-schedule-grid [data-cell]").nth(12).focus();
        await page.keyboard.press("ControlOrMeta+c");
        const newer = within.locator('[data-id="notice"]');
        await newer.waitFor();
        await page.waitForTimeout(200);
        await picture(page, "two-messages");
        // Greg chose even gaps on 2026-12-30 ("A: even gaps"): the message's place is the bar's last
        // gap, as wide as the others (fold-menu-walk checks that, and that nothing moves), on two
        // lines. Words past them end in "…" and are whole on keyboard focus, on a tap and on hover.
        const words = newer.locator('[data-id="words"]');
        // "Copied ..." is whole on its two lines.
        assert.equal(
          await words.evaluate(
            (one) =>
              one.scrollWidth <= one.clientWidth &&
              one.scrollHeight <= one.clientHeight + 1
          ),
          true,
          "the newest is whole"
        );
        const box = await older.boundingBox();
        assert.ok(box && box.width <= 1, "the older is only read out");
        assert.equal(await older.locator("button").isVisible(), false);
      },
      { at: "try/medium/" }
    ));

  it("shows what was just pressed after a Rebuild, its Undo still in Edit", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const week = await built(page);
        const { within } = week;
        await week.choose("build-menu", '[data-id="build-Rebuild"]');
        const undo = within.locator('[data-id="start-over-undo"]');
        await undo.waitFor();
        await within.locator("c-schedule-grid [data-cell]").nth(12).focus();
        await page.keyboard.press("ControlOrMeta+c");
        const newer = within.locator('[data-id="notice"]');
        await newer.waitFor();
        await page.waitForTimeout(200);
        assert.equal(await undo.isVisible(), false, "the newest has the place");
        await within
          .locator('[data-id="edit-menu"] [data-id="button"]')
          .first()
          .click();
        const row = within.locator('[data-id="undo"]');
        await row.waitFor();
        assert.equal(await row.getAttribute("title"), "Undo: Rebuilt Week 1");
        await picture(page, "undo-rebuild");
        await row.click();
        await within.getByText("Undone: Rebuilt Week 1.").first().waitFor();
      },
      { at: "try/medium/" }
    ));

  it("lists each group's changes of area in Build, most first, at a desk's width and the narrowest", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const week = await built(page);
        const movement = week.within.locator('[data-id="movement"]');
        const rows = movement.locator(".moves:visible");
        for (const width of [1440, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          await week.choose("build-menu", '[data-id="movement"]');
          await rows.first().waitFor();
          await rows.first().click();
          const day = movement.locator(".moves-day:visible");
          await day.first().waitFor();
          await page.mouse.move(2, 2);
          const lines = await day.allInnerTexts();
          const sum = lines
            .map((line) => Number(line.split("\n").at(-1)))
            .reduce((all, n) => all + n, 0);
          await picture(page, `movement-${String(width)}`);
          const said = await rows.evaluateAll((all) =>
            all.map((row) => {
              const { left, right } = row.getBoundingClientRect();
              const total = row.querySelector("b")?.textContent;
              return { left, right, total: Number(total) };
            })
          );
          const about = `${String(width)}: ${JSON.stringify(said)}`;
          const totals = said.map(({ total }) => total);
          assert.equal(sum, said[0]?.total, `${about}: ${lines.join()}`);
          assert.ok(said.length > 1 && totals.every((n) => n >= 2), about);
          assert.deepEqual(
            totals,
            totals.toSorted((a, b) => b - a),
            about
          );
          assert.ok(
            said.every(({ left, right }) => left >= 0 && right <= width),
            about
          );
          // Another opens in its place; a menu's row, by the keys too.
          await rows.nth(1).focus();
          await page.keyboard.press("Enter");
          assert.deepEqual(
            await rows.evaluateAll((all) =>
              all.flatMap((row, n) =>
                row.getAttribute("aria-expanded") === "true" ? [n] : []
              )
            ),
            [1],
            about
          );
          // One of its days goes to that bunk's schedule, on that day.
          const bunk = await rows.nth(1).locator("span").first().innerText();
          await day.first().click();
          const cell = week.within.locator("c-schedule-grid [data-cell]:focus");
          await cell.waitFor();
          assert.ok(
            (await week.within.locator(".bar-choice").innerText()).includes(
              bunk
            ),
            `${bunk}'s own schedule`
          );
          await page.reload();
          await week.cells.first().waitFor();
        }
      },
      { at: "try/medium/" }
    ));

  it("moves nothing with the view", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const { within } = await built(page);
        for (const width of [1440, 900, 768] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(500);
          const daily = await parts(page);
          for (const view of ["Bunk", "Activity"]) {
            await showView(within, view);
            await page.waitForTimeout(400);
            assert.deepEqual(await parts(page), daily, view);
          }
          await showView(within, "Daily");
        }
      },
      { at: "try/medium/" }
    ));
});
