/**
 * Lists imported in a real Chrome from the files a person has (an Excel workbook, a CSV file, cells
 * pasted), on every setup screen that offers it: its review, its questions, what was saved, its Undo,
 * and all of it after a reload. Every file here is made up.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { bytesOf } from "../page/file-bytes.ts";
import { workbookWith, zipOf } from "../../test/zips.ts";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { keptIn } from "./kept-in-tab.ts";
import { workbook, XLSX_TYPE, type Cells } from "./files.ts";

const MB = 1024 * 1024;
const DESK = { width: 1440, height: 900 };
const csv = (rows: Cells): string =>
  rows
    .map((row) =>
      row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")
    )
    .join("\r\n");
const TOO_MUCH =
  "That file is too big to open. Nothing was imported. Save a copy with only the sheets you need, and try again.";
/** A workbook whose one sheet is this, however odd. */
const withSheet = (sheet: string): Buffer =>
  zipOf(
    Object.entries({
      "[Content_Types].xml":
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      "xl/workbook.xml":
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="List" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":
        '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml": sheet
    }).map(([name, holds]) => ({ name, holds: Buffer.from(holds) }))
  );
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
        buffer:
          how === "csv" ? Buffer.from(csv(rows)) : workbook({ List: rows })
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
  await page.locator("c-ask").getByRole("button", { name: /^Undo/i }).click();
  const said = panel(page).locator('[data-id="undone"]');
  await said.waitFor();
  return said.innerText();
}

/** All this tab keeps of the camp, as text; none before anything is changed. */
async function keptText(page: Page): Promise<string> {
  const kept = await keptIn(page);
  return kept.camp === null && kept.rows.length === 0
    ? ""
    : JSON.stringify(kept);
}

