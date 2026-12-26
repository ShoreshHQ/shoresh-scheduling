/**
 * Roots shows what is done, in a real Chrome (repo ADR 0020 choice 2): a week that is set up is a
 * filled bar, one with a schedule a darker one, a dashed bar only when the camp has no weeks at all;
 * and a generated schedule shows on its card, which then leads the Schedules pile. Pictures of each
 * state at a desk's width and a phone's when PICTURES=<folder> says where.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { BUILT } from "../build.ts";
import { weekOn } from "./week-screens.ts";
import { picture, startChrome, type Chrome, type Size } from "./chrome.ts";

const DESK: Size = { width: 1440, height: 900 };
const PHONE: Size = { width: 390, height: 844, touch: true };

const DARK = "f500";
const LIGHT = "f400 s500";
const many = (n: number, fill: string): string[] =>
  Array.from({ length: n }, () => fill);

/** Opens a screen by its menu, through the narrow page's closed row. */
async function go(page: Page, screen: string): Promise<void> {
  const row = page.getByRole("button", { name: /^Menu/i });
  if (await row.isVisible()) {
    await row.click();
  }
  await page.locator(`c-menu [data-screen="${screen}"]`).click();
}

const opened = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();

/** The classes of the weeks' bars on the Weeks card (the tall rectangles), left to right. */
const bars = (page: Page): Promise<string[]> =>
  page
    .locator('c-roots [data-card="weeks"] svg rect')
    .evaluateAll((all) =>
      all
        .filter((one) => Number(one.getAttribute("height")) > 30)
        .map((one) => one.getAttribute("class") ?? "")
    );

/** Waits until the card's bars are these (Roots reads its table a moment after it is shown). */
async function barsAre(page: Page, wanted: readonly string[]): Promise<void> {
  let seen: string[] = [];
  for (let n = 0; n < 60; n++) {
    seen = await bars(page);
    if (JSON.stringify(seen) === JSON.stringify(wanted)) {
      return;
    }
    await page.waitForTimeout(100);
  }
  assert.deepEqual(seen, wanted);
}

/** The words a card draws. */
const wordsOf = (page: Page, card: string): Promise<string[]> =>
  page
    .locator(`c-roots [data-card="${card}"] svg text`)
    .evaluateAll((all) =>
      all.map((one) => one.textContent.trim()).filter(Boolean)
    );

/** The card in front of the closed Schedules pile. */
const front = (page: Page): Promise<string[]> =>
  page
    .locator('c-roots [data-meld="schedules"] [data-card][data-front]')
    .evaluateAll((all) =>
      all.map((one) => one.getAttribute("data-card") ?? "")
    );

/** The room the cards of the closed Schedules pile take, front card first, each [x, y, width, height]. */
const pile = (page: Page): Promise<number[][]> =>
  page
    .locator('c-roots [data-meld="schedules"] [data-card]:not([data-gone])')
    .evaluateAll((all) =>
      all
        .sort(
          (a, b) =>
            Number(b.hasAttribute("data-front")) -
            Number(a.hasAttribute("data-front"))
        )
        .map((one) => {
          const box = one.getBoundingClientRect();
          return [box.x, box.y, box.width, box.height].map(Math.round);
        })
    );

/**
 * Waits until the Schedules pile stops moving, then checks the front card lies inside its own
 * pile: its middle is within a card's width and height of each card behind it (an open fan lies farther). Fails if it
 * has not come to rest within the time the glide took before this change (about 2.5 s after
 * Escape, measured 1.4 s on the base and 1.7 s here).
 */
async function pileAtRest(page: Page): Promise<void> {
  let last = "";
  let boxes: number[][] = [];
  const began = Date.now();
  for (; Date.now() - began < 2500;) {
    boxes = await pile(page);
    const now = JSON.stringify(boxes);
    if (now === last) {
      break;
    }
    last = now;
    await page.waitForTimeout(150);
  }
  assert.equal(JSON.stringify(boxes), last, "the pile is still moving");
  const [front, ...behind] = boxes;
  assert.ok(front && behind.length === 2, "three cards in the pile");
  const middle = ([x = 0, y = 0, w = 0, h = 0]: number[]): number[] => [
    x + w / 2,
    y + h / 2
  ];
  const [fx = 0, fy = 0] = middle(front);
  behind.forEach((card) => {
    const [x = 0, y = 0] = middle(card);
    assert.ok(
      Math.abs(x - fx) < (front[2] ?? 0) && Math.abs(y - fy) < (front[3] ?? 0),
      `the front card lies at ${String(fx)}, ${String(fy)}, outside its pile (${JSON.stringify(boxes)})`
    );
  });
}

async function roots(page: Page): Promise<void> {
  await go(page, "roots");
  await opened(page);
  // Coming back opens the meld of the screen just left; Escape rests it, the pile closed.
  await page.waitForTimeout(1000);
  await page.keyboard.press("Escape");
  await pileAtRest(page);
}

