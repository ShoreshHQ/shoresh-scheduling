/**
 * The screens that carry the shared look (c/tokens), at a desk's width and a phone's: each state
 * drawn, kept as a picture when PICTURES=<folder> says where, and checked that it all fits (FITS
 * below). The pictures are how a person judges the look, beside Generated Schedule; the checks
 * are what a person would have to see to know a button sits low or a message is cut.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { notYet } from "../../test/app-doors.ts";
import { startChrome, type Chrome, type Size } from "./chrome.ts";
import { twoOf, weekOn } from "./week-screens.ts";

const DESK: Size = { width: 1440, height: 900 };
const PHONE: Size = { width: 390, height: 844, touch: true };
const LEARNED = notYet(
  "LearnedController.getLearned",
  "LearnedController.getLearnedHistory"
);
const PICTURES = process.env["PICTURES"] ?? "";

/**
 * What does not fit on the screen as it is, read from the page itself, as a person sees it: a
 * button beside its field level with it, its words in the middle; no button standing on its own
 * under 32 px (the bar's items are the compact ones); everything in a bar on one line, a lone
 * arrow level with its box; a message that says what was done or refused read whole, not cut; and
 * no page wider than its window.
 */
const FITS = `(() => {
  const all = (selector, root = document) => [
    ...root.querySelectorAll(selector),
    ...[...root.querySelectorAll("*")].flatMap((el) =>
      el.shadowRoot ? all(selector, el.shadowRoot) : []
    )
  ];
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  };
  const wordsOf = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const boxes = [...range.getClientRects()].filter((r) => r.width > 0);
    if (boxes.length === 0 || !(el.textContent || "").trim()) return null;
    const top = Math.min(...boxes.map((r) => r.top));
    const bottom = Math.max(...boxes.map((r) => r.bottom));
    return (top + bottom) / 2;
  };
  const middle = (el) => {
    const box = el.getBoundingClientRect();
    return box.top + box.height / 2;
  };
  const named = (el) =>
    el.getAttribute("data-id") || String(el.className).split(" ")[0] || el.tagName.toLowerCase();
  const problems = [];
  const items = all(".scheduler-item").filter(shown);
  const inBar = (el) => !!el.closest(".bar");
  const inPanel = (el) => !!el.closest(".panel-foot, .rename");
  const alone = (el) => (!inBar(el) || inPanel(el)) && !el.closest("td, th");
  for (const el of items.filter(alone)) {
    const height = el.getBoundingClientRect().height;
    if (height < 31.5) problems.push("a button on its own is " + Math.round(height) + " px high: " + named(el));
  }
  for (const el of items.filter((el) => el.tagName === "BUTTON" && alone(el))) {
    const words = wordsOf(el);
    if (words !== null && Math.abs(words - middle(el)) > 2) {
      problems.push("a button's words are " + Math.round(words - middle(el)) + " px off its middle: " + named(el));
    }
  }
  for (const foot of all(".panel-foot, .rename").filter(shown)) {
    const field = foot.querySelector("input");
    const button = foot.querySelector("button");
    if (!field || !button) continue;
    const f = field.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    if (Math.abs(f.top - b.top) > 1 || Math.abs(f.height - b.height) > 1) {
      problems.push("a button is not level with its field: " + named(button) + " (" + Math.round(b.top - f.top) + " px down, " + Math.round(b.height - f.height) + " px taller)");
    }
  }
  for (const bar of all(".bar").filter(shown)) {
    const level = all(".scheduler-item, .plan-name", bar).filter(
      (el) => shown(el) && !el.closest('[class*="pop"], [data-pop], .bar-messages')
    );
    const at = (el) => (el.classList.contains("plan-name") ? wordsOf(el) : middle(el));
    const centres = level.map(at).filter((c) => c !== null).sort((x, y) => x - y);
    const row = centres[Math.floor(centres.length / 2)];
    for (const el of level) {
      const c = at(el);
      if (c !== null && Math.abs(c - row) > 6) problems.push("a bar is not on one line: " + named(el) + " is " + Math.round(c - row) + " px off the row");
      const lone = el.querySelector("svg");
      if (lone && !(el.textContent || "").trim() && shown(lone) && Math.abs(middle(lone) - middle(el)) > 3) {
        problems.push("an arrow is " + Math.round(middle(lone) - middle(el)) + " px off the middle of its box: " + named(el));
      }
    }
  }
  for (const note of all('[data-id="error"], [data-id="import-note"]').filter(shown)) {
    const words = (note.shadowRoot || note).querySelector(".words");
    if (window.innerWidth <= 480 && words && words.scrollWidth > words.clientWidth + 1) problems.push("a message is cut: " + named(note));
  }
  const doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth + 1) problems.push("the page is " + (doc.scrollWidth - doc.clientWidth) + " px wider than its window");
  return problems;
})()`;

