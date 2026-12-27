/**
 * Roots' worksheet bar at every width, in a real Chrome (the org check, 2026-12-27: the last import
 * pushed the bar off the side of a phone and, at 1024 by 768, onto a second row). The page never
 * scrolls sideways; Undo Last Import and the import-questions button are whole and on screen; the
 * file's name is what gives way first; a window as wide as a laptop's keeps one row. Each width
 * with the import's questions left for later and without, the file's name long. Pictures when
 * PICTURES=<folder> says where, and one line per case in the run's log.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, useChrome, type Size } from "./chrome.ts";
import { workbook, XLSX_TYPE, type Cells } from "./files.ts";

const LONG =
  "Camp offerings for the whole summer season, final version three, checked by the office.xlsx";
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const TIMES = ["8:00-8:45", "9:00-9:45", "10:00-10:45", "11:00-11:45"];
const CELLS = ["Swim", "Archery", "Pottery", "Dance"];

/** A week of last year with these groups: Marmots is not a division of the camp, which asks. */
const week = (groups: readonly string[]): Buffer =>
  workbook(
    Object.fromEntries(
      DAYS.map((day, d): [string, Cells] => [
        day,
        [
          ["Time", ...groups],
          ...TIMES.map((time, t) => [
            time,
            ...groups.map((_, g) => CELLS[(g + t + d) % CELLS.length] ?? "")
          ])
        ]
      ])
    )
  );

/**
 * Inside Salesforce the bar is about 810 px wide at 1024 by 768 (the menu and the page's own margins
 * take the rest); in the browser app it is wider. "bar 810" opens at 1024 by 768 and then sets the
 * window's width so that the bar itself is 810 px.
 */
const SALESFORCE_BAR = 810;

/**
 * And Roots starts SALESFORCE_TOP px down the page there (Salesforce's header, tabs and the app's own
 * frame), where in the browser app it starts near the top: Roots is as tall as the window leaves it
 * (roots.js room), so "bar810" also takes that many px off the window's height. Read from the org
 * with a window of 1024 by 768 (2026-12-27).
 */
const SALESFORCE_TOP = 163;

const WIDTHS: readonly [string, Size][] = [
  ["320", { width: 320, height: 640, touch: true }],
  ["390", { width: 390, height: 844, touch: true }],
  ["768", { width: 768, height: 1024 }],
  ["1024x768", { width: 1024, height: 768 }],
  ["bar810", { width: 1024, height: 768 }],
  ["1100", { width: 1100, height: 800 }],
  ["1180", { width: 1180, height: 820 }],
  ["1440", { width: 1440, height: 900 }]
];

const screen = (page: Page) => page.locator("c-import-screen");
const part = (page: Page, id: string) =>
  screen(page).locator(`[data-id="${id}"]`);

/** Brings last year's week in under the long name, leaving the question (or none) for later. */
async function importIt(page: Page, groups: readonly string[]): Promise<void> {
  await page.locator('c-roots [data-screen="import"]').first().click();
  await part(page, "drop").waitFor();
  await screen(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: LONG,
      mimeType: XLSX_TYPE,
      buffer: week(groups)
    });
  await part(page, "save").waitFor();
  await part(page, "save").click();
  await part(page, "continue").waitFor();
  await part(page, "continue").click();
  await page.reload();
  await page.locator('c-roots [data-id="undo-import"]').waitFor();
  await page.waitForTimeout(1500);
}

interface Bar {
  readonly width: number;
  readonly sideways: number;
  readonly rows: number;
  readonly height: number;
  readonly bottom: number;
  readonly undo: readonly [number, number] | null;
  readonly questions: readonly [number, number] | null;
  readonly whatCut: boolean;
  readonly whenCut: boolean;
  readonly inside: boolean;
}

/** What the bar is, measured where it is drawn. */
const measure = (page: Page): Promise<Bar> =>
  page.locator('c-roots [data-id="tools"]').evaluate((tools) => {
    const win = window.innerWidth;
    const box = (el: Element | null): [number, number] | null => {
      const r = el?.getBoundingClientRect();
      return r ? [Math.round(r.left), Math.round(r.right)] : null;
    };
    const last = tools.querySelector('[data-id="last-import"]');
    const parts = [
      ...tools.children,
      ...(last ? [...last.children] : [])
    ].filter((el) => el.getBoundingClientRect().height > 0);
    const rows = new Set(
      parts
        .filter((el) => el !== last)
        .map((el) => Math.round(el.getBoundingClientRect().top / 8))
    );
    const cut = (selector: string): boolean => {
      const el = tools.querySelector(selector);
      return !!el && el.scrollWidth > el.clientWidth + 1;
    };
    const doc = document.documentElement;
    const all = [...tools.querySelectorAll("*")].filter(
      (el) => el.getBoundingClientRect().width > 0
    );
    const outside = all.some((el) => {
      const r = el.getBoundingClientRect();
      return r.left < -0.5 || r.right > win + 0.5;
    });
    return {
      width: Math.round(tools.getBoundingClientRect().width),
      sideways: Math.max(
        doc.scrollWidth - doc.clientWidth,
        document.body.scrollWidth - doc.clientWidth
      ),
      rows: rows.size,
      height: Math.round(tools.getBoundingClientRect().height),
      bottom: Math.round(tools.getBoundingClientRect().bottom),
      undo: box(tools.querySelector('[data-id="undo-import"]')),
      questions: box(tools.querySelector('[data-id="import-questions"]')),
      whatCut: cut(".last-what"),
      whenCut: cut(".last-when"),
      inside: !outside
    };
  });

