/**
 * A cell joined across the bunks keeps its name in view, centred in the part in view, in the Medium Camp
 * a visitor opens: on Tuesday at Period 5 every bunk has the elective set at once, one cell across all 22, and its name must be on
 * the screen however far the week is scrolled sideways, from a large window to the smallest.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { BUILT } from "../build.ts";
import { picture, useChrome, resize, type Width } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

/** Wide to narrow: the screen sizes a camp person uses. */
const WIDTHS = [1440, 1024, 768] as const;
/**
 * How far a name's middle may be from the middle of what is in view, in px. The name's box is one
 * width at every scroll, but the part in view is not: the grid's own 15 px padding is in view at
 * rest (left) and at the far end (right) and not between, so the view's middle moves by up to
 * 15 px while the box's follows only half that. Measured (1440 wide): 4.0 at rest, 3.5 scrolled
 * to the middle, 2.0 at the far end; no one width of box does better than about 3 at all three, so
 * the cap is the measured 4.0 plus rounding, not the 12 px the padding itself would allow.
 */
const TOLERANCE = 4.1;
const AT = ["left", "middle", "right"] as const;
/**
 * Less of a cell than this in view has no room for any of a name: its words are inset 6 px from each
 * side (measured at 768, where Color War's sliver was 0.64 px).
 */
const LEAST_SEEN = 12;

interface Box {
  readonly left: number;
  readonly right: number;
  readonly height: number;
}

/** A name of 163 characters: at the narrowest window it needs lines, and none may run out of view. */
const LONG =
  "Electives for every bunk at once, fourteen offered, each bunk picks its own today, and those who came late choose again at lunch with their counselor by the flagpole";

