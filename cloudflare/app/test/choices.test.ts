/**
 * Campers' choices imported in a real Chrome from the sheet a camp has (an Excel workbook, then a CSV
 * file), in both made-up camps: how it was read, its questions, what comes in, the seats it is for, and
 * the next week's sheet, with what was answered remembered. Every camper here is made up.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { campWithTimes } from "../camps.ts";
import {
  focused,
  picture,
  useChrome,
  NARROWEST,
  resize,
  type Size
} from "./chrome.ts";
import { workbook, XLSX_TYPE, type Cells } from "./files.ts";
import { room } from "./kept-in-tab.ts";
import { menuGo } from "./menu-go.ts";

const DESK: Size = { width: 1440, height: 900 };
const HEAD = [
  "Camper",
  "Camper ID",
  "Bunk",
  "1st choice",
  "2nd choice",
  "Comments"
];
const id = (name: string): string => `[data-id="${name}"]:visible`;
const part = (page: Page, name: string) =>
  page.locator("c-choices-import").locator(id(name));

/** The small camp has no electives yet: brought in as a list, as a person would first. */
async function addElectives(page: Page): Promise<void> {
  await menuGo(page, "electives");
  await page
    .locator('[data-id="electives-list-import"] [data-id="open"]')
    .click();
  const list = page.locator('[data-id="list-import"]:visible');
  await list.locator('[data-id="file"]').setInputFiles({
    name: "electives.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Elective set,Activity,Seats\r\nChugim,Archery,10\r\nChugim,Swim,10"
    )
  });
  await list.locator('[data-id="save"]').click();
  await list.locator('[data-id="saved"]').waitFor();
}
async function buildTheWeek(page: Page): Promise<void> {
  await page.locator('c-roots [data-card="weeks"]').waitFor();
  await menuGo(page, "generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  await page.locator('[data-id="publish-menu"]:visible').waitFor();
  await page.waitForTimeout(900);
}
/** From the seats screen: its button while nobody has chosen, else its menu. */
async function openImport(page: Page): Promise<void> {
  await menuGo(page, "electiveSeats");
  const seats = page.locator("c-elective-seats");
  await seats.locator(id("rail")).waitFor();
  await seats
    .locator(`${id("build-menu")} > [data-id="button"], ${id("primary")}`)
    .first()
    .click();
  const row = seats.locator(id("bring-in"));
  const drop = part(page, "drop");
  await row.or(drop).first().waitFor();
  if (await row.isVisible()) {
    await row.click();
  }
  await drop.waitFor();
}
async function give(page: Page, name: string, buffer: Buffer): Promise<void> {
  await page
    .locator("c-choices-import")
    .locator('[data-id="file"]')
    .setInputFiles({
      name,
      mimeType: name.endsWith("csv") ? "text/csv" : XLSX_TYPE,
      buffer
    });
  await part(page, "readbacks").waitFor();
}
const next = (page: Page): Promise<void> => part(page, "forward").click();
/** Answers one name the season has no activity of, or that two campers share. */
const answer = (page: Page, about: string, how: string): Promise<void> =>
  page
    .locator("c-choices-import .row:visible")
    .filter({ hasText: about })
    .locator(`[data-answer="${how}"]`)
    .first()
    .click();
const lines = (page: Page): Promise<string[]> =>
  part(page, "lines").locator("p").allInnerTexts();
async function bring(page: Page): Promise<string> {
  await part(page, "primary").click();
  await part(page, "done").waitFor();
  return part(page, "done").innerText();
}

/** Presses `key` until the cursor is on what reads so. */
async function reach(page: Page, key: string, what: RegExp): Promise<void> {
  const passed: string[] = [];
  for (let i = 0; i < 40; i += 1) {
    const on = await focused(page);
    if (what.test(on)) {
      return;
    }
    passed.push(on);
    await page.keyboard.press(key);
  }
  assert.fail(`never on ${String(what)}: ${passed.join(" | ")}`);
}
/** The cursor comes to rest on what reads so, by itself. */
async function restsOn(page: Page, what: RegExp): Promise<void> {
  for (let i = 0; i < 50 && !what.test(await focused(page)); i += 1) {
    await page.waitForTimeout(100);
  }
  assert.match(await focused(page), what);
}
/** Nothing cut, off the page, or over something else, however narrow the window. */
async function fits(page: Page): Promise<void> {
  const wrong = await page.locator("c-choices-import").evaluate((host) => {
    const all = (selector: string): HTMLElement[] =>
      [
        ...(host.shadowRoot ?? host).querySelectorAll<HTMLElement>(selector)
      ].filter((one) => one.getClientRects().length > 0);
    const said = (one: HTMLElement): string =>
      one.textContent.trim().slice(0, 40);
    const rail = all(".rail .scheduler-item");
    return [
      ...(document.documentElement.scrollWidth > window.innerWidth
        ? ["the page slides sideways"]
        : []),
      ...all(".rail .scheduler-item, .row, .row > span, .line, .readback")
        .filter((one) => {
          const { left, right } = one.getBoundingClientRect();
          return left < 0 || right > window.innerWidth;
        })
        .map((one) => `off the page: ${said(one)}`),
      ...all(".row > span:not(.corner), .sheet td, .sheet th")
        .filter((one) => one.scrollWidth > one.clientWidth + 1)
        .map((one) => `cut: ${said(one)}`),
      ...all(".sheet .tags span")
        .filter((one) => one.scrollHeight > one.clientHeight + 1)
        .map((one) => `cut top and bottom: ${said(one)}`),
      // A word in the sheet is never split over two lines: these all fit the sheet, so a split means
      // a column was not given the room.
      ...all(".sheet td").flatMap((cell) =>
        [...cell.childNodes]
          .filter((one) => one.nodeType === Node.TEXT_NODE)
          .flatMap((text) =>
            [...(text.textContent ?? "").matchAll(/\S+/g)]
              .filter((word) => {
                const range = document.createRange();
                range.setStart(text, word.index);
                range.setEnd(text, word.index + word[0].length);
                const lines = [...range.getClientRects()].map(({ top }) => top);
                return new Set(lines).size > 1;
              })
              .map((word) => `split: ${word[0]}`)
          )
      ),
      ...rail.flatMap((one, i) =>
        rail.slice(i + 1).flatMap((other) => {
          const [a, b] = [
            one.getBoundingClientRect(),
            other.getBoundingClientRect()
          ];
          return a.left < b.right - 1 &&
            b.left < a.right - 1 &&
            a.top < b.bottom - 1 &&
            b.top < a.bottom - 1
            ? [`${said(one)} over ${said(other)}`]
            : [];
        })
      )
    ];
  });
  assert.deepEqual(wrong, []);
}

describe("a choices sheet imported in Chrome", () => {
  const chrome = useChrome();

  for (const key of ["small", "medium"] as const) {
    const camp = campWithTimes(key);
    const [first = "", second = ""] = camp.groups.map(({ name }) => name);
    const [set] = camp.electiveSets;
    const run = `${set?.name ?? "Chugim"} · ${camp.week.name}`;
    const already = camp.campers.length;
    const sheet: Cells = [
      HEAD,
      ["Zuzu Fizzlewick", "901", first, "Archery", "Photo Club", "<b>=1+1</b>"],
      ["Omi Tanglefoot", "", first, "Archery", "Underwater Chess", ""],
      ["Omi Tanglefoot", "", second, "Photo Club", "Archery", ""]
    ];

    it(`${key}: reads it, asks, imports it, and remembers the answers`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          if (set === undefined) {
            await page.locator('c-roots [data-card="weeks"]').waitFor();
            await addElectives(page);
            await menuGo(page, "roots");
          }
          await buildTheWeek(page);
          await openImport(page);
          await give(page, "choices.xlsx", workbook({ Choices: sheet }));
          await picture(page, `choices-${key}-1-read`);
          await next(page);
          await answer(page, "Photo Club", "add");
          await answer(page, "Underwater Chess", "leave");
          await answer(page, "Omi Tanglefoot", "different");
          await picture(page, `choices-${key}-2-questions`);
          await next(page);
          const [count = "", ...more] = (
            await part(page, "lines")
              .waitFor()
              .then(() => lines(page))
          ).map((line) => line.trim());
          assert.match(count, /^3 \S+: 3 new$/);
          assert.ok(
            more.some((line) => line.startsWith("Added: Photo Club")),
            more.join("; ")
          );
          assert.equal(
            more.some((line) => line.includes("on this sheet")),
            already > 0
          );
          await picture(page, `choices-${key}-3-what-comes-in`);
          assert.match(
            await bring(page),
            new RegExp(`^Imported 3 \\S+ to "${run}"\\.$`)
          );
          await picture(page, `choices-${key}-4-done`);

          await part(page, "to-seats").click();
          const seats = page.locator("c-elective-seats");
          // The small camp's electives have no time in the week yet, and the seats screen says so.
          const seated = async (): Promise<void> => {
            if (set === undefined) {
              await seats
                .getByText(`Chugim isn't on ${camp.week.name}'s `)
                .first()
                .waitFor();
              return;
            }
            await seats.locator('[data-view="camper"]').click();
            const campers = seats.locator(id("by-camper"));
            await campers.waitFor();
            assert.equal(
              await campers.locator(".camper-name").count(),
              already + 3
            );
          };
          await seated();
          await picture(page, `choices-${key}-5-seats`);

          // After a reload, the next sheet: one camper changed their mind, and one Omi is on it.
          await page.reload();
          await openImport(page);
          await give(
            page,
            "again.csv",
            Buffer.from(
              [
                HEAD,
                ["Zuzu Fizzlewick", "901", first, "Photo Club", "", ""],
                ["Omi Tanglefoot", "", second, "Underwater Chess", "Archery"]
              ]
                .map((row) => row.join(","))
                .join("\r\n")
            )
          );
          await next(page);
          // Photo Club is one of the season's now, and Underwater Chess was left out before.
          await part(page, "remembered").waitFor();
          assert.equal(
            await page
              .locator("c-choices-import [data-settle]:visible .n")
              .getByText("Photo Club", { exact: true })
              .count(),
            0
          );
          await next(page);
          const which = page.locator("c-choices-import [data-which]:visible");
          await which.waitFor();
          assert.equal(await part(page, "primary").count(), 0);
          await picture(page, `choices-${key}-6-which-camper`);
          await which.getByRole("combobox").click();
          await page
            .getByRole("option", { name: `Omi Tanglefoot, ${second}` })
            .click();
          await part(page, "lines")
            .getByText(/^2 \S+: 2 already here$/)
            .waitFor();
          await bring(page);
          await part(page, "to-seats").click();
          await seated();
        },
        { at: `try/${key}/` }
      ));
  }

  it("is answered by keyboard in the narrowest window, the cursor kept at each step and after a refusal", () =>
    chrome.walked(DESK, async (page) => {
      await buildTheWeek(page);
      await openImport(page);
      const [first = "", second = ""] = campWithTimes("medium").groups.map(
        ({ name }) => name
      );
      const long =
        "Underwater Basket Weaving with Ms. Fizzlewick's Other Friends";
      const at = async (name: string): Promise<void> => {
        await resize(page, NARROWEST);
        await fits(page);
        await picture(page, `choices-768-${name}`);
      };
      await resize(page, NARROWEST);
      await page
        .locator("c-choices-import")
        .locator('[data-id="file"]')
        .setInputFiles({
          name: "nobody.csv",
          mimeType: "text/csv",
          buffer: Buffer.from("Hello\r\nthere")
        });
      await part(page, "error").waitFor();
      await restsOn(page, /^BUTTON Choose a File$/);
      await give(
        page,
        "the second week's choices, from the office.xlsx",
        workbook({
          Choices: [
            HEAD,
            ["Zuzu Fizzlewick", "901", first, "Archery", "Photo Club", "Hi"],
            ["Omi Tanglefoot", "", first, "Archery", long, ""],
            ["Omi Tanglefoot", "", second, "Photo Club", "Archery", ""]
          ]
        })
      );
      await restsOn(page, /^H3 How the Sheet Was Read$/);
      // High contrast paints no shadow, so the ring is an outline there.
      await page.emulateMedia({ forcedColors: "active" });
      await reach(page, "Shift+Tab", /^BUTTON That's right$/);
      const ring = await part(page, "primary").evaluate(
        (button) => getComputedStyle(button).outlineStyle
      );
      assert.equal(ring, "solid");
      await page.emulateMedia({ forcedColors: "none" });
      await at("1-read");

      await page.keyboard.press("Enter");
      await restsOn(page, /^H3 What Needs a Look$/);
      for (const [what, key] of [
        [/^BUTTON Add As an Activity: Photo Club /, "Space"],
        [/^BUTTON Leave Out Underwater /, "Enter"],
        [/^BUTTON Omi Tanglefoot, .*: Different /, "Enter"]
      ] as const) {
        await reach(page, "Tab", what);
        await page.keyboard.press(key);
        await restsOn(page, what);
        const pressed = page.locator(
          'c-choices-import button[aria-pressed="true"]:focus'
        );
        assert.equal(await pressed.count(), 1, String(what));
      }
      await at("2-questions");

      await reach(page, "Shift+Tab", /^BUTTON Next$/);
      await page.keyboard.press("Enter");
      await restsOn(page, /^H3 What Comes In$/);
      await part(page, "lines").waitFor();
      await at("3-what-comes-in");

      // The tab is full: refused, and Import is there to press again.
      await reach(page, "Shift+Tab", /^BUTTON Import$/);
      await room(page, false);
      await page.keyboard.press("Enter");
      await part(page, "error").waitFor();
      await restsOn(page, /^BUTTON Import$/);
      await at("4-refused");
      await room(page, true);
      await page.keyboard.press("Enter");
      await part(page, "done").waitFor();
      await restsOn(page, /^P Imported 3 /);
      assert.equal(await part(page, "error").count(), 0);
      await at("5-done");
    }));
});
