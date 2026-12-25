/**
 * Last year's schedules imported in a real Chrome from an Excel workbook, as a person does it on Roots:
 * the review and its questions, what comes in, one left for later and answered then, the same camp's
 * files a second time, and Undo. The workbook is made up.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, startChrome, type Chrome } from "./chrome.ts";
import { workbook, XLSX_TYPE, type Cells } from "./files.ts";

const SAMPLE = path.resolve(
  import.meta.dirname,
  "../../../force-app/main/default/staticresources/SampleCamp/sample-camp.xlsx"
);
const DESK = { width: 1440, height: 900 };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const TIMES = ["8:00-8:45", "9:00-9:45", "10:00-10:45", "11:00-11:45"];
const GROUPS = ["Acorns", "Badgers", "Marmots"];

/** A sheet for each day: a row for each time, a column for each group, `cell` saying what is in one. */
const week = (
  cell: (group: number, time: number, day: number) => string
): Buffer =>
  workbook(
    Object.fromEntries(
      DAYS.map((day, d): [string, Cells] => [
        day,
        [
          ["Time", ...GROUPS],
          ...TIMES.map((time, t) => [
            time,
            ...GROUPS.map((_, g) => cell(g, t, d))
          ])
        ]
      ])
    )
  );
const CELLS = ["Swim", "Archery", "Pottery", "Gaga Ball", "Dance"];
const cellAt = (g: number, t: number, d: number): string =>
  CELLS[(g + t + d) % CELLS.length] ?? "";

/** The same week from a camp that dropped Gaga Ball. */
const withoutGagaBall = (g: number, t: number, d: number): string =>
  cellAt(g, t, d).replace("Gaga Ball", "Dance");

const screen = (page: Page) => page.locator("c-import-screen");
const part = (page: Page, id: string) =>
  screen(page).locator(`[data-id="${id}"]`);
async function openLastYear(page: Page): Promise<void> {
  await page.locator('c-roots [data-screen="import"]').click();
  await part(page, "drop").waitFor();
}
async function give(page: Page, buffer: Buffer): Promise<void> {
  await screen(page)
    .locator('input[type="file"]')
    .setInputFiles({ name: "last year.xlsx", mimeType: XLSX_TYPE, buffer });
  await part(page, "save").waitFor();
}
async function save(page: Page, says: string): Promise<void> {
  assert.equal(await part(page, "save").innerText(), says);
  await part(page, "save").click();
  await part(page, "continue").waitFor();
}
const setupNow = (page: Page) =>
  page.evaluate(() => {
    const { camp, rows } = JSON.parse(
      sessionStorage.getItem("app-kept ../camps/medium.json") ?? "{}"
    ) as {
      camp: {
        seasons: {
          setup: Record<"groups" | "activities", { name: string }[]>;
        }[];
      };
      rows: { kind: string; row: object | null }[];
    };
    const names = (kind: "groups" | "activities"): string[] =>
      camp.seasons[0]?.setup[kind].map(({ name }) => name) ?? [];
    return {
      groups: names("groups"),
      activities: names("activities"),
      versions: rows.filter(
        ({ kind, row }) => kind === "schedules" && row !== null
      ).length
    };
  });

/** The special days, the days they are on, and the linked choices kept in this tab. */
const keptOf = (page: Page) =>
  page.evaluate(() => {
    const { camp, rows } = JSON.parse(
      sessionStorage.getItem("app-kept ../camps/medium.json") ?? "{}"
    ) as {
      camp?: {
        seasons: {
          setup: {
            specialDays: { name: string }[];
            specialDates: { day: string }[];
          };
        }[];
      };
      rows?: { kind: string; row: { name: string } | null }[];
    };
    const setup = camp?.seasons[0]?.setup;
    return {
      specialDays: setup?.specialDays.map(({ name }) => name) ?? [],
      dates: setup?.specialDates.map(({ day }) => day) ?? [],
      linked: (rows ?? [])
        .flatMap(({ kind, row }) =>
          kind === "linkedChoices" && row !== null ? [row.name] : []
        )
        .sort()
    };
  });