/** Where the week scrolls, and what of its width is in view and not under the times. */
async function inView(
  cell: Locator,
  at: (typeof AT)[number],
  words: string | null
): Promise<{
  readonly name: Box;
  readonly view: Box;
  readonly moved: number;
  readonly partial: boolean;
  /** The height of one line of the name. */
  readonly line: number;
  readonly detail: string;
}> {
  return cell.evaluate(
    async (each, { where, words }) => {
      const box = (element: Element): Box => {
        const { left, right, height } = element.getBoundingClientRect();
        return { left, right, height };
      };
      const grid = each.closest("[data-id=schedule-grid]");
      // Up through the components' own shadows to what scrolls.
      const up = (element: Element): Element | null => {
        const root = element.getRootNode();
        return (
          element.parentElement ??
          (root instanceof ShadowRoot ? root.host : null)
        );
      };
      let scroller: Element | null = up(each);
      while (
        scroller !== null &&
        (scroller.scrollWidth <= scroller.clientWidth ||
          !/auto|scroll/.test(getComputedStyle(scroller).overflowX))
      ) {
        scroller = up(scroller);
      }
      // Nothing scrolls: the whole window is the view.
      const holder = scroller ?? document.documentElement;
      const room = holder.scrollWidth - holder.clientWidth;
      holder.scrollLeft =
        where === "left" ? 0 : where === "right" ? room : room / 2;
      // Read what a person sees: a style that follows the scroll (c/scheduleGrid's across cells)
      // catches up with the next frame drawn, not in the instant the scroll is set.
      await new Promise((drawn) =>
        requestAnimationFrame(() => requestAnimationFrame(drawn))
      );
      const times = grid?.querySelector(".row-head");
      // The scroller's own area: its scrollbar is not part of what is in view.
      const area = holder.getBoundingClientRect();
      const frame =
        holder === document.documentElement
          ? box(document.body)
          : {
              left: area.left + holder.clientLeft,
              right: area.left + holder.clientLeft + holder.clientWidth,
              height: 0
            };
      // The part of the cell in view: not under the times, not past the window or the grid's end,
      // and not outside the cell itself (a cell over a few bunks is centred in its own width).
      const cell = box(each);
      const whole = {
        left: Math.max(
          frame.left,
          times === null || times === undefined ? 0 : box(times).right
        ),
        right: Math.min(
          frame.right,
          window.innerWidth,
          grid === null ? Infinity : box(grid).right
        )
      };
      // A cell over a few bunks, partly scrolled out: narrower than the view and cut by its edge.
      const partial =
        cell.right <= whole.left ||
        cell.left >= whole.right ||
        ((cell.left < whole.left - 1 || cell.right > whole.right + 1) &&
          cell.right - cell.left < whole.right - whole.left);
      const left = Math.max(
        frame.left,
        cell.left,
        times === null || times === undefined ? 0 : box(times).right
      );
      const right = Math.min(
        frame.right,
        cell.right,
        window.innerWidth,
        grid === null ? Infinity : box(grid).right
      );
      const name = each.querySelector(".cell-name:not(.slds-assistive-text)");
      if (words !== null && name !== null && name.textContent !== words) {
        name.textContent = words;
      }
      // The mark before the name goes with it: the pair is what is centred.
      // A slim or plan row is a line of several things (padlock, name, place): what is centred is
      // what they take together.
      const said = each.querySelector(".cell-said");
      const line = /cell_(slim|plan|set-time)/.test(each.classList.value);
      const parts = line
        ? [...(said?.children ?? [])].filter(
            (one) => !one.classList.contains("slds-assistive-text")
          )
        : [];
      const union = (): Box => {
        const all = parts.map(box);
        return {
          left: Math.min(...all.map((one) => one.left)),
          right: Math.max(...all.map((one) => one.right)),
          height: Math.max(...all.map((one) => one.height))
        };
      };
      const shown = name?.closest(".event-name") ?? name;
      return {
        name: parts.length > 0 ? union() : box(shown ?? each),
        view: { left: left, right: right, height: 0 },
        moved: holder.scrollLeft,
        partial,
        line: Number.parseFloat(getComputedStyle(name ?? each).lineHeight),
        detail: `cell ${JSON.stringify(box(each))} scroll ${String(holder.scrollLeft)}/${String(room)} up ${[said?.parentElement, said?.parentElement?.parentElement].map((one) => (one ? `${one.className} ${JSON.stringify(box(one))}` : "-")).join(" > ")}; holder ${JSON.stringify(box(holder))} client ${String(holder.clientWidth)} times ${JSON.stringify(times ? box(times) : null)}; said ${JSON.stringify(said === null ? null : box(said))}; ${[...(said?.children ?? [])].map((one) => `${one.tagName}.${one.className} ${JSON.stringify(box(one))}`).join(" | ")}`
      };
    },
    { where: at, words }
  );
}