/** What the walk found that does not fit, kept to be said at its end. */
const found: string[] = [];

/** One state: whether it all fits, and its picture when PICTURES says where. */
async function shot(page: Page, name: string, of?: Locator): Promise<void> {
  await page.waitForTimeout(500);
  for (const problem of await page.evaluate<string[]>(FITS)) {
    found.push(`${name}: ${problem}`);
  }
  if (PICTURES === "") {
    return;
  }
  mkdirSync(PICTURES, { recursive: true });
  const file = path.join(PICTURES, `${name}.png`);
  if (of === undefined) {
    await page.screenshot({ path: file });
  } else {
    await of.screenshot({ path: file });
  }
}

const menuRow = (page: Page) => page.getByRole("button", { name: /^Menu/ });
/** To a screen by its menu, opened first where the page is narrow. */
async function to(page: Page, screen: string): Promise<void> {
  if (await menuRow(page).isVisible()) {
    await menuRow(page).click();
  }
  await page.locator(`c-menu [data-screen="${screen}"]`).click();
  await page.waitForTimeout(500);
}
async function toNamed(page: Page, name: string): Promise<void> {
  if (await menuRow(page).isVisible()) {
    await menuRow(page).click();
  }
  await page.locator("c-menu").getByText(name, { exact: true }).click();
  await page.waitForTimeout(700);
}
const opened = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();

async function generated(page: Page) {
  await to(page, "generatedSchedule");
  const week = weekOn(page, "generated-schedule");
  return week;
}
async function generate(page: Page) {
  const week = weekOn(page, "generated-schedule");
  await page.locator('[data-id="generate"]').click();
  await week.cells.first().waitFor();
  await page.waitForTimeout(1500);
  return week;
}

const FILE = [
  "Time,Red,Gold",
  "9:00 AM - 9:45 AM,Swim,Tug of war",
  "10:00 AM - 10:45 AM,Relay races,Swim"
].join("\n");

async function openNew(page: Page, table: string, name: string): Promise<void> {
  await to(page, "specialEvents");
  const input = page
    .locator(`[data-id="${table}"] tr[data-row]`)
    .last()
    .locator("input")
    .first();
  await input.fill(name);
  await input.press("Enter");
  await page
    .getByRole("button", { name: `Delete ${name}` })
    .waitFor({ state: "attached" });
  await page
    .getByRole("button", {
      name: new RegExp(`${name}.*details|Details.*${name}`, "i")
    })
    .first()
    .click();
  await page.locator('[data-id="open-schedule"]').click();
  await page.locator('[data-id="plan-name"]').getByText(name).waitFor();
}