describe("a list imported in Chrome", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  /** Each list, how it comes, and the kind it adds as the screen says it. */
  const LISTS: readonly (readonly [
    screen: string,
    how: "xlsx" | "csv" | "pasted",
    rows: Cells,
    adds: readonly string[]
  ])[] = [
    [
      "programs",
      "xlsx",
      [
        ["Program", "Runs on"],
        ["Half Day", "Mon, Tue, Wed"]
      ],
      ["1 program"]
    ],
    ["divisions", "csv", [["Division"], ["Teen Camp"]], ["1 division"]],
    [
      "groups",
      "pasted",
      [
        ["Bunk", "Division"],
        ["Zebras", "Lower Camp"],
        ["Yaks", "Upper Camp"]
      ],
      ["2 Bunks"]
    ],
    [
      "timeBlocks",
      "xlsx",
      [
        ["Time block", "Start", "End"],
        ["Late Swim", "4:00 PM", "4:45 PM"]
      ],
      ["1 time block"]
    ],
    [
      "locations",
      "csv",
      [
        ["Location", "Location type", "Bunks that fit"],
        ["Ball Field", "Field", 3]
      ],
      ["1 location", "1 location type"]
    ],
    [
      "staff",
      "pasted",
      [
        ["Staff member", "Notes"],
        ["Coach Reed", "Mornings only"]
      ],
      ["1 staff member"]
    ],
    [
      "activities",
      "xlsx",
      [
        ["Activity", "Location", "Length", "Who can do it"],
        ["Fencing", "Gym", 1, "Lower Camp"],
        ["<img src=x onerror=alert(1)>", "", 1, ""]
      ],
      ["2 activities"]
    ],
    [
      "fixedActivities",
      "csv",
      [
        ["Fixed activity", "Time block"],
        ["Snack", "Period 2"]
      ],
      ["1 fixed activity"]
    ],
    [
      "recurringActivities",
      "xlsx",
      [
        ["Recurring activity", "Time block", "Runs on", "Who"],
        ["Song Circle", "Period 2", "Tuesday", "Acorns"]
      ],
      ["1 recurring activity"]
    ],
    [
      "electives",
      "csv",
      [
        ["Elective set", "Activity", "Seats"],
        ["Chugim", "Woodshop", 10]
      ],
      ["1 elective"]
    ]
  ];
  for (const [screen, how, rows, adds] of LISTS) {
    it(`${screen}, ${how}`, () =>
      chrome.walked(DESK, async (page) => {
        const name = String(rows[1]?.[screen === "electives" ? 1 : 0]);
        await openImport(page, screen);
        await give(page, how, rows);
        await picture(page, `list-${screen}-1-review`);
        const summary = await save(page);
        await picture(page, `list-${screen}-2-saved`);
        assert.deepEqual(
          summary.split("\n"),
          adds.map((one) => `Added ${one}`)
        );
        assert.ok((await keptText(page)).includes(JSON.stringify(name)));
        assert.equal(
          await undo(page),
          `Import undone. Removed ${adds.join(" and ")} it added.`
        );
        await picture(page, `list-${screen}-3-undone`);
        await page.reload();
        await page
          .locator(`[data-id="${screen}-list-import"] [data-id="open"]`)
          .waitFor();
        const { rows: keptRows } = JSON.parse(await keptText(page)) as {
          rows: { kind: string; row: { undoneAt: string | null } }[];
        };
        const [one, ...more] = keptRows.filter(
          ({ kind }) => kind === "imports"
        );
        assert.equal(typeof one?.row.undoneAt, "string");
        assert.equal(more.length, 0);
      }));
  }

  it("asks its questions, saves nothing before they are answered, and remembers the answers", () =>
    chrome.walked(DESK, async (page) => {
      const rows = [
        ["Activity", "Location", "Length", "Who can do it"],
        ["Swim", "Lake Dock", 2, ""],
        ["Fencing", "Gym", 1, "Bears"],
        ["Fencing", "Gym", 2, "Bears"]
      ];
      await openImport(page, "activities");
      await give(page, "xlsx", rows);
      await picture(page, "questions-1-asked");
      assert.ok(await saveButton(page).isDisabled());
      assert.equal(await keptText(page), "");
      await answer(page, "Rows for “Fencing” differ", "Row 4: 2");
      await answer(page, "“Bears” is new. What is it?", "Bunk in Lower Camp");
      await panel(page)
        .getByRole("button", { name: /^Use the File's/i })
        .first()
        .click();
      await picture(page, "questions-2-answered");
      assert.deepEqual((await save(page)).split("\n").sort(), [
        "Added 1 Bunk",
        "Added 1 activity",
        "Changed 1 activity"
      ]);
      await picture(page, "questions-3-saved");
      // The same file again, after a reload: only which of its own rows is right is asked anew.
      await page.reload();
      await openImport(page, "activities");
      await give(page, "xlsx", rows);
      await picture(page, "questions-4-asked-again");
      assert.deepEqual(
        await panel(page).locator("[data-card] .card-title").allInnerTexts(),
        ["Rows for “Fencing” differ"]
      );
      await panel(page).locator('[data-id="close"]').click();
      // And Settings says what was learned.
      await page.locator('c-menu [data-screen="learned"]').click();
      const learned = page
        .locator("c-learned li", { hasText: "Bears" })
        .first();
      await learned.waitFor();
      await learned.scrollIntoViewIfNeeded();
      await picture(page, "questions-5-learned");
    }));

  it("adds special days, started from the regular day, and special events, and undoes them", () =>
    chrome.walked(DESK, async (page) => {
      await openImport(page, "specialEvents");
      await give(page, "csv", [
        ["Special event", "Kind", "Notes"],
        ["Color War", "Special day", "Wear <b>white</b>"],
        ["Talent Show", "Special event", ""]
      ]);
      await picture(page, "special-events-1-review");
      assert.deepEqual((await save(page)).split("\n"), [
        "Added 1 special day",
        "Added 1 special event",
        "Not copied, since they don't run every day: Cabin Clean-Up and Cabin Visit.",
        "Not copied, since they don't run every week: Flag Raising."
      ]);
      await picture(page, "special-events-2-saved");
      assert.ok((await keptText(page)).includes('"Color War"'));
      assert.equal(
        await undo(page),
        "Import undone. Removed 1 special day and 1 special event it added."
      );
      await picture(page, "special-events-3-undone");
      // Gone from setup; what the undone import brought in stays in its own record.
      const { camp } = JSON.parse(await keptText(page)) as {
        camp: {
          seasons: {
            setup: { specialDays: object[]; specialEvents: object[] };
          }[];
        };
      };
      const setup = camp.seasons[0]?.setup;
      assert.deepEqual([setup?.specialDays, setup?.specialEvents], [[], []]);
    }));

  it("imports a camp worksheet on Roots, and undoes it there", () =>
    chrome.walked(DESK, async (page) => {
      await page
        .locator('[data-id="workbook-import"] [data-id="open"]')
        .click();
      await panel(page)
        .locator('[data-id="file"]')
        .setInputFiles({
          name: "camp.xlsx",
          mimeType: XLSX_TYPE,
          buffer: workbook({
            "Camp words": [
              ["Shoresh word", "Camp word", "Camp word (more than one)"],
              ["Group", "Cabin", "Cabins"]
            ],
            Sessions: [
              ["Session", "Start", "End"],
              ["Opening", "2026-07-06", "2026-07-10"]
            ],
            Locations: [
              ["Location", "Bunks that fit"],
              ["Ball Field", 3]
            ],
            Activities: [
              ["Activity", "Location", "Length"],
              ["Kickball", "Ball Field", 1]
            ]
          })
        });
      await saveButton(page).waitFor();
      await picture(page, "worksheet-1-review");
      const all = panel(page).locator('[data-id="change-all"]');
      if ((await all.count()) > 0) {
        await all.click();
      }
      await picture(page, "worksheet-2-answered");
      assert.equal(
        await save(page),
        "Added 1 activity\nAdded 1 location\nChanged 1 camp word\nChanged 1 Session"
      );
      await picture(page, "worksheet-3-saved");
      await page.reload();
      const last = page.locator('[data-id="undo-import"]');
      await last.waitFor();
      await page
        .locator('c-menu [data-screen="groups"]', { hasText: "Cabins" })
        .waitFor();
      await picture(page, "worksheet-4-roots");
      await last.click();
      await page
        .locator("c-ask")
        .getByRole("button", { name: /^Undo/i })
        .click();
      await last.waitFor({ state: "detached" });
      await page
        .locator('c-menu [data-screen="groups"]', { hasText: "Bunks" })
        .waitFor();
      await page.waitForTimeout(500);
      await picture(page, "worksheet-5-undone");
      assert.doesNotMatch(
        JSON.stringify(
          (JSON.parse(await keptText(page)) as { camp: object }).camp
        ),
        /Kickball|Ball Field|Opening|Cabins/
      );
    }));

  /** An Activities list given as this file, which is refused; answers what the screen says and how long it took. */
  async function refused(
    page: Page,
    buffer: Buffer
  ): Promise<{ readonly said: string; readonly took: number }> {
    await openImport(page, "activities");
    const from = Date.now();
    await panel(page)
      .locator('[data-id="file"]')
      .setInputFiles({ name: "list.xlsx", mimeType: XLSX_TYPE, buffer });
    const said = page.locator('[data-id="error"]:visible').first();
    await said.waitFor();
    const took = Date.now() - from;
    // The keyboard is where it was, on the button that waited.
    await panel(page).locator('[data-id="choose"]:focus').waitFor();
    return { said: await said.innerText(), took };
  }

  it("refuses at once a file that isn't what it says", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const enormous = {
          name: "xl/worksheets/sheet1.xml",
          holds: Buffer.alloc(600 * MB)
        };
        const files = {
          "a part's marker is wrong": workbookWith([
            { ...enormous, marker: 0x05034b50 }
          ]),
          "the list's marker is wrong": workbookWith([
            { ...enormous, listedMarker: 0x02014b51 }
          ]),
          "it says two numbers of parts": workbookWith([enormous], {
            says: { count: 1, countOnDisk: 2 }
          }),
          "it says it is small": workbookWith([{ ...enormous, says: 10 }])
        };
        for (const [why, buffer] of Object.entries(files)) {
          const { said, took } = await refused(page, buffer);
          assert.equal(said, "That file could not be read. Try again.", why);
          assert.ok(took < 5000, `${why}: ${String(took)} ms`);
          await page.reload();
        }
      },
      {
        // The support code of each, as the screen gives any error it can't explain one.
        allowed: [
          "a part isn't where it is listed",
          "its list stops too soon",
          "it says two numbers of parts",
          "a part can't be unpacked"
        ].flatMap((why) => [
          new RegExp(`^Shoresh \\S+: .*Not a whole workbook: ${why}`),
          /^Shoresh \S+: not kept in this camp's Salesforce\.$/
        ])
      }
    ));

  it("says what to do with a file that isn't Excel's, and refuses one of 60,000 parts", () =>
    chrome.walked(DESK, async (page) => {
      const notExcel =
        "Shoresh reads Excel files. Save it as Excel (.xlsx) and try again.";
      for (const [buffer, says] of [
        [
          zipOf([
            { name: "META-INF/manifest.xml", holds: Buffer.from("<a/>") }
          ]),
          notExcel
        ],
        [zipOf([{ name: "Index.zip", holds: workbookWith([]) }]), notExcel],
        [
          workbookWith(
            Array.from({ length: 60_000 }, (_, i) => ({
              name: `xl/media/${String(i)}`
            }))
          ),
          "That file has too many parts (over 5,000) to import safely. Nothing was imported."
        ]
      ] as const) {
        const { said, took } = await refused(page, buffer);
        assert.equal(said, says);
        assert.ok(took < 5000, `${String(took)} ms`);
        await picture(
          page,
          says === notExcel ? "refused-not-excel" : "refused-parts"
        );
        await page.reload();
      }
    }));

  it("refuses a small file that unpacks to something enormous, and goes on working", () =>
    chrome.walked(DESK, async (page) => {
      const { said, took } = await refused(
        page,
        workbookWith([
          {
            name: "xl/worksheets/sheet1.xml",
            holds: Buffer.alloc(600 * MB)
          }
        ])
      );
      assert.equal(
        said,
        "That file is too large to import (over 100 MB once it is opened). Nothing was imported."
      );
      assert.ok(took < 5000, `${String(took)} ms`);
      await picture(page, "refused-unpacks-large");
      await give(page, "xlsx", [["Activity"], ["Chess"]]);
      assert.deepEqual((await save(page)).split("\n"), ["Added 1 activity"]);
    }));

  /** Any file, given to the open import. */
  const giveFile = (page: Page, buffer: Buffer): Promise<void> =>
    panel(page)
      .locator('[data-id="file"]')
      .setInputFiles({ name: "list.xlsx", mimeType: XLSX_TYPE, buffer });

  it("reads a large workbook, whose size once opened isn't the file's", () =>
    chrome.walked(DESK, async (page) => {
      const row = (first: string, rest: string): string[] => [
        first,
        ...Array.from({ length: 39 }, () => rest)
      ];
      const file = workbook({
        List: [
          [
            "Activity",
            ...Array.from({ length: 39 }, (_, i) => `Note ${String(i)}`)
          ],
          row("Chess", ""),
          ...Array.from({ length: 15_000 }, () => row("", "As last year"))
        ]
      });
      const opened = await bytesOf(new Blob([Uint8Array.from(file)]));
      assert.ok(opened.length > 20 * MB);
      await openImport(page, "activities");
      await giveFile(page, file);
      await saveButton(page).waitFor();
      assert.equal(await saveButton(page).innerText(), "Add 1 activity");
    }));

  it("gives up a file that would take for ever, the page working all along, and reads the next", () =>
    chrome.walked(DESK, async (page) => {
      const reader = "**/file-worker.js";
      await page.route(reader, (route) =>
        route.fulfill({
          contentType: "text/javascript",
          body: 'onmessage = () => { console.info("reading"); for (;;); }; postMessage({ ready: true });'
        })
      );
      await page.clock.install();
      await openImport(page, "activities");
      const reading = page.waitForEvent("console", {
        predicate: (said) => said.text() === "reading"
      });
      await giveFile(page, workbook({ List: [["Activity"], ["Chess"]] }));
      await reading;
      await page.clock.fastForward(29_000);
      // The menu answers while it is read.
      await page.locator('c-menu [data-screen="staff"]').hover();
      const said = page.locator('[data-id="error"]:visible').first();
      assert.equal(await said.count(), 0);
      await page.clock.fastForward(1000);
      await said.waitFor();
      assert.equal(await said.innerText(), TOO_MUCH);
      await picture(page, "refused-takes-too-long");
      await page.unroute(reader);
      await give(page, "xlsx", [["Activity"], ["Chess"]]);
      assert.deepEqual((await save(page)).split("\n"), ["Added 1 activity"]);
    }));

  it("refuses at once a link over a whole sheet, each cell of which would be made", () =>
    chrome.walked(DESK, async (page) => {
      const { said, took } = await refused(
        page,
        withSheet(
          '<worksheet><sheetData/><hyperlinks><hyperlink ref="A1:XFD1048576"/></hyperlinks></worksheet>'
        )
      );
      assert.equal(said, TOO_MUCH);
      assert.ok(took < 5000, `${String(took)} ms`);
    }));

  it("reads a list whose first heading is ID, a semicolon between columns, as Excel saves it in much of Europe", () =>
    chrome.walked(DESK, async (page) => {
      await openImport(page, "activities");
      await panel(page)
        .locator('[data-id="file"]')
        .setInputFiles({
          name: "list.csv",
          mimeType: "text/csv",
          buffer: Buffer.from("ID;Activity\r\n1;Chess\r\n2;Archery Tag\r\n")
        });
      await saveButton(page).waitFor();
      assert.deepEqual((await save(page)).split("\n"), ["Added 2 activities"]);
    }));

  it("says when the browser is too old to open one, and still reads a .csv", () =>
    chrome.walked(DESK, async (page) => {
      await page.route("**/file-worker.js", async (route) => {
        const came = await route.fetch();
        await route.fulfill({
          response: came,
          body: `delete self.DecompressionStream;${await came.text()}`
        });
      });
      const { said } = await refused(page, workbookWith([]));
      assert.equal(
        said,
        "This browser is too old to open Excel files. Nothing was imported. Update it, or save the file as .csv, and try again."
      );
      await picture(page, "refused-old-browser");
      await give(page, "csv", [["Activity"], ["Chess"]]);
      assert.deepEqual((await save(page)).split("\n"), ["Added 1 activity"]);
    }));

  it("refuses a sheet of over 20,000 rows, in today's words", () =>
    chrome.walked(DESK, async (page) => {
      const rows = Array.from({ length: 20_001 }, (_, i) => [
        `Activity ${String(i)}`
      ]);
      const { said } = await refused(page, workbook({ List: rows }));
      assert.equal(
        said,
        "A sheet in that file has too many rows (over 20,000) to import safely. Nothing was imported."
      );
      await picture(page, "refused-rows");
      assert.equal(await keptText(page), "");
    }));
});
