/**
 * The screens that carry the shared look (c/tokens), at a desk's width and the narrowest: each state
 * drawn, kept as a picture when PICTURES=<folder> says where, and checked that it all fits (FITS
 * below). The pictures are how a person judges the look, beside Generated Schedule; the checks
 * are what a person would have to see to know a button sits low or a message is cut.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { describe } from "node:test";
import type { Locator, Page } from "playwright-core";
import { notYet } from "../../test/app-doors.ts";
import { useChrome, type Chrome, type Size } from "./chrome.ts";
import { weekOn } from "./week-screens.ts";
import { menuGo } from "./menu-go.ts";

export const DESK: Size = { width: 1440, height: 900 };
/** The narrowest window there is (Greg: desktop only). */
const NARROWEST: Size = { width: 768, height: 1024 };
export const LEARNED = notYet(
  "LearnedController.getLearned",
  "LearnedController.getLearnedHistory"
);
export const PICTURES = process.env["PICTURES"] ?? "";

/**
 * What does not fit on the screen as it is, read from the page itself, as a person sees it: a
 * button beside its field level with it, its words in the middle; no button standing on its own
 * under 32 px (the bar's items are the compact ones); everything in a bar on one line, a lone
 * arrow level with its box; a message that says what was done or refused read whole, not cut; and
 * no page wider than its window. It also says what it saw to check (saw): a check that found
 * nothing to look at has checked nothing, so each state says what it must hold (Hold) and a
 * state missing one fails.
 */
export const FITS = `(() => {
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
  const seen = (el) => {
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = texts.nextNode(); n; n = texts.nextNode()) {
      if (!(n.textContent || "").trim()) continue;
      // Words kept for a screen reader only (a 1 px box, clipped) are not words to see.
      if (n.parentElement && n.parentElement !== el && n.parentElement.getBoundingClientRect().width <= 2) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      if ([...range.getClientRects()].some((r) => r.width > 2 && r.height > 2)) return true;
    }
    return false;
  };
  const middle = (el) => {
    const box = el.getBoundingClientRect();
    return box.top + box.height / 2;
  };
  const named = (el) =>
    el.getAttribute("data-id") || String(el.className).split(" ")[0] || el.tagName.toLowerCase();
  const problems = [];
  const saw = { items: 0, bar: 0, message: 0, foot: 0, choice: 0 };
  const items = all(".scheduler-item").filter(shown);
  saw.items = items.length;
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
    saw.foot += 1;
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
    if (level.length > 0) saw.bar += 1;
    const row = centres[Math.floor(centres.length / 2)];
    for (const el of level) {
      const c = at(el);
      if (c !== null && Math.abs(c - row) > 6) problems.push("a bar is not on one line: " + named(el) + " is " + Math.round(c - row) + " px off the row");
    }
  }
  for (const el of items) {
    const lone = el.querySelector("svg");
    if (!lone || seen(el) || !shown(lone)) continue;
    // Its words sit over a bar's arrows on a phone, so the box's middle is lifted by half its foot.
    const lifted = middle(el) - parseFloat(getComputedStyle(el).paddingBottom) / 2;
    if (Math.abs(middle(lone) - lifted) > 3) {
      problems.push("an arrow is " + Math.round(middle(lone) - lifted) + " px off the middle of its box: " + named(el));
    }
  }
  for (const note of all('[data-id="error"], [data-id="import-note"]').filter(shown)) {
    saw.message += 1;
    const words = (note.shadowRoot || note).querySelector(".words");
    if (!words) {
      problems.push("a message has no words to read: " + named(note));
    } else if (window.innerWidth <= 480 && words.scrollWidth > words.clientWidth + 1) {
      problems.push("a message is cut: " + named(note));
    }
  }
  for (const el of all('[data-id="name-options"] .option_on').filter(shown)) {
    saw.choice += 1;
    const style = getComputedStyle(el);
    // The line itself: an inset ring of 2 px or more, in the highlight colour, not the fill's.
    const probe = document.createElement("i");
    probe.style.color = "var(--scheduler-color-highlight)";
    el.appendChild(probe);
    const ink = getComputedStyle(probe).color;
    probe.remove();
    const lengths = (style.boxShadow.match(/-?[0-9.]+px/g) || []).map(parseFloat);
    const ring = style.boxShadow.includes(ink) && style.boxShadow.includes("inset") && lengths.length >= 4 && lengths[3] >= 2;
    const outlined = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2 && style.outlineColor === ink;
    if (!ring && !outlined) problems.push("the choice under the arrow keys has no 2 px line in the highlight colour: " + style.boxShadow);
  }
  const doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth + 1) problems.push("the page is " + (doc.scrollWidth - doc.clientWidth) + " px wider than its window");
  return { problems, saw };
})()`;

/** What a state must hold for its check to have looked at something (see FITS). */
export type Hold =
  "items" | "bar" | "message" | "foot" | "choice" | { readonly has: string };