describe("Roots' worksheet bar holds at every width", () => {
  const chrome = useChrome();
  // The questions button says "1 import question left" (roots.js openLabel), a button the wording rule
  // would capitalize: not this walk's to change, reported beside it, and the rest of the page is judged.
  const but = {
    campWords: ["import question left", "import questions left"]
  };

  for (const [name, size] of WIDTHS) {
    for (const [state, groups] of [
      ["plain", ["Acorns", "Badgers"]],
      ["questions", ["Acorns", "Badgers", "Marmots"]]
    ] as const) {
      it(`${name}, ${state}`, () =>
        chrome.walked(
          size,
          async (page) => {
            await importIt(page, groups);
            const asked =
              (await page
                .locator('c-roots [data-id="import-questions"]')
                .count()) > 0;
            assert.equal(asked, state === "questions", "the questions button");
            if (name === "bar810") {
              // Give the bar Salesforce's width: the window as much wider or narrower as it is off.
              const now = (await measure(page)).width;
              // And its page's height: Roots' top lies SALESFORCE_TOP down there.
              const top = await page
                .locator('c-roots [data-id="roots"]')
                .evaluate((el) => Math.round(el.getBoundingClientRect().top));
              await page.setViewportSize({
                width: size.width + (SALESFORCE_BAR - now),
                height: size.height - (SALESFORCE_TOP - top)
              });
              await page.waitForTimeout(800);
            }
            const bar = await measure(page);
            await picture(page, `roots-bar-${name}-${state}`);
            console.log(`bar ${name} ${state}: ${JSON.stringify(bar)}`);
            assert.ok(
              bar.sideways <= 0,
              `the page scrolls sideways by ${String(bar.sideways)} px`
            );
            assert.ok(bar.inside, "a part of the bar lies outside the window");
            const whole = (
              what: string,
              box: readonly [number, number] | null
            ): void => {
              assert.ok(box, `${what} is there`);
              const [left, right] = box;
              assert.ok(
                left >= 0 && right <= size.width,
                `${what} is not whole on screen: ${JSON.stringify(box)}`
              );
            };
            whole("Undo Last Import", bar.undo);
            if (state === "questions") {
              whole("the questions button", bar.questions);
            }
            // The file's name gives way first (the time is cut only once it is), and a laptop's window keeps one row.
            assert.ok(
              !bar.whenCut || bar.whatCut,
              "the time is cut before the file's name"
            );
            // With the bar as wide as it is in Salesforce at a laptop's size, one row, and in the window.
            if (name === "bar810") {
              assert.equal(bar.width, SALESFORCE_BAR, "the bar's width");
              const high = await page.evaluate(() => window.innerHeight);
              // The table gives up its spare room, never the cards' size: a meld's front card is as
              // wide as the table's width lets it, the same with the questions as with the plain bar.
              await page.mouse.move(2, 2);
              await page.waitForTimeout(1200);
              const sizes = await page
                .locator('c-roots [data-id="table"]')
                .evaluate((table) => {
                  const wide = table.clientWidth;
                  const cw = Math.round(
                    Math.max(248, Math.min(300, wide * 0.25))
                  );
                  const front = table
                    .querySelector("[data-meld] [data-card][data-front]")
                    ?.getBoundingClientRect();
                  return {
                    expected: cw * Math.min(1, (wide / 3 - 20) / cw),
                    drawn: front?.width ?? 0
                  };
                });
              assert.ok(
                Math.abs(sizes.drawn - sizes.expected) <= 2,
                `the front card is ${sizes.drawn.toFixed(0)} px wide, not the ${sizes.expected.toFixed(0)} the table's width allows`
              );
              console.log(
                `front card ${name} ${state}: ${sizes.drawn.toFixed(1)} of ${sizes.expected.toFixed(1)}`
              );
              assert.ok(
                bar.bottom <= high,
                `the bar's bottom is ${String(bar.bottom)}, past the window's ${String(high)} (Salesforce's page height)`
              );
            }
            if (size.width >= 1024 && state === "plain") {
              assert.equal(
                bar.rows,
                1,
                `a laptop's window keeps one row, not ${String(bar.rows)}`
              );
            }
          },
          but
        ));
    }
  }
});
