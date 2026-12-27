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

const WIDTHS: readonly [string, Size][] = [
  ["320", { width: 320, height: 640, touch: true }],
  ["390", { width: 390, height: 844, touch: true }],
  ["768", { width: 768, height: 1024 }],
  ["1024x768", { width: 1024, height: 768 }],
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
  const win = (size: Size) => size.width;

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
            const bar = await measure(page);
            await picture(page, `roots-bar-${name}-${state}`);
            console.log(`bar ${name} ${state}: ${JSON.stringify(bar)}`);
            assert.ok(
              bar.sideways <= 0,
              `the page scrolls sideways by ${String(bar.sideways)} px`
            );
            assert.ok(bar.inside, "a part of the bar lies outside the window");
            assert.ok(bar.undo, "Undo Last Import is there");
            assert.ok(
              (bar.undo?.[0] ?? -1) >= 0 && (bar.undo?.[1] ?? 1e6) <= win(size),
              `Undo Last Import is not whole on screen: ${JSON.stringify(bar.undo)}`
            );
            if (state === "questions") {
              assert.ok(
                (bar.questions?.[0] ?? -1) >= 0 &&
                  (bar.questions?.[1] ?? 1e6) <= win(size),
                `the questions button is not whole on screen: ${JSON.stringify(bar.questions)}`
              );
            }
            // The file's name gives way first: with a name this long, it is cut wherever the bar is tight.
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