/** Every all-camp row of the screen shown, at each width and scroll: its words inside the view, centred. */
async function slimWalk(
  page: Page,
  within: Locator,
  label: string,
  least: number,
  which = ".cell_slim, .cell_across",
  leastPartial = 0
): Promise<void> {
  const slim = within.locator(
    which
      .split(",")
      .map((one) => `c-schedule-grid ${one.trim()}`)
      .join(", ")
  );
  const count = await slim.count();
  assert.ok(count >= least, `${label}: ${String(count)} all-camp rows`);
  const kinds = await slim.evaluateAll((every) =>
    every.map((cell) => cell.classList.value)
  );
  console.log(`${label} slim rows: ${kinds.join(" | ")}`);
  let partials = 0;
  const problems: string[] = [];
  const check = (ok: boolean, words: string): void => {
    if (!ok) {
      problems.push(words);
    }
  };
  const worst = { left: 0, middle: 0, right: 0 };
  /** Each width and scroll at which some cell was in view to be read. */
  const seen: Record<string, boolean> = {};
  for (const width of [1440, 768] as const) {
    await resize(page, { width, height: 900 });
    await page.waitForTimeout(400);
    for (let one = 0; one < count; one += 1) {
      for (const at of AT) {
        const here = `${label} slim ${String(one)} ${String(width)} ${at}`;
        const after = await inView(slim.nth(one), at, null);
        await page.waitForTimeout(80);
        if (one === 0) {
          await picture(page, `slim-name-${label}-${String(width)}-${at}`);
        }
        if (after.view.right - after.view.left < LEAST_SEEN) {
          continue;
        }
        seen[`${String(width)} ${at}`] = true;
        // A cell over a few bunks, partly scrolled out of view: its name slides inside the visible
        // part of the cell, whenever that part can hold it (the name cannot leave the cell).
        if (after.partial) {
          const room = after.view.right - after.view.left;
          const wide = after.name.right - after.name.left;
          if (room >= wide + 16) {
            check(
              after.name.left >= after.view.left - 1 &&
                after.name.right <= after.view.right + 1,
              `${here}: partial cell: name ${String(after.name.left)}-${String(after.name.right)} outside the visible ${String(after.view.left)}-${String(after.view.right)}`
            );
            partials += 1;
          }
          continue;
        }
        check(
          after.name.left >= after.view.left - 1 &&
            after.name.right <= after.view.right + 1,
          `${here}: name ${String(after.name.left)}-${String(after.name.right)} outside ${String(after.view.left)}-${String(after.view.right)}`
        );
        const gap = Math.abs(
          (after.name.left + after.name.right) / 2 -
            (after.view.left + after.view.right) / 2
        );
        worst[at] = Math.max(worst[at], gap);
        check(
          gap <= TOLERANCE,
          `${here}: the middle is ${String(gap)} px off (name ${String(after.name.left)}-${String(after.name.right)}, view ${String(after.view.left)}-${String(after.view.right)}; ${after.detail})`
        );
      }
    }
  }
  assert.deepEqual(problems, [], `${label}: names off`);
  assert.equal(
    Object.keys(seen).length,
    2 * AT.length,
    `${label}: cells seen only at ${Object.keys(seen).join()}`
  );
  assert.ok(
    partials >= leastPartial,
    `${label}: ${String(partials)} partly scrolled cells checked, wanted ${String(leastPartial)}`
  );
  console.log(
    `${label}: ${String(partials)} partly scrolled cells held inside their visible part; worst middle gap left ${String(worst.left)} middle ${String(worst.middle)} right ${String(worst.right)}`
  );
}

/**
 * Cells both across the bunks and down several periods: scrolled down and sideways, the name is
 * inside the part of the cell in view, both ways. Returns how many such cells it walked.
 */