/** Generates the shown week of Generated Schedule, and waits until it is built. */
async function generate(page: Page): Promise<void> {
  await page.locator('[data-id="generate"]').click();
  await weekOn(page, "generated-schedule").cells.first().waitFor();
  await page.waitForTimeout(1200);
}

/** The bars' colours as one mode shows them, and the system's words they are held against. */
interface Colours {
  edge: string;
  fill: string;
  now: string;
  canvasText: string;
  canvas: string;
  highlight: string;
  shade: string;
  mid: string;
}

describe("Roots shows what is done, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome(BUILT);
  });
  after(() => chrome.stop());

  for (const [where, size] of [
    ["desk", DESK],
    ["phone", PHONE]
  ] as const) {
    it(`fills the weeks that are set up, darker once built, and leads with the schedule: ${where}`, () =>
      chrome.walked(
        size,
        async (page) => {
          await opened(page);
          await page.waitForTimeout(1800);

          // Nothing built: eight weeks, each set up, none outlined.
          await barsAre(page, many(8, LIGHT));
          assert.deepEqual(await front(page), ["manualBuild"]);
          await picture(page, `roots-${where}-1-nothing-built`);

          // One week built: its bar darker, and its schedule on its card, in front.
          await go(page, "generatedSchedule");
          await generate(page);
          await roots(page);
          await barsAre(page, [DARK, ...many(7, LIGHT)]);
          assert.deepEqual(await front(page), ["generatedSchedule"]);
          if (where === "desk") {
            // Shrunk aside, a card is a picture without names, as before.
            assert.ok(
              (await wordsOf(page, "generatedSchedule")).length > 3,
              "the generated schedule's card shows names"
            );
          }
          await pileAtRest(page);
          await picture(page, `roots-${where}-2-one-week-built`);

          // Every week built.
          for (let week = 1; week < 8; week++) {
            await go(page, "generatedSchedule");
            const within = page.locator(
              '[data-id="generated-schedule"]:visible'
            );
            await within.locator('[data-id="week"] [data-id="button"]').click();
            await within
              .locator('[data-id="week"] [role="menuitemradio"]')
              .nth(week)
              .click();
            await page.waitForTimeout(800);
            await generate(page);
          }
          await roots(page);
          await barsAre(page, many(8, DARK));
          assert.deepEqual(await front(page), ["generatedSchedule"]);
          await pileAtRest(page);
          await picture(page, `roots-${where}-3-all-weeks-built`);

          // A season of fifteen weeks: the preview keeps up to ten, so seven more weeks, set up
          // and not built, are given to Roots' own camp as it reads it (the real card draws them).
          await page.locator("c-roots").evaluate((root) => {
            type Week = Record<string, string>;
            const element = root as unknown as {
              setup: { weeks: Week[] };
            };
            const setup = element.setup;
            const last = setup.weeks.at(-1) ?? {};
            const key = (end: string): string =>
              Object.keys(last).find((one) => one.endsWith(end)) ?? end;
            const [start, finish] = [key("StartDate__c"), key("EndDate__c")];
            const shift = (day: string | undefined, days: number): string =>
              new Date(Date.parse(day ?? "") + days * 86400000)
                .toISOString()
                .slice(0, 10);
            const more = Array.from({ length: 7 }, (_, i) => ({
              ...last,
              Id: `made-up-week-${String(i)}`,
              Name: `Week ${String(setup.weeks.length + i + 1)}`,
              [start]: shift(last[start], 7 * (i + 1)),
              [finish]: shift(last[finish], 7 * (i + 1))
            }));
            element.setup = { ...setup, weeks: [...setup.weeks, ...more] };
          });
          await page.waitForTimeout(2500);
          // The window: weeks 7 to 14, the built ones darker.
          await barsAre(page, [DARK, DARK, ...many(6, LIGHT)]);
          await picture(page, `roots-${where}-4-fifteen-weeks`);
        },
        { at: "try/small/" }
      ));

    it(`shows nothing built when the Medium camp first opens, though its trip weeks are kept started: ${where}`, () =>
      chrome.walked(
        size,
        async (page) => {
          await opened(page);
          await page.waitForTimeout(2500);
          // A trip week is a start button on both schedule screens, so no bar is dark and neither
          // draft leads the Schedules pile.
          const seen = await bars(page);
          assert.ok(seen.length > 0, "the weeks are drawn");
          assert.deepEqual(
            seen.filter((one) => one === DARK),
            [],
            "no dark bar"
          );
          assert.deepEqual(await front(page), ["manualBuild"]);
        },
        { at: "try/medium/" }
      ));

    it(`shows this week in the highlight among the others: ${where}`, () =>
      chrome.walked(
        size,
        async (page) => {
          await opened(page);
          await barsAre(page, [LIGHT, LIGHT, "fhl", ...many(5, LIGHT)]);
          await pileAtRest(page);
          await picture(page, `roots-${where}-6-this-week`);
          // The bars' own colours, as this Chrome works them out in each mode: a set-up bar's edge
          // and fill, and this week's fill, against what the system's words give.
          const colours = async (): Promise<Colours> =>
            page
              .locator('c-roots [data-card="weeks"] svg')
              .first()
              .evaluate((svg) => {
                const setUp = svg.querySelector("rect.f400.s500");
                const now = svg.querySelector("rect.fhl");
                if (setUp === null || now === null) {
                  throw new Error("the bars are not drawn");
                }
                const probe = (
                  what: "stroke" | "fill",
                  css: string
                ): string => {
                  const one = document.createElementNS(
                    "http://www.w3.org/2000/svg",
                    "rect"
                  );
                  one.style[what] = css;
                  svg.append(one);
                  const seen = getComputedStyle(one)[what];
                  one.remove();
                  return seen;
                };
                const shown = getComputedStyle(setUp);
                return {
                  edge: shown.stroke,
                  fill: shown.fill,
                  now: getComputedStyle(now).fill,
                  canvasText: probe("stroke", "CanvasText"),
                  canvas: probe("fill", "Canvas"),
                  highlight: probe("fill", "Highlight"),
                  shade: probe("stroke", "var(--scheduler-shade)"),
                  mid: probe("stroke", "var(--scheduler-color-primary-500)")
                };
              });
          await page.emulateMedia({
            forcedColors: "none",
            contrast: "no-preference"
          });
          const plain = await colours();
          assert.equal(plain.edge, plain.mid, "ordinarily the mid edge");
          await page.emulateMedia({ contrast: "more" });
          const more = await colours();
          assert.equal(more.edge, more.shade, "more contrast: the dark edge");
          assert.notEqual(more.edge, plain.edge);
          // Both on, as a Windows high-contrast theme often has them: the system's colours win.
          await page.emulateMedia({ forcedColors: "active", contrast: "more" });
          const both = await colours();
          assert.equal(
            both.edge,
            both.canvasText,
            "forced colours with contrast"
          );
          assert.equal(both.fill, both.canvas, "a set-up bar is an outline");
          assert.equal(both.now, both.highlight, "this week is the highlight");
          await page.emulateMedia({ contrast: "no-preference" });
          const forced = await colours();
          assert.equal(forced.edge, forced.canvasText);
          assert.equal(forced.fill, forced.canvas);
        },
        {
          at: "try/small/",
          // Wednesday of Week 3 of Summer 2026 (Small's weeks start 22 June).
          start: (page) =>
            page.clock.setFixedTime(new Date("2026-07-08T10:00:00"))
        }
      ));

    it(`outlines the weeks only when there are none: ${where}`, () =>
      chrome.walked(
        size,
        async (page) => {
          await page.getByRole("link", { name: "Start From Blank" }).click();
          const name = page.locator('[data-id="camp-name"] input');
          await name.waitFor();
          await name.fill("Maple Grove");
          await page.getByRole("button", { name: "Create camp" }).click();
          await page.locator('[data-field="name"] input').waitFor();
          await page.locator('[data-field="name"] input').fill("Summer 2031");
          await page.locator('[data-field="start"] input').fill("2031-06-23");
          await page.locator('[data-field="end"] input').fill("2031-07-04");
          await page.getByRole("button", { name: /^Create/i }).click();
          await opened(page);
          // Whatever weeks the season came with go, so the camp has none.
          await go(page, "weeks");
          const weeks = page.locator('[data-screen="weeks"]');
          await weeks.locator("lightning-input input").first().waitFor();
          for (let n = 0; n < 20; n++) {
            const gone = weeks.getByRole("button", { name: /^Delete /i });
            if ((await gone.count()) === 0) {
              break;
            }
            await gone.first().click({ force: true });
            await page.waitForTimeout(400);
          }
          await roots(page);
          await picture(page, `roots-${where}-5-no-weeks`);
          let seen: string[] = [];
          for (let n = 0; n < 60 && seen.length !== 8; n++) {
            seen = await bars(page);
            await page.waitForTimeout(100);
          }
          assert.equal(seen.length, 8);
          // Outlines, not fills: every bar dashed, and none of the filled kinds among them.
          seen.forEach((one) => {
            assert.match(one, /dash/);
            assert.doesNotMatch(one, /\bf(400|500|hl)\b/);
          });
          assert.equal(
            await page
              .locator(
                'c-roots [data-card="weeks"] svg rect.f400, c-roots [data-card="weeks"] svg rect.f500, c-roots [data-card="weeks"] svg rect.fhl'
              )
              .evaluateAll(
                (all) =>
                  all.filter((one) => Number(one.getAttribute("height")) > 30)
                    .length
              ),
            0,
            "no filled bar when the camp has no weeks"
          );
        },
        { at: "try/" }
      ));
  }
});