const LEARNED_ROWS = [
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

describe("the touched screens, and whether they fit", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  for (const [w, size] of [
    ["1440", DESK],
    ["390", PHONE]
  ] as const) {
    const at = (name: string) => `${name}-${w}`;
    const walk = (
      walking: (page: Page) => Promise<void>,
      but: Parameters<Chrome["walked"]>[2] = {}
    ) =>
      chrome.walked(
        size,
        async (page) => {
          await opened(page);
          found.length = 0;
          await walking(page);
          assert.deepEqual(found, []);
        },
        but
      );

    it(`roots, ${w}`, () =>
      walk(async (page) => {
        await page.waitForTimeout(2500);
        await shot(page, at("roots"));
      }));

    it(`settings, ${w}`, () =>
      walk(
        async (page) => {
          await to(page, "learned");
          const all = page.locator('[data-screen="learned"]:visible').last();
          await page.getByRole("button", { name: "Getting started" }).click();
          await shot(page, at("settings-getting-started"), all);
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
        await shot(page, at("gs-start"));
        const week = await generate(page);
        await shot(page, at("gs-built"));
        await week.within
          .locator('[data-id="build-menu"] [data-id="button"]')
          .first()
          .click();
        await shot(page, at("gs-build-menu"));
        await page.keyboard.press("Escape");
        await week.out.versions();
        await shot(page, at("gs-versions"));
        await page.keyboard.press("Escape");
        const { one } = twoOf(await week.all());
        await week.at(one).focus();
        await page.keyboard.press("Enter");
        await week.within.locator('[data-id="slot-input"]').fill("S");
        await page.waitForTimeout(400);
        await shot(page, at("gs-name-suggestions"));
        await page.keyboard.press("Escape");
      }));

    it(`manual build start, ${w}`, () =>
      walk(async (page) => {
        await to(page, "manualBuild");
        await weekOn(page, "manual-build")
          .within.locator('[data-id="start-week"]')
          .waitFor();
        await shot(page, at("manual-start"));
      }));

    it(`a week with no days, ${w}`, () =>
      walk(async (page) => {
        await to(page, "programs");
        const on = page.locator(".chip-box:checked + .chip-face");
        await on.first().waitFor();
        for (let n = await on.count(); n > 0; n = await on.count()) {
          await on.first().evaluate((face) => {
            (face.previousElementSibling as HTMLElement).click();
          });
          await page.waitForTimeout(300);
        }
        await to(page, "generatedSchedule");
        await page.locator(".empty-state").first().waitFor();
        await shot(page, at("gs-no-days"));
      }));

    it(`a camp with its setup still needed, ${w}`, () =>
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
          await page.getByRole("button", { name: /^Create/ }).click();
          await opened(page);
          found.length = 0;
          await to(page, "generatedSchedule");
          await page
            .locator('[data-id="still-needed-box"]')
            .waitFor({ state: "attached" });
          await shot(page, at("gs-still-needed"));
          assert.deepEqual(found, []);
        },
        { at: "try/" }
      ));

    it(`setup tables and details, ${w}`, () =>
      walk(async (page) => {
        await to(page, "programs");
        const chips = page
          .locator(".chip-box:not(:checked) + .chip-face")
          .first();
        await chips.waitFor();
        await page.waitForTimeout(600);
        await shot(page, at("setup-programs"));
        await to(page, "activities");
        await page
          .locator('[data-screen="activities"] lightning-input input')
          .first()
          .waitFor();
        await page.waitForTimeout(600);
        await shot(page, at("setup-activities"));
        await page
          .locator('[data-screen="activities"]:visible [data-id="details"]')
          .first()
          .click();
        await page.waitForTimeout(700);
        await shot(page, at("setup-activity-details"));
        await toNamed(page, "Electives");
        await page.waitForTimeout(700);
        await shot(page, at("setup-electives"));
        await page.locator('[data-id="details"]:visible').first().click();
        await page.waitForTimeout(700);
        await shot(page, at("setup-elective-details"));
      }));

    it(`a hover word on a dot, ${w}`, () =>
      walk(async (page) => {
        await to(page, "activities");
        const table = page.locator('[data-screen="activities"]:visible');
        const last = table
          .locator("tr[data-row]")
          .last()
          .locator("input")
          .first();
        await last.waitFor();
        const name = await table
          .locator("tr[data-row]")
          .first()
          .locator("input")
          .first()
          .inputValue();
        await last.fill(name);
        await last.press("Enter");
        const dot = table
          .locator('[data-id="same-name"] [data-id="dot"]')
          .first();
        await dot.waitFor();
        await (w === "390" ? dot.click() : dot.hover());
        await page.waitForTimeout(500);
        await shot(page, at("dot-words"));
      }));

    it(`special schedule: form, import, refused file, ${w}`, () =>
      walk(async (page) => {
        await openNew(page, "special-events", "Sports Day");
        await shot(page, at("special-start"));
        await page.locator('[data-id="add-block"]').click();
        await page.locator('[data-id="frame-form"]').waitFor();
        await shot(page, at("special-form"));
        await page.locator('[data-id="form-cancel"]').click();
        await page.locator('[data-id="import-file"]').setInputFiles({
          name: "sports-day.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(FILE)
        });
        await page
          .locator('[data-id="import-note"], [data-id="import-lines"]')
          .first()
          .waitFor();
        await shot(page, at("special-imported"));
        await page.locator('[data-id="import-file"]').setInputFiles({
          name: "picture.png",
          mimeType: "image/png",
          buffer: Buffer.from("not a schedule")
        });
        await page.locator('[data-id="error"]').waitFor();
        await shot(page, at("special-refused"));
      }));

    it(`deleted from setup: Update to match setup, ${w}`, () =>
      walk(async (page) => {
        const week = await generated(page).then(() => generate(page));
        const built = await week.all();
        const { one } = twoOf(built);
        await week.type(one, "Swim");
        await week.shows(built, { [one]: "Swim*" });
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
          .evaluate((el: HTMLElement) => el.click());
        await page
          .locator('[data-id="setup-match"] [data-id="change"]')
          .first()
          .waitFor();
        await shot(page, at("update-to-match"));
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
        await shot(page, at("apply-weeks"));
      }));
  }
});