async function tallWalk(
  page: Page,
  within: Locator,
  label: string
): Promise<number> {
  const tall = within.locator("c-schedule-grid .cell_across.cell_down");
  const count = await tall.count();
  const problems: string[] = [];
  for (let one = 0; one < count; one += 1) {
    for (const at of AT) {
      for (const down of [0.25, 0.5, 0.75, 1]) {
        const got = await tall.nth(one).evaluate(
          async (each, { where, fraction }) => {
            const up = (element: Element): Element | null => {
              const root = element.getRootNode();
              return (
                element.parentElement ??
                (root instanceof ShadowRoot ? root.host : null)
              );
            };
            let holder: Element | null = up(each);
            while (
              holder !== null &&
              !(
                holder.scrollHeight > holder.clientHeight &&
                /auto|scroll/.test(getComputedStyle(holder).overflowY)
              )
            ) {
              holder = up(holder);
            }
            const scroller = holder ?? document.documentElement;
            const room = scroller.scrollWidth - scroller.clientWidth;
            scroller.scrollLeft =
              where === "left" ? 0 : where === "right" ? room : room / 2;
            const area = scroller.getBoundingClientRect();
            const cell = each.getBoundingClientRect();
            // Down until the cell's top is `fraction` of the way out of view.
            const header = each
              .closest("[data-id=schedule-grid]")
              ?.querySelector(".grid_header")
              ?.getBoundingClientRect().bottom;
            scroller.scrollTop +=
              cell.top - (header ?? area.top) + fraction * (cell.height - 30);
            // Read what a person sees, as above: after the next frame is drawn.
            await new Promise((drawn) =>
              requestAnimationFrame(() => requestAnimationFrame(drawn))
            );
            const grid = each.closest("[data-id=schedule-grid]");
            const times = grid?.querySelector(".row-head");
            const names = grid?.querySelector(".grid_header");
            const after = each.getBoundingClientRect();
            const said = each
              .querySelector(".cell-said")
              ?.getBoundingClientRect();
            if (!said) {
              return null;
            }
            const view = {
              left: Math.max(
                area.left + scroller.clientLeft,
                after.left,
                times ? times.getBoundingClientRect().right : 0
              ),
              right: Math.min(
                area.left + scroller.clientLeft + scroller.clientWidth,
                after.right
              ),
              top: Math.max(
                area.top,
                after.top,
                names ? names.getBoundingClientRect().bottom : 0
              ),
              bottom: Math.min(area.bottom, after.bottom, window.innerHeight)
            };
            return {
              said,
              view,
              cellHeight: after.height,
              extra: `area.top ${String(area.top)} names-h ${getComputedStyle(each.closest(".frame-scroll") ?? each).getPropertyValue("--names-h")} header ${JSON.stringify(names?.getBoundingClientRect())}`
            };
          },
          { where: at, fraction: down }
        );
        await page.waitForTimeout(60);
        if (got === null) {
          continue;
        }
        const { said, view, extra } = got;
        const fits =
          // Room for the name and the gap above it and the cell's padding below it.
          view.bottom - view.top >= said.height + 24 &&
          view.right - view.left >= said.width;
        if (
          fits &&
          (said.top < view.top - 1 ||
            said.bottom > view.bottom + 1 ||
            said.left < view.left - 1 ||
            said.right > view.right + 1)
        ) {
          problems.push(
            `${label} tall ${String(one)} ${at} ${String(down)}: name ${JSON.stringify({ l: said.left, r: said.right, t: said.top, b: said.bottom })} outside ${JSON.stringify(view)} ${extra}`
          );
        }
      }
    }
    await tall.nth(one).scrollIntoViewIfNeeded();
    await picture(page, `tall-wide-cell-${label}-${String(one)}`);
  }
  assert.deepEqual(problems, [], `${label}: tall wide names off`);
  console.log(`${label}: ${String(count)} cells across and down walked`);
  return count;
}

