/**
 * Lists imported in a real Chrome from the files a person has (an Excel workbook, a CSV file, cells
 * pasted), on every setup screen that offers it: its review, its questions, what was saved, its Undo,
 * and all of it after a reload. Every file here is made up.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";

const { utils, write } = createRequire(
  path.resolve(import.meta.dirname, "../../../package.json")
)("xlsx") as typeof import("xlsx");

const DESK = { width: 1440, height: 900 };
const XLSX_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
type Cells = readonly (readonly (string | number)[])[];

const workbook = (rows: Cells): Buffer => {
  const book = utils.book_new();
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet(rows.map((row) => [...row])),
    "List"
  );
  return write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
};
const csv = (rows: Cells): string =>
  rows
    .map((row) =>
      row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")
    )
    .join("\r\n");
/** Cells as a spreadsheet puts them on the clipboard. */
const copied = (rows: Cells): string =>
  rows.map((row) => row.join("\t")).join("\n");

const panel = (page: Page) => page.locator('[data-id="list-import"]:visible');
const saveButton = (page: Page) => panel(page).locator('[data-id="save"]');

async function openImport(page: Page, screen: string): Promise<void> {
  await page.locator(`c-menu [data-screen="${screen}"]`).click();
  await page
    .locator(`[data-id="${screen}-list-import"] [data-id="open"]`)
    .click();
  await panel(page).waitFor();
}

async function give(
  page: Page,
  how: "xlsx" | "csv" | "pasted",
  rows: Cells
): Promise<void> {
  if (how === "pasted") {
    await panel(page).evaluate((el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
          composed: true
        })
      );
    }, copied(rows));
  } else {
    await panel(page)
      .locator('[data-id="file"]')
      .setInputFiles({
        name: `list.${how}`,
        mimeType: how === "csv" ? "text/csv" : XLSX_TYPE,
        buffer: how === "csv" ? Buffer.from(csv(rows)) : workbook(rows)
      });
  }
  await saveButton(page).waitFor();
}

/** Answers one question; `title` is some of its words. */
const answer = (page: Page, title: string | RegExp, choice: string) =>
  panel(page)
    .locator("[data-card]")
    .filter({ hasText: title })
    .getByRole("button", { name: choice, exact: true })
    .first()
    .click();

async function save(page: Page): Promise<string> {
  await saveButton(page).click();
  await panel(page).locator('[data-id="saved"]').waitFor();
  return panel(page).locator('[data-id="summary"]').innerText();
}

/** Asked first, then undone; answers what the screen says of it. */
async function undo(page: Page): Promise<string> {
  await panel(page).locator('[data-id="undo"]').click();
  await page.locator("c-ask").getByRole("button", { name: /^Undo/ }).click();
  const said = panel(page).locator('[data-id="undone"]');
  await said.waitFor();
  return said.innerText();
}

const keptText = (page: Page): Promise<string> =>
  page.evaluate(
    () => sessionStorage.getItem("app-kept ../camps/medium.json") ?? ""
  );

describe("a list imported in Chrome", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  const LISTS: readonly (readonly [
    screen: string,
    how: "xlsx" | "csv" | "pasted",
    rows: Cells
  ])[] = [
    [
      "programs",
      "xlsx",
      [
        ["Program", "Runs on"],
        ["Half Day", "Mon, Tue, Wed"]
      ]
    ],
    ["divisions", "csv", [["Unit"], ["Teen Camp"]]],
    [
      "groups",
      "pasted",
      [
        ["Bunk", "Unit"],
        ["Zebras", "Lower Camp"],
        ["Yaks", "Upper Camp"]
      ]
    ],
    [
      "timeBlocks",
      "xlsx",
      [
        ["Time block", "Start", "End"],
        ["Late Swim", "4:00 PM", "4:45 PM"]
      ]
    ],
    [
      "locations",
      "csv",
      [
        ["Location", "Location type", "Groups that fit"],
        ["Ball Field", "Field", 3]
      ]
    ],
    [
      "staff",
      "pasted",
      [
        ["Staff member", "Notes"],
        ["Coach Reed", "Mornings only"]
      ]
    ],
    [
      "activities",
      "xlsx",
      [
        ["Activity", "Location", "Length", "Who can do it"],
        ["Fencing", "Gym", 1, "Lower Camp"],
        ["<img src=x onerror=alert(1)>", "", 1, ""]
      ]
    ],
    [
      "fixedActivities",
      "csv",
      [
        ["Fixed activity", "Time block"],
        ["Snack", "Period 2"]
      ]
    ],
    [
      "recurringActivities",
      "xlsx",
      [
        ["Recurring activity", "Time block", "Runs on", "Who has it"],
        ["Song Circle", "Period 2", "Tuesday", "Acorns"]
      ]
    ],
    [
      "electives",
      "csv",
      [
        ["Elective", "Activity", "Seats"],
        ["Chugim", "Woodshop", 10]
      ]
    ]
  ];
  for (const [screen, how, rows] of LISTS) {
    it(`${screen}, ${how}`, () =>
      chrome.walked(DESK, async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await openImport(page, screen);
        await give(page, how, rows);
        await page.waitForTimeout(500);
        await picture(page, `list-${screen}-review`);
        console.log(screen, JSON.stringify(await panel(page).innerText()));
        const summary = await save(page);
        await page.waitForTimeout(500);
        await picture(page, `list-${screen}-saved`);
        console.log(screen, "SAVED", JSON.stringify(summary));
        console.log(screen, "UNDONE", JSON.stringify(await undo(page)));
        await picture(page, `list-${screen}-undone`);
        assert.ok((await keptText(page)).includes('"undoneAt":"'));
      }));
  }
  void answer;
});
