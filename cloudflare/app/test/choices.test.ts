/**
 * Campers' choices imported in a real Chrome from the sheet a camp has (an Excel workbook, then a CSV
 * file), in both made-up camps: how it was read, its questions, what comes in, the seats it is for, and
 * the next week's sheet, with what was answered remembered. Every camper here is made up.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { campWithTimes } from "../camps.ts";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { workbook, XLSX_TYPE, type Cells } from "./files.ts";

const DESK = { width: 1440, height: 900 };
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
  await page.locator('c-menu [data-screen="electives"]').click();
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
  await page.locator('c-menu [data-screen="generatedSchedule"]').click();
  await page.locator('[data-id="generate"] button').click();
  await page.locator('[data-id="publish"]:visible').waitFor();
  await page.waitForTimeout(900);
}
/** From the seats screen: its button while nobody has chosen, else its menu. */
async function openImport(page: Page): Promise<void> {
  await page.locator('c-menu [data-screen="electiveSeats"]').click();
  const seats = page.locator("c-elective-seats");
  await seats.locator(id("rail")).waitFor();
  await seats
    .locator(`${id("build-menu")} button, ${id("primary")}`)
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

describe("a choices sheet imported in Chrome", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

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
            await page.locator('c-menu [data-screen="roots"]').click();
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
});