/** Each season kept in this tab, and what a sample camp should bring into one. */
const seasonsNow = (page: Page) =>
  page.evaluate(() => {
    const { camp } = JSON.parse(
      sessionStorage.getItem("app-kept ../camps/medium.json") ?? "{}"
    ) as {
      camp: {
        seasons: {
          setup: { season: { name: string } } & Record<
            "groups" | "activities" | "fixedActivities" | "electiveSets",
            { name: string }[]
          >;
        }[];
      };
    };
    const names = (rows: { name: string }[]): string[] =>
      rows.map(({ name }) => name).sort();
    return camp.seasons.map(({ setup }) => ({
      name: setup.season.name,
      groups: setup.groups.length,
      activities: names(setup.activities),
      fixedActivities: names(setup.fixedActivities),
      electiveSets: names(setup.electiveSets)
    }));
  });

describe("last year's schedules in Chrome", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  it("come in with a question left for later, are answered, brought in again, and undone", () =>
    chrome.walked(DESK, async (page) => {
      await openLastYear(page);
      await give(page, week(cellAt));
      await picture(page, "last-year-1-review");
      await save(page, "Add, 1 question for later");
      await picture(page, "last-year-2-saved");
      const first = await setupNow(page);
      assert.ok(!first.groups.includes("Marmots"));
      assert.ok(first.activities.includes("Pottery"));
      assert.equal(first.versions, 1);

      await part(page, "continue").click();
      await page.reload();
      const left = page.getByText("1 import question left").first();
      await left.waitFor();
      await picture(page, "last-year-3-question-on-roots");
      await left.click();
      await part(page, "save").waitFor();
      await picture(page, "last-year-4-asked-again");
      const card = screen(page).locator('[data-card="division|Marmots"]');
      await card.getByRole("combobox").click();
      await card
        .getByRole("option", { name: "Lower Camp", exact: true })
        .click();
      await picture(page, "last-year-5-answered");
      await save(page, "Add");
      await picture(page, "last-year-6-saved");
      const answered = await setupNow(page);
      assert.ok(answered.groups.includes("Marmots"));
      // The same week with Marmots in it is another version, beside the first.
      assert.equal(answered.versions, 2);
      assert.equal(await part(page, "questions").count(), 0);
      await part(page, "continue").click();

      await openLastYear(page);
      await give(page, week(withoutGagaBall));
      const missing = part(page, "missing");
      assert.match(await missing.innerText(), /Gaga Ball/);
      await missing
        .getByRole("button", { name: "Remove", exact: true })
        .click();
      await picture(page, "last-year-7-second-review");
      await save(page, "Use this setup, 1 question for later");
      await picture(page, "last-year-8-second-saved");
      const second = await setupNow(page);
      assert.ok(!second.activities.includes("Gaga Ball"));
      assert.equal(second.versions, 3);

      await part(page, "undo").click();
      await page
        .locator("c-ask")
        .getByRole("button", { name: /^Undo/ })
        .click();
      await screen(page)
        .getByText("Import undone. Removed what it added", { exact: false })
        .first()
        .waitFor();
      await picture(page, "last-year-9-undone");
      const sorted = (names: readonly string[]): string[] => [...names].sort();
      const undone = await setupNow(page);
      assert.deepEqual(sorted(undone.activities), sorted(answered.activities));
      assert.deepEqual(sorted(undone.groups), sorted(answered.groups));
      assert.equal(undone.versions, 2);
    }));

  it("bring in a short Friday as a special day, double periods as linked choices, and a trip to set up", () =>
    chrome.walked(DESK, async (page) => {
      // One more period, five minutes before Period 1: the two are a double period.
      const times = ["7:10-7:55", ...TIMES];
      const short = ["8:00-8:30", "8:40-9:10", "9:20-9:50"];
      const cell = (g: number, t: number, d: number): string => {
        if (d === 1 && t < 2) {
          return "Hiking, Fishing, Kayaking";
        }
        return d === 2 && t === 4 ? "Zoo Trip" : cellAt(g, t, d);
      };
      const sheet = (day: string, d: number): Cells => [
        ["Time", "Acorns", "Badgers"],
        ...(day === "Friday" ? short : times).map((time, t) => [
          time,
          cell(0, t, d),
          cell(1, t, d)
        ])
      ];
      await openLastYear(page);
      await give(
        page,
        workbook(Object.fromEntries(DAYS.map((day, d) => [day, sheet(day, d)])))
      );
      await picture(page, "special-1-review");
      await screen(page).getByText("Just this once", { exact: true }).click();
      await picture(page, "special-2-answered");
      const nothing = { specialDays: [], dates: [], linked: [] };
      assert.deepEqual(await keptOf(page), nothing);
      await save(page, "Add");
      await picture(page, "special-3-saved");
      assert.deepEqual(await keptOf(page), {
        specialDays: ["Week 1 Friday"],
        dates: ["Friday"],
        linked: ["Fishing", "Hiking", "Kayaking"]
      });
      await part(page, "continue").click();
      const offered = page.locator("c-roots").getByText("Zoo Trip").first();
      await offered.waitFor();
      await picture(page, "special-4-trip-on-roots");
      await page.locator('c-roots [data-id="undo-import"]').click();
      await page
        .locator("c-ask")
        .getByRole("button", { name: /^Undo/ })
        .click();
      await offered.waitFor({ state: "detached" });
      await picture(page, "special-5-undone");
      assert.deepEqual(await keptOf(page), nothing);
    }));

  it("bring in Getting started's own sample camp, into a season made for it", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('[data-id="season-menu"]').click();
      await page.locator('[data-id="new-season"]').click();
      const field = (name: string) =>
        page.locator(`[data-field="${name}"] input`);
      await field("name").fill("Sample summer");
      await field("start").fill("2031-06-23");
      await field("end").fill("2031-08-15");
      await picture(page, "sample-1-season");
      await page.getByRole("button", { name: "Create season" }).click();
      await page.locator('c-menu [data-screen="roots"]').click();
      await openLastYear(page);
      await give(page, readFileSync(SAMPLE));
      await picture(page, "sample-2-review");
      const review = screen(page);
      await review.getByText("Same: call it “Music”").click();
      await review.getByText("Session 1 (starts Jun 23)").first().click();
      await picture(page, "sample-3-answered");
      await save(page, "Add");
      await picture(page, "sample-4-saved");
      assert.match(
        await review.innerText(),
        /Imported from last year\.xlsx\.\s+Added\s+6 Bunks/
      );
      const [, sample] = await seasonsNow(page);
      assert.deepEqual(sample, {
        name: "Sample summer",
        groups: 6,
        activities: [
          "Archery",
          "Art",
          "Boating",
          "Gym games",
          "Music",
          "Soccer",
          "Swim"
        ],
        fixedActivities: ["Lunch"],
        electiveSets: ["Chugim"]
      });
    }));

  it("have a season's copy undone on Roots, and the copy is gone", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('[data-id="season-menu"]').click();
      await page.locator('[data-id="copy-season"]').click();
      const form = page.locator("c-copy-season");
      await form.locator("input").first().waitFor();
      await form.locator("input").first().fill("Next Summer");
      await form.locator('[data-id="start"] input').fill("2027-07-05");
      await form.locator('[data-id="new-weeks"]').waitFor();
      await picture(page, "copy-1-form");
      await form.locator('[data-id="copy"]').click();
      await form.waitFor({ state: "hidden" });
      await page.locator('c-menu [data-screen="roots"]').click();
      const roots = page.locator("c-roots");
      await roots.getByText('Last import: the copy of "Medium Camp"').waitFor();
      await picture(page, "copy-2-roots");
      await roots.getByRole("button", { name: "Undo last import" }).click();
      await page
        .locator("c-ask")
        .getByRole("button", { name: /^Undo/ })
        .click();
      await page.getByText("Import undone", { exact: false }).first().waitFor();
      await picture(page, "copy-3-undone");
      assert.deepEqual(
        (await seasonsNow(page)).map(({ name }) => name),
        ["Medium Camp"]
      );
    }));
});