/** What the walk found that does not fit, kept to be said at its end. */
export const found: string[] = [];

/**
 * A message that must be on the page, in the window, saying this, now and still after a few
 * seconds: a fit check that finds no message has checked nothing. A refusal stays until the next
 * action, so it is looked for again after the time a person takes to read it.
 */
export async function mustShow(
  page: Page,
  name: string,
  selector: string,
  words: RegExp
): Promise<void> {
  for (const [when, wait] of [
    ["at once", 0],
    ["after 3 seconds", 3000]
  ] as const) {
    await page.waitForTimeout(wait);
    const note = page.locator(selector).first();
    const box = (await note.count()) > 0 ? await note.boundingBox() : null;
    const view = page.viewportSize();
    const said = box === null ? "" : await note.innerText();
    if (
      box === null ||
      view === null ||
      box.y < 0 ||
      box.y + box.height > view.height ||
      box.x < 0 ||
      box.x + box.width > view.width
    ) {
      found.push(`${name}: the message is not in the window ${when}`);
    } else if (!words.test(said)) {
      found.push(`${name}: the message says "${said}" ${when}`);
    }
  }
}

/** How many states this walk has checked: a walk that checked none passes nothing. */
export const checked = { count: 0 };

/**
 * One state: whether it all fits, that it holds what it must (holds, never empty), and its
 * picture when PICTURES says where.
 */
export async function shot(
  page: Page,
  name: string,
  holds: readonly Hold[],
  of?: Locator
): Promise<void> {
  assert.ok(holds.length > 0, `${name}: say what this state must hold`);
  assert.ok(
    holds.some((hold) => typeof hold !== "string" || hold === "choice"),
    `${name}: name something only this screen has ({ has: selector })`
  );
  checked.count += 1;
  await page.waitForTimeout(500);
  const { problems, saw } = await page.evaluate<{
    problems: string[];
    saw: Record<string, number>;
  }>(FITS);
  for (const problem of problems) {
    found.push(`${name}: ${problem}`);
  }
  for (const hold of holds) {
    if (typeof hold === "string") {
      if (saw[hold] === 0) {
        found.push(`${name}: nothing to check, it holds no ${hold}`);
      }
    } else if (!(await page.locator(hold.has).first().isVisible())) {
      found.push(`${name}: nothing to check, ${hold.has} is not on the page`);
    }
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

export const menuRow = (page: Page) =>
  page.getByRole("button", { name: /^Menu/ });
/** To a screen by its menu, opened first where the page is narrow. */
export async function to(page: Page, screen: string): Promise<void> {
  if (await menuRow(page).isVisible()) {
    await menuRow(page).click();
  }
  await menuGo(page, screen);
  await page.waitForTimeout(500);
}
export async function toNamed(page: Page, name: string): Promise<void> {
  if (await menuRow(page).isVisible()) {
    await menuRow(page).click();
  }
  const open = page.locator('c-menu [data-id="menu-open"]');
  if (await open.isVisible()) {
    await open.click();
  }
  await page.locator("c-menu").getByText(name, { exact: true }).click();
  await page.waitForTimeout(700);
}
export const opened = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();

export async function generated(page: Page) {
  await to(page, "generatedSchedule");
  const week = weekOn(page, "generated-schedule");
  return week;
}
export async function generate(page: Page) {
  const week = weekOn(page, "generated-schedule");
  await page.locator('[data-id="generate"]').click();
  await week.cells.first().waitFor();
  await page.waitForTimeout(1500);
  return week;
}

export const FILE = [
  "Time,Red,Gold",
  "9:00 AM - 9:45 AM,Swim,Tug of war",
  "10:00 AM - 10:45 AM,Relay races,Swim"
].join("\n");

export async function openNew(
  page: Page,
  table: string,
  name: string
): Promise<void> {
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

export const LEARNED_ROWS = [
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

/** Each state of a group walked at a desk's width and at the narrowest, and every one checked. */
export function fitWalk(
  group: string,
  define: (here: {
    readonly w: string;
    readonly size: Size;
    readonly at: (name: string) => string;
    readonly chrome: () => Chrome;
    readonly walk: (
      walking: (page: Page) => Promise<void>,
      but?: Parameters<Chrome["walked"]>[2]
    ) => Promise<void>;
  }) => void
): void {
  describe(`${group}: the touched screens, and whether they fit`, () => {
    const chrome = useChrome();
    for (const [w, size] of [
      ["1440", DESK],
      ["768", NARROWEST]
    ] as const) {
      define({
        w,
        size,
        at: (name) => `${name}-${w}`,
        chrome: () => chrome,
        walk: (walking, but = {}) =>
          chrome.walked(
            size,
            async (page) => {
              await opened(page);
              found.length = 0;
              checked.count = 0;
              await walking(page);
              assert.ok(checked.count > 0, "the walk checked no state");
              assert.deepEqual(found, []);
            },
            but
          )
      });
    }
  });
}