describe("a cell across the bunks, walked", () => {
  const chrome = useChrome(BUILT);

  it("shows its name in the part in view at every size, scrolled to either end and the middle", () =>
    chrome.walked(
      { width: 1440, height: 900 },
      async (page: Page) => {
        await page.getByRole("link", { name: "Medium Camp" }).click();
        await page.waitForURL("**/try/medium/");
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await go(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        const week = weekOn(page, "generated-schedule");
        await week.cells.first().waitFor();
        await week.within
          .locator('[data-id="day-pills"] button')
          .nth(1)
          .click();
        await page.waitForTimeout(600);
        const set = week.within
          .locator("c-schedule-grid [data-cell][aria-colspan]")
          .filter({ hasText: "Electives" })
          .first();
        await set.waitFor();
        assert.equal(await set.getAttribute("aria-colspan"), "22");
        const key = (await set.getAttribute("data-cell")) ?? "";
        const wide = week.at(key);
        const original =
          (await wide
            .locator(".cell-name:not(.slds-assistive-text)")
            .first()
            .textContent()) ?? "";
        const walkIt = async (
          label: string,
          words: string,
          widths: readonly Width[]
        ): Promise<void> => {
          for (const width of widths) {
            await resize(page, { width, height: 900 });
            await page.waitForTimeout(400);
            for (const at of AT) {
              await inView(wide, at, words);
              await page.waitForTimeout(250);
              await picture(page, `wide-name-${label}-${String(width)}-${at}`);
              // The name moves with the scroll: read it again once it has settled.
              const after = await inView(wide, at, words);
              const here = `${label} ${String(width)} ${at}`;
              assert.ok(after.name.right > after.name.left, `${here}: a box`);
              assert.ok(
                after.name.left >= after.view.left - 1 &&
                  after.name.right <= after.view.right + 1,
                `${here}: name ${String(after.name.left)}-${String(after.name.right)} outside ${String(after.view.left)}-${String(after.view.right)}`
              );
              // Centred in what is in view, at every scroll, not against its right edge.
              const gap = Math.abs(
                (after.name.left + after.name.right) / 2 -
                  (after.view.left + after.view.right) / 2
              );
              assert.ok(
                gap <= TOLERANCE,
                `${here}: the name's middle is ${String(gap)} px from the middle of what is in view (name ${String(after.name.left)}-${String(after.name.right)}, view ${String(after.view.left)}-${String(after.view.right)})`
              );
              // In the narrowest window the long name takes several lines inside the view, none run out of it.
              if (words === LONG && width === 768) {
                assert.ok(
                  after.name.height > 1.5 * after.line,
                  `${here}: wraps (${String(after.name.height)} px tall, a line ${String(after.line)})`
                );
              }
              // Twenty-two bunks never fit: the week does scroll, or the test proves nothing.
              assert.equal(
                after.moved > 0,
                at !== "left",
                `${here}: scrolled ${String(after.moved)}`
              );
            }
          }
        };
        await walkIt("short", original, WIDTHS);
        // A long name wraps inside what is in view, as any cell's name wraps in its cell.
        await walkIt("long", LONG, [1440, 768]);
        // A locked cell keeps it too: its padlock and padding change nothing of where the name sits.
        await week.choose(
          "edit-menu",
          '[data-value^="lock:"]:has-text("Tuesday")'
        );
        await page.waitForTimeout(600);
        assert.equal(
          await week.at(key).getAttribute("aria-colspan"),
          "22",
          "locked, it is still one cell across the bunks"
        );
        assert.ok(
          await week.at(key).locator(".cell-lock").count(),
          "the wide cell is locked"
        );
        await walkIt("locked", original, [1440, 768]);
        await walkIt("locked-long", LONG, [1440, 768]);
      },
      { at: "try/" }
    ));

  it("a cell across the bunks and down several periods keeps its name in the part in view, scrolled down and sideways, and in print", () =>
    chrome.walked(
      { width: 1440, height: 900 },
      async (page: Page) => {
        await page.getByRole("link", { name: "Medium Camp" }).click();
        await page.waitForURL("**/try/medium/");
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await go(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        const week = weekOn(page, "generated-schedule");
        await week.cells.first().waitFor();
        // Wednesday has a locked event over six bunks and three periods.
        await week.within
          .locator('[data-id="day-pills"] button')
          .nth(2)
          .click();
        await page.waitForTimeout(600);
        for (const width of [1440, 768] as const) {
          await resize(page, { width, height: 700 });
          await page.waitForTimeout(400);
          const walked = await tallWalk(
            page,
            week.within,
            `tall-${String(width)}`
          );
          assert.ok(walked >= 1, `${String(width)}: a cell across and down`);
        }
        // Print: the name is where it was, inside its cell.
        await resize(page, { width: 1440, height: 900 });
        await page.emulateMedia({ media: "print" });
        await page.waitForTimeout(300);
        const printed = await week.within
          .locator("c-schedule-grid .cell_across.cell_down")
          .first()
          .evaluate((cell) => {
            const said = cell.querySelector(".cell-said");
            const inside = cell.getBoundingClientRect();
            const name = said?.getBoundingClientRect();
            return {
              in:
                !!name &&
                name.left >= inside.left - 1 &&
                name.right <= inside.right + 1 &&
                name.top >= inside.top - 1 &&
                name.bottom <= inside.bottom + 1,
              name,
              inside
            };
          });
        await picture(page, "tall-wide-cell-print");
        await page.emulateMedia({ media: "screen" });
        assert.ok(printed.in, `in print the name is inside its cell`);
      },
      { at: "try/" }
    ));

  // Drawn as one slim line only where nothing can be edited: the Saved versions screen, a week once published.
  it("an all-camp row (Lunch, Morning Circle, Pack Up), locked or not, keeps its name in the middle of the part in view", () =>
    chrome.walked(
      { width: 1440, height: 900 },
      async (page: Page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await go(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        const week = weekOn(page, "generated-schedule");
        await week.cells.first().waitFor();
        await week.out.publish();
        const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]');
        await yes.or(week.out.published).first().waitFor();
        if (await yes.isVisible()) {
          await yes.click();
        }
        await week.out.published.waitFor();
        await go(page, "schedules");
        const saved = page.locator("c-schedules");
        await saved.locator("c-schedule-grid").first().waitFor();
        await page.waitForTimeout(600);
        await slimWalk(page, saved, "saved", 3, ".cell_slim");
      },
      { at: "try/medium/" }
    ));

  // The one dot that stays: Publish's, once the published week is changed.
  it("Publish carries the one dot on a schedule screen once the published week is changed", () =>
    chrome.walked(
      { width: 1440, height: 900 },
      async (page: Page) => {
        await go(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        const week = weekOn(page, "generated-schedule");
        await week.cells.first().waitFor();
        await week.out.publish();
        const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]');
        await yes.or(week.out.published).first().waitFor();
        if (await yes.isVisible()) {
          await yes.click();
        }
        await week.out.published.waitFor();
        await picture(page, "publish-dot-published");
        const dots = week.within.locator(
          '[data-id="publish-menu"] .scheduler-look-mark'
        );
        assert.equal(await dots.count(), 0, "no dot while it matches");
        const was = await week.all();
        const cell = Object.keys(was).find(
          (one) => !(was[one] ?? "").endsWith("*")
        );
        assert.ok(cell);
        await week.type(cell, "Swim");
        await page.waitForTimeout(900);
        await dots.first().waitFor();
        await picture(page, "publish-dot-changed");
      },
      { at: "try/medium/" }
    ));

  // Color War as the week shows it (feat/camp-events data): whole-camp rows (Morning Circle, Lunch)
  // and wide rows ("Color War Opening", "Final Ceremony"), on Generated Schedule and, once the week is
  // published, on Saved versions, where the whole-camp rows are one slim line.
  // The last number: partly scrolled cells the walk must have checked (the Small Camp's cells all
  // span the whole camp, so none is ever partly scrolled out).
  for (const [key, camp, weekAt, dayAt, day, partly] of [
    ["medium", "Medium Camp", 7, 4, "Week 8 Friday", 1],
    ["small", "Small Camp", 6, 2, "Week 7 Wednesday", 0]
  ] as const) {
    it(`Color War (${camp}, ${day}) keeps every whole-camp and wide row's name in the middle of the part in view`, () =>
      chrome.walked(
        { width: 1440, height: 900 },
        async (page: Page) => {
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          const pick = async (): Promise<void> => {
            const week = page.locator('[data-id="week"]:visible');
            await week.locator('[data-id="button"]').click();
            await week.locator('[role="menuitemradio"]').nth(weekAt).click();
            await page.waitForTimeout(400);
          };
          await go(page, "generatedSchedule");
          await pick();
          await page.locator('[data-id="generate"]').click();
          const week = weekOn(page, "generated-schedule");
          await week.cells.first().waitFor();
          await week.within
            .locator('[data-id="day-pills"] button')
            .nth(dayAt)
            .click();
          await page.waitForTimeout(800);
          await slimWalk(
            page,
            week.within,
            `colorwar-${key}-generated`,
            3,
            undefined,
            partly
          );
          await resize(page, { width: 1440, height: 900 });
          await week.out.publish();
          const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]');
          await yes.or(week.out.published).first().waitFor();
          if (await yes.isVisible()) {
            await yes.click();
          }
          await week.out.published.waitFor();
          await go(page, "schedules");
          const saved = page.locator("c-schedules");
          await pick();
          await saved.locator("c-schedule-grid").first().waitFor();
          await saved
            .locator('[data-id="day-pills"] button')
            .nth(dayAt)
            .click();
          await page.waitForTimeout(800);
          await slimWalk(page, saved, `colorwar-${key}-saved`, 1, ".cell_slim");
        },
        { at: `try/${key}/` }
      ));
  }
});
