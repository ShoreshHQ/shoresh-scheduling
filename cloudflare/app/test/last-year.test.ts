/**
 * Last year's schedules imported in a real Chrome from an Excel workbook, as a person does it on Roots:
 * the review and its questions, what comes in, one left for later and answered then, the same camp's
 * files a second time, and Undo. The workbook is made up.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, useChrome, resize, type Size } from "./chrome.ts";
import { workbook, XLSX_TYPE, type Cells } from "./files.ts";
import { everythingOnDisk, keptIn } from "./kept-in-tab.ts";
import { weekOn } from "./week-screens.ts";
import { menuGo } from "./menu-go.ts";
import { Zoom400 } from "./zoom-400.ts";

const SAMPLE = path.resolve(
  import.meta.dirname,
  "../../../force-app/main/default/staticresources/SampleCamp/sample-camp.xlsx"
);
const DESK: Size = { width: 1440, height: 900 };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const TIMES = ["8:00-8:45", "9:00-9:45", "10:00-10:45", "11:00-11:45"];
const GROUPS = ["Acorns", "Badgers", "Marmots"];

/** A sheet for each day: a row for each time, a column for each group, `cell` saying what is in one. */
const week = (
  cell: (group: number, time: number, day: number) => string,
  {
    times = TIMES,
    groups = GROUPS,
    friday
  }: {
    readonly times?: readonly string[];
    readonly groups?: readonly string[];
    /** Friday's own times, when it has some. */
    readonly friday?: readonly string[];
  } = {}
): Buffer =>
  workbook(
    Object.fromEntries(
      DAYS.map((day, d): [string, Cells] => [
        day,
        [
          ["Time", ...groups],
          ...((day === "Friday" ? friday : null) ?? times).map((time, t) => [
            time,
            ...groups.map((_, g) => cell(g, t, d))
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
type Named = readonly { readonly name: string }[];
const names = (rows: Named): string[] => rows.map(({ name }) => name).sort();
interface KeptSetup {
  readonly season: { readonly name: string };
  readonly groups: Named;
  readonly activities: Named;
  readonly fixedActivities: Named;
  readonly electiveSets: Named;
}
/** Each season's setup kept in this tab. */
async function setupsKept(page: Page): Promise<KeptSetup[]> {
  const { camp } = await keptIn(page);
  return (camp?.seasons ?? []).map(
    (one) => (one as { setup: KeptSetup }).setup
  );
}
/** Each saved version's days. */
async function versionsKept(page: Page) {
  const { rows } = await keptIn(page);
  return rows.flatMap(({ kind, row }) =>
    kind === "schedules" && row !== null
      ? [
          (
            row as {
              days: Record<
                "blocks" | "groups",
                { id: string; name: string }[]
              >[];
            }
          ).days
        ]
      : []
  );
}
async function setupNow(page: Page) {
  const [setup] = await setupsKept(page);
  return {
    groups: names(setup?.groups ?? []),
    activities: names(setup?.activities ?? []),
    versions: (await versionsKept(page)).length
  };
}

/** The special days, the days they are on, and the linked choices kept in this tab. */
async function keptOf(page: Page) {
  const { camp, rows } = await keptIn(page);
  const seasons = (camp?.seasons ?? []) as {
    setup?: { specialDays: Named; specialDates: readonly { day: string }[] };
  }[];
  return {
    specialDays: seasons.flatMap(
      ({ setup }) => setup?.specialDays.map(({ name }) => name) ?? []
    ),
    dates: seasons.flatMap(
      ({ setup }) => setup?.specialDates.map(({ day }) => day) ?? []
    ),
    linked: rows
      .flatMap(({ kind, row }) =>
        kind === "linkedChoices" && row !== null
          ? [(row as { name: string }).name]
          : []
      )
      .sort()
  };
}

/** Each season kept in this tab, and what a sample camp should bring into one. */
const seasonsNow = async (page: Page) =>
  (await setupsKept(page)).map((setup) => ({
    name: setup.season.name,
    groups: setup.groups.length,
    activities: names(setup.activities),
    fixedActivities: names(setup.fixedActivities),
    electiveSets: names(setup.electiveSets)
  }));

describe("last year's schedules in Chrome", () => {
  const chrome = useChrome();

  it("come in with a question left for later, are answered, brought in again, and undone", () =>
    chrome.walked(DESK, async (page) => {
      await openLastYear(page);
      await give(page, week(cellAt));
      await picture(page, "last-year-1-review");
      await save(page, "Add, 1 Question for Later");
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
        .getByRole("button", { name: "Remove Gaga Ball", exact: true })
        .click();
      await picture(page, "last-year-7-second-review");
      await save(page, "Use This Setup, 1 Question for Later");
      await picture(page, "last-year-8-second-saved");
      assert.equal(await part(page, "added").count(), 0);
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

  // The double periods are linked whether or not another day has times of its own (INGEST-4.21).
  for (const { what, shot, friday, brings } of [
    {
      what: "a short Friday as a special day",
      shot: "short-friday",
      friday: ["8:00-8:30", "8:40-9:10", "9:20-9:50"],
      brings: {
        specialDays: ["Week 1 Friday"],
        dates: ["Friday"],
        linked: ["Fishing", "Hiking", "Kayaking"]
      }
    },
    {
      what: "double periods as linked choices",
      shot: "double-periods",
      friday: null,
      brings: {
        specialDays: [],
        dates: [],
        linked: ["Fishing", "Hiking", "Kayaking"]
      }
    }
  ]) {
    it(`bring in ${what}, and a trip to set up`, () =>
      chrome.walked(DESK, async (page) => {
        // One more period, five minutes before Period 1: the two are a double period.
        const times = ["7:10-7:55", ...TIMES];
        const cell = (g: number, t: number, d: number): string => {
          if (d === 1 && t < 2) {
            return "Hiking, Fishing, Kayaking";
          }
          return d === 2 && t === 4 ? "Zoo Trip" : cellAt(g, t, d);
        };
        const sheet = (day: string, d: number): Cells => [
          ["Time", "Acorns", "Badgers"],
          ...((day === "Friday" ? friday : null) ?? times).map((time, t) => [
            time,
            cell(0, t, d),
            cell(1, t, d)
          ])
        ];
        await openLastYear(page);
        await give(
          page,
          workbook(
            Object.fromEntries(DAYS.map((day, d) => [day, sheet(day, d)]))
          )
        );
        await picture(page, `${shot}-1-review`);
        if (friday !== null) {
          await screen(page)
            .getByRole("button", { name: /^Just this once/ })
            .click();
          await picture(page, `${shot}-2-answered`);
        }
        const nothing = { specialDays: [], dates: [], linked: [] };
        assert.deepEqual(await keptOf(page), nothing);
        await save(page, "Add");
        await picture(page, `${shot}-3-saved`);
        assert.deepEqual(await keptOf(page), brings);
        await part(page, "continue").click();
        const offered = page.locator("c-roots").getByText("Zoo Trip").first();
        await offered.waitFor();
        await picture(page, `${shot}-4-trip-on-roots`);
        await page.locator('c-roots [data-id="undo-import"]').click();
        await page
          .locator("c-ask")
          .getByRole("button", { name: /^Undo/ })
          .click();
        await page
          .getByText("Import undone. Removed what it added", { exact: false })
          .first()
          .waitFor();
        await offered.waitFor({ state: "detached" });
        await picture(page, `${shot}-5-undone`);
        assert.deepEqual(await keptOf(page), nothing);
      }));
  }

  for (const { twice, file, same, says, many, each, example, asKept } of [
    {
      twice: "time blocks",
      file: { times: ["8:00-8:20", "8:20-8:45", ...TIMES.slice(1)] },
      same: "Keep Period 1, 8:00–8:45",
      says: "Add, 1 Question for Later",
      many: "15",
      each: "3",
      example: "Acorns, Day 1, 8:20-8:45",
      asKept: "Swim,Archery,Pottery,Gaga Ball,Gaga Ball,Dance,Dance,Swim"
    },
    {
      twice: "bunks",
      file: {
        groups: ["Acorns", "Middle Camp - Badgers", "Upper Camp - Badgers"]
      },
      same: "Keep it in Lower Camp",
      says: "Add",
      many: "20",
      each: "4",
      example: "Badgers (Upper Camp)",
      asKept: "Swim,Archery,Archery,Pottery,Pottery,Gaga Ball,Gaga Ball,Dance"
    }
  ]) {
    it(`with two ${twice} the camp has as one, keep it once, and say what lost its place (INGEST-4.20)`, () =>
      chrome.walked(DESK, async (page) => {
        const shot = (name: string) =>
          picture(page, `joined-${twice.replace(" ", "-")}-${name}`);
        await openLastYear(page);
        await give(page, week(cellAt, file));
        for (const answer of await screen(page)
          .getByRole("button", { name: same })
          .all()) {
          await answer.click();
        }
        await shot("1-answered");
        await save(page, says);
        await shot("2-saved");
        // The first of the two has the cell; each activity of the second is listed.
        assert.equal(
          await part(page, "unplaced").locator("h3").innerText(),
          `${many} placements are not in last year's version`
        );
        const lost = await part(page, "unplaced")
          .locator("[data-unplaced]")
          .allInnerTexts();
        assert.deepEqual(
          lost.map((line) => line.split("\t").slice(0, 3)),
          [...CELLS]
            .sort()
            .map((name) => [
              name,
              each,
              "something else is already in that cell"
            ])
        );
        assert.ok(lost[0]?.includes(example), lost[0]);
        const [version = [], ...others] = await versionsKept(page);
        assert.equal(others.length, 0);
        assert.equal(version.length, DAYS.length);
        for (const { groups } of version) {
          assert.deepEqual(
            groups.map(({ id }) => id),
            ["g00", "g01"]
          );
        }
        for (const { blocks } of version) {
          assert.deepEqual(
            blocks.map(({ name }) => name),
            ["Period 1", "Period 2", "Period 3", "Period 4"]
          );
        }

        // Restored, it is what was kept, so there is nothing more to list.
        await part(page, "continue").click();
        await menuGo(page, "generatedSchedule");
        const built = page.locator('div[data-id="generated-schedule"]:visible');
        await built.locator('[data-id="versions-button"]').click();
        await shot("3-versions");
        await built.locator('.version [data-action="open"]').click();
        const cells = built.locator("c-schedule-grid [data-cell]");
        await cells.first().waitFor();
        const shown = async (): Promise<string[]> =>
          (await cells.allInnerTexts()).map(
            (text) => text.trim().split("\n").at(-1) ?? ""
          );
        assert.equal((await shown()).join(), asKept);
        await built
          .getByText("Restored Imported from last year.xlsx.", { exact: true })
          .first()
          .waitFor();
        await shot("4-restored");
      }));
  }

  it("are what the next build is held to, and it says it couldn't be (GEN-8.20)", () =>
    chrome.walked(DESK, async (page) => {
      await openLastYear(page);
      await give(page, week(cellAt, { groups: GROUPS.slice(0, 2) }));
      await save(page, "Add");
      await part(page, "continue").click();
      await menuGo(page, "generatedSchedule");
      await page.locator('[data-id="generate"]').click();
      const built = page.locator('div[data-id="generated-schedule"]:visible');
      await built.locator("c-schedule-grid [data-cell]").first().waitFor();
      await weekOn(page, "generated-schedule").choose(
        "build-menu",
        '[data-id="why"] >> [data-id="button"] >> nth=0'
      );
      const said = page.getByText(
        /^The imported Session \("Imported from last year\.xlsx"\) no longer matches this Session's days, time blocks or Bunks, so it wasn't compared\.$/
      );
      await said.first().waitFor();
      await said.first().scrollIntoViewIfNeeded();
      await picture(page, "imported-week-not-compared");
    }));

  it("ask with answers that fit in a window 320 pixels wide, none over another (WCAG 1.4.10)", () =>
    chrome.walked(Zoom400, async (page) => {
      await resize(page, DESK);
      await openLastYear(page);
      await give(
        page,
        week(
          // One long name misspelled once, on Wednesday: its answers need two lines.
          (g, t, d) =>
            cellAt(g, t, d).replace(
              "Gaga Ball",
              `Nature walk along the ${g === 1 && d === 2 ? "rivver" : "river"} to the old mill`
            ),
          { times: ["8:00-8:20", "8:20-8:45", "10:00-10:40", "11:00-11:45"] }
        )
      );
      await resize(page, Zoom400);
      await picture(page, "narrow-answers");
      const fileName = screen(page).locator('[data-id="file-name"]');
      assert.ok(
        await fileName.evaluate((one) => one.scrollWidth <= one.clientWidth),
        "the file's name is cut"
      );
      const answers = await screen(page)
        .locator(".options button.choice")
        .evaluateAll((all) =>
          all.map((one) => {
            const { height } = one.getBoundingClientRect();
            return {
              says: one.textContent.trim(),
              isWrapped: height > 30,
              isOver: one.scrollHeight > one.clientHeight
            };
          })
        );
      assert.ok(answers.some(({ isWrapped }) => isWrapped));
      assert.deepEqual(
        answers.filter(({ isOver }) => isOver),
        []
      );
      // Its menus too, "Choose a division" among them.
      const menus = await screen(page)
        .locator(".row:visible")
        .getByRole("combobox")
        .evaluateAll((all) =>
          all.map((one) => {
            const { left, right } = one.getBoundingClientRect();
            const row = one.closest(".row") ?? one.getRootNode();
            const within =
              row instanceof Element ? row.getBoundingClientRect().right : 320;
            return left >= 0 && right <= Math.min(within, 320);
          })
        );
      assert.ok(menus.length > 0);
      assert.ok(menus.every(Boolean), menus.join());
      // The app's menu is one closed row at this size: it opens, and the screen chosen shows first.
      const row = page.getByRole("button", { name: /^Menu/ });
      const entries = page.locator("c-app .menu-col");
      assert.equal(await entries.isVisible(), false);
      await row.click();
      await picture(page, "narrow-menu-open");
      await entries.locator('[data-screen="generatedSchedule"]').click();
      const chosen = page.locator('div[data-id="generated-schedule"]:visible');
      await chosen.waitFor();
      await picture(page, "narrow-menu-chosen");
      assert.equal(await entries.isVisible(), false);
      const box = await chosen.boundingBox();
      assert.ok(box !== null && box.y < Zoom400.height / 4, String(box?.y));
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
      await page.getByRole("button", { name: "Create Season" }).click();
      await menuGo(page, "roots");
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
      await menuGo(page, "roots");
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

  it("leave nothing behind when the camp's day is up: not the import, its versions, its special day, nor a copied season", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('[data-id="season-menu"]').click();
      await page.locator('[data-id="copy-season"]').click();
      const form = page.locator("c-copy-season");
      await form.locator("input").first().waitFor();
      await form.locator("input").first().fill("Next Summer");
      await form.locator('[data-id="start"] input').fill("2027-07-05");
      await form.locator('[data-id="new-weeks"]').waitFor();
      await form.locator('[data-id="copy"]').click();
      await form.waitFor({ state: "hidden" });
      await menuGo(page, "roots");
      await openLastYear(page);
      // Friday has times of its own, so it comes in as a special day.
      const friday = ["8:00-8:30", "8:40-9:10", "9:20-9:50"];
      await give(page, week(cellAt, { friday }));
      await screen(page)
        .getByRole("button", { name: /^Just this once/ })
        .click();
      await save(page, "Add, 1 Question for Later");
      assert.deepEqual(
        (await seasonsNow(page)).map(({ name }) => name),
        ["Medium Camp", "Next Summer"]
      );
      assert.deepEqual((await keptOf(page)).specialDays, ["Week 1 Friday"]);
      const { rows } = await keptIn(page);
      const kinds = new Set(rows.map(({ kind }) => kind));
      for (const kind of [
        "imports",
        "importFiles",
        "copiedFrom",
        "schedules"
      ]) {
        assert.ok(kinds.has(kind), `${kind} in ${[...kinds].join()}`);
      }
      // All of it is in the one store, by its size too: what is sealed is as long as what it says.
      const before = await everythingOnDisk(page);
      assert.ok(before.bytes > JSON.stringify(rows).length);
      assert.deepEqual(before.databases, ["app-kept"]);
      assert.deepEqual([before.camps, before.caches], [1, 0]);

      const aDayOn = (): void => {
        const now = Date.now.bind(Date);
        Date.now = () => now() + 24 * 3_600_000;
      };
      await page.addInitScript(aDayOn);
      await page.evaluate(aDayOn);
      await page.evaluate(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.waitForURL(/\/try\/$/);
      await page.locator("body[data-day-over]").waitFor({ state: "attached" });
      let left = await everythingOnDisk(page);
      for (let n = 0; left.camps > 0 && n < 50; n++) {
        await page.waitForTimeout(100);
        left = await everythingOnDisk(page);
      }
      assert.deepEqual(left, {
        databases: ["app-kept"],
        camps: 0,
        records: 0,
        bytes: 0,
        caches: 0,
        inTab: left.inTab.filter((one) => !one.startsWith("app-kept "))
      });
    }));
});
