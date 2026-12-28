/**
 * Electives in a real Chrome, in the medium made-up camp: a linked choice made, changed and deleted, and
 * the seats screen with the campers who chose: seated, locked, moved, undone, finalized, downloaded, changed
 * again, cleared, and when the core never answers.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { Locator, Page, Route } from "playwright-core";
import { focused, picture, useChrome } from "./chrome.ts";
import { changeKept, EMPTY_PAGE, keepFirst, keptIn } from "./kept-in-tab.ts";
import { measures } from "./measures.ts";
import { weekOn } from "./week-screens.ts";
import { downloaded } from "./workbook.ts";

const PICTURE_FOLDER = process.env["PICTURES"];
const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, touch: true };

/** A name with room for two lines or more, in the place of the camp's Nature Walk. */
const LONG_NAME =
  "Nature Walk Along the Creek and Back Through the Old Orchard";
const renameNature = async (route: Route): Promise<void> => {
  const response = await route.fetch();
  await route.fulfill({
    response,
    body: (await response.text()).replaceAll("Nature Walk", LONG_NAME)
  });
};

const go = (page: Page, screen: string): Promise<void> =>
  page.locator(`c-menu [data-screen="${screen}"]`).click();
/** The same on a phone, whose menu is one row until it is opened. */
async function goAnywhere(page: Page, screen: string): Promise<void> {
  await page.locator("c-roots").waitFor({ state: "attached" });
  await page.waitForTimeout(900);
  const row = page.getByRole("button", { name: /^Menu/ });
  if (await row.isVisible()) {
    await row.tap();
  }
  await go(page, screen);
}
const id = (name: string): string => `[data-id="${name}"]:visible`;

/** A menu on the bar opened, then the row at the end of `rows`, through the one it is under. */
async function choose(
  page: Page,
  menu: string,
  ...rows: string[]
): Promise<void> {
  const row = rows.pop() ?? "";
  for (const over of [menu, ...rows]) {
    await page
      .locator(`${id(over)} button`)
      .first()
      .click();
  }
  await page.locator(id(row)).click();
}

/** The campers placed in the elective that is open, by their names, and its padlocks. */
const placed = (page: Page, what: "name" | "lock"): Locator =>
  page.locator(`[data-group="here"] [data-id="${what}"]:visible`);

async function buildTheWeek(page: Page): Promise<void> {
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  await page.locator('[data-id="publish-menu"]:visible').waitFor();
  await page.waitForTimeout(900);
}

/** How many linked choices the tab keeps. */
const kept = async (page: Page): Promise<object[]> =>
  (await keptIn(page)).rows.flatMap(({ kind, row }) =>
    kind === "linkedChoices" && row !== null ? [row] : []
  );
async function keeps(page: Page, wanted: object[]): Promise<void> {
  const now = async (): Promise<object[]> =>
    (await kept(page)).map((row) => {
      const said = row as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(wanted[0] ?? {}).map((field) => [field, said[field]])
      );
    });
  for (
    let n = 0;
    JSON.stringify(await now()) !== JSON.stringify(wanted) && n < 60;
    n++
  ) {
    await page.waitForTimeout(100);
  }
  assert.deepEqual(await now(), wanted);
}

/** The seats screen, assigned, with an elective open and the others along the bottom. */
async function openedWithTiles(page: Page): Promise<void> {
  await page.locator('c-roots [data-card="weeks"]').waitFor();
  await goAnywhere(page, "generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  await page.locator('[data-id="publish-menu"]:visible').waitFor();
  await page.waitForTimeout(900);
  await goAnywhere(page, "electiveSeats");
  await page.locator(id("primary")).click();
  await page
    .locator(id("status"))
    .getByText(/^\d+ of 37 placed\.$/)
    .waitFor();
  await page
    .locator('tr[data-offering="of1"] button[data-cell]')
    .last()
    .click();
  await page.locator(id("tile")).first().waitFor();
}

describe("electives, walked", () => {
  const chrome = useChrome();

  it("shows the campers and what they chose, once the week is built", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await go(page, "electiveSeats");
      await page.locator(id("no-run")).waitFor();
      await picture(page, "1-no-seats-yet");
      await buildTheWeek(page);
      await go(page, "electiveSeats");
      const offered = page.locator(id("by-offering"));
      await offered.waitFor();
      // Drama isn't confirmed, so nobody can sit there.
      assert.deepEqual(await offered.locator(".offer-name").allInnerTexts(), [
        "Archery",
        "Nature Walk",
        "Ropes Course"
      ]);
      await picture(page, "2-by-offering");
      await page.locator('[data-view="camper"]').click();
      const campers = page.locator(id("by-camper"));
      await campers.waitFor();
      assert.equal(await campers.locator(".camper-name").count(), 37);
      const words = await campers.innerText();
      for (const said of ["Acorns", "Pickle Moonbeam", "Kestrels"]) {
        assert.ok(words.includes(said), said);
      }
      await picture(page, "3-by-camper");
      await page.reload();
      await page.locator(id("by-offering")).waitFor();
    }));

  it("makes, changes and deletes a linked choice, and has it after a reload", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      await go(page, "electives");
      const list = page.locator('[data-screen="electives"]:visible');
      const details = page.locator(`c-elective-details ${id("details")}`);
      const open = async (): Promise<void> => {
        await list
          .locator('[data-row-key="row-of1"][data-id="details"]')
          .click();
        await details.waitFor();
      };
      await open();
      await details.locator(id("add-linked-choice")).click();
      const period = details.locator(id("period"));
      await period.first().waitFor();
      await picture(page, "4-new-linked-choice");
      // The one time the set sits.
      assert.equal(await period.count(), 1);
      await period.click();
      await keeps(page, [
        {
          name: "Archery",
          appliesTo: "All",
          periods: [{ weekday: "Wednesday", timeBlock: "b2" }]
        }
      ]);
      await details
        .getByRole("radio", { name: "Only these" })
        .check({ force: true });
      await details
        .getByRole("checkbox", { name: "Middle Camp" })
        .check({ force: true });
      await keeps(page, [{ appliesTo: "OnlyThese", divisions: ["div2"] }]);
      const name = details.locator(id("choice-name")).locator("input");
      await name.fill("All Bows");
      await name.press("Enter");
      await keeps(page, [{ name: "All Bows" }]);
      await picture(page, "5-linked-choice");

      await page.reload();
      await open();
      assert.equal(await name.inputValue(), "All Bows");
      await details.locator(id("delete-linked-choice")).click();
      const sure = page.getByRole("button", { name: "Delete All Bows" }).last();
      await sure.waitFor();
      await page
        .getByText("A sheet that names it then counts as Archery.")
        .first()
        .waitFor();
      await picture(page, "6-delete");
      await sure.click();
      await keeps(page, []);
    }));

  it("assigns the seats, locks and moves a camper, and has them after a reload", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      await go(page, "electiveSeats");
      const says = page.locator(id("status"));
      await page.locator(id("primary")).click();
      await says.getByText(/^\d+ of 37 placed\.$/).waitFor();
      await picture(page, "7-assigned");
      const cell = (offering: string): Locator =>
        page.locator(`tr[data-offering="${offering}"] button[data-cell]`);
      // Nature Walk's ten seats are all taken in Lower Camp, and two campers are left without.
      await cell("of3").first().click();
      await placed(page, "name").first().waitFor();
      assert.equal(await placed(page, "name").count(), 10);
      await page.locator(id("close")).click();
      const buttonOf = (name: string): Locator =>
        page.locator(`${id(name)} button`).first();
      await buttonOf("build-menu").click();
      await buttonOf("placed").click();
      const left = page.locator('[data-list="not-placed"] button:visible');
      await left.first().waitFor();
      assert.equal(await left.count(), 2);
      await picture(page, "8-who-is-left");
      // One of them opens on that camper, in the first list.
      const who = (await left.first().innerText()).trim();
      await left.first().click();
      const none = page.locator('[data-group="none"] [data-id="name"]:visible');
      await none.getByText(who).waitFor();
      await page.locator(id("close")).click();

      // The last division's Archery: one locked where they are, another moved to Nature Walk.
      await cell("of1").last().click();
      const lock = placed(page, "lock").first();
      await lock.click();
      await page
        .locator('[data-group="here"] [data-id="lock"][aria-pressed="true"]')
        .waitFor();
      const before = await placed(page, "name").count();
      const mover = placed(page, "name").nth(before - 1);
      const name = (await mover.innerText()).trim();
      const camper = await mover.getAttribute("data-camper");
      const said = `Moved ${name} to Nature Walk`;
      await mover.click();
      await page.locator(id("move")).click();
      await page.locator(id("tile")).filter({ hasText: "Nature Walk" }).click();
      await says.getByText(`${said}, locked.`).waitFor();
      assert.equal(await placed(page, "name").count(), before - 1);

      // Undo from the menu, Redo and Undo by key with nothing focused, and Redo.
      await page.locator(id("close")).click();
      const were = await cell("of3").last().innerText();
      await choose(page, "edit-menu", "undo");
      await says.getByText(`Undone: ${said}`).waitFor();
      assert.notEqual(await cell("of3").last().innerText(), were);
      await page.mouse.click(2, 2);
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await says.getByText(`Redone: ${said}`).waitFor();
      assert.equal(await cell("of3").last().innerText(), were);
      await page.keyboard.press("ControlOrMeta+z");
      await says.getByText(`Undone: ${said}`).waitFor();
      await choose(page, "edit-menu", "redo");
      await says.getByText(`Redone: ${said}`).waitFor();

      await cell("of3").last().click();
      // Two campers have that name: it is this one.
      const moved = page.locator(
        `[data-group="here"] [data-id="lock"][data-camper="${String(camper)}"]`
      );
      await moved.waitFor();
      assert.equal(await moved.getAttribute("aria-pressed"), "true");
      await picture(page, "9-moved-and-locked");

      await page.reload();
      await cell("of3").last().click();
      await moved.waitFor();
      await page.locator(id("close")).click();
      await go(page, "roots");
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await page.waitForTimeout(900);
      await picture(page, "10-roots-seats");
    }));

  // Lower Camp has only Nature Walk then, and two campers without a seat.
  for (const [how, size] of [
    ["by key", DESK],
    ["by tap, on a phone", PHONE]
  ] as const) {
    it(`places a camper in the only elective there is, ${how}`, () =>
      chrome.walked(size, async (page) => {
        const press = (at: Locator): Promise<void> =>
          size === DESK ? at.press("Enter") : at.tap();
        await goAnywhere(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        await page.locator('[data-id="publish-menu"]:visible').waitFor();
        await page.waitForTimeout(900);
        await goAnywhere(page, "electiveSeats");
        await page.locator(id("primary")).click();
        const says = page.locator(id("status"));
        await says.getByText(/^\d+ of 37 placed\.$/).waitFor();
        await press(
          page.locator('tr[data-offering="of3"] button[data-cell]').first()
        );
        const left = page
          .locator('[data-group="none"] [data-id="name"]:visible')
          .first();
        await left.waitFor();
        assert.equal(await page.locator(id("tiles")).count(), 0);
        const camper = String(await left.getAttribute("data-camper"));
        await press(left);
        await press(page.locator(id("move")));
        const only = page.locator(id("tile"));
        await only.waitFor();
        assert.equal(await only.count(), 1);
        await picture(page, `9-only-one-${size === DESK ? "desk" : "phone"}`);
        if (size === DESK) {
          assert.match(
            await focused(page),
            /^BUTTON Nature Walk [^,]*, move .* to it /
          );
          await page.keyboard.press("Enter");
        } else {
          await only.tap();
        }
        await says.getByText(/^Moved .* to Nature Walk, locked\.$/).waitFor();
        await page
          .locator(
            `[data-group="here"] [data-id="lock"][data-camper="${camper}"][aria-pressed="true"]`
          )
          .waitFor();
        assert.equal(await page.locator(id("tiles")).count(), 0);
        if (size === PHONE) {
          // Along the bottom, a name that has room is on one line.
          await page.locator(id("close")).tap();
          await page
            .locator('tr[data-offering="of1"] button[data-cell]')
            .last()
            .tap();
          const names = page.locator(`${id("tile")} .tile-name`);
          await names.first().waitFor();
          await picture(page, "9-tiles-phone");
          const heights = await names.evaluateAll((all) =>
            all.map((one) => one.getBoundingClientRect().height)
          );
          assert.ok(
            heights.every((height) => height < 30),
            String(heights)
          );
          const widths = await page
            .locator(id("tile"))
            .evaluateAll((all) =>
              all.map((one) => Math.round(one.getBoundingClientRect().width))
            );
          assert.equal(new Set(widths).size, 1, String(widths));
          assert.ok((widths[0] ?? 0) > PHONE.width / 2 - 20, String(widths));
          return;
        }
        // High contrast, which draws no fill: what is typed in and pressed has an edge.
        await page.locator(id("close")).click();
        await page.emulateMedia({ forcedColors: "active" });
        await page
          .locator('tr[data-offering="of1"] button[data-cell]')
          .last()
          .click();
        for (const part of ["search", "tile"]) {
          const at = page.locator(id(part)).first();
          await at.waitFor();
          const edge = await at.evaluate(
            (one) => getComputedStyle(one).borderTopWidth
          );
          assert.equal(edge, "1px", part);
        }
        await picture(page, "9-high-contrast");
      }));
  }

  it("keeps the seats' bar on one line at every width, with two elective sets", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      await go(page, "electives");
      const name = page
        .locator(
          '[data-id="elective-sets"] lightning-input[data-field="Name"] input'
        )
        .last();
      await name.fill("Afternoon Clubs");
      await name.press("Enter");
      await go(page, "electiveSeats");
      const bar = page.locator(id("rail"));
      await page.locator(id("set")).waitFor();
      // The name and pickers this page draws are in the bar's own styles, each part with its line.
      assert.deepEqual(
        await page.locator(id("where")).evaluate((where) =>
          [...where.children].map((part) => {
            const { display, justifyContent } = getComputedStyle(part);
            return [
              display,
              // Chrome 159 says flow-start of a plain flex-start.
              justifyContent.replace("flow-", "flex-"),
              part.querySelectorAll(".scheduler-rail-line").length
            ];
          })
        ),
        [
          ["flex", "flex-start", 0],
          ["flex", "center", 1],
          ["none", "normal", 0]
        ]
      );
      const heading = page.locator("c-elective-seats [data-heading]");
      assert.equal(await heading.innerText(), "Elective Seats");
      assert.ok(((await heading.boundingBox())?.width ?? 9) <= 1);
      /** How far the bar's last part goes past its margin, and how many lines it is on. */
      const measured = async (what: string): Promise<void> => {
        for (const width of [1920, 1440, 1100, 900, 390, 375, 360, 320]) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(500);
          await picture(page, `bar-${what}-${String(width)}`);
          const { past, lines } = await bar.evaluate((rail) => {
            const { right } = rail.getBoundingClientRect();
            const margin = parseFloat(getComputedStyle(rail).paddingRight);
            // The pickers' own place has no box: its parts are the bar's.
            const parts = [...rail.children]
              .flatMap((part) =>
                getComputedStyle(part).display === "contents"
                  ? [...part.children]
                  : [part]
              )
              .filter((part) => getComputedStyle(part).position !== "fixed")
              .map((part) => part.getBoundingClientRect())
              .filter((box) => box.width > 0);
            return {
              past: (parts.at(-1)?.right ?? right) - (right - margin),
              lines: new Set(
                parts.map(({ top, height }) =>
                  Math.round((top + height / 2) / 10)
                )
              ).size
            };
          });
          const said = `${what}, ${String(width)}: ${String(past)} past, ${String(lines)} lines`;
          assert.ok(past <= 0.5 && lines === 1, said);
          // The schedule's name gives way only once the bar has begun to fold.
          const schedule = page.locator(`${id("schedule")} c-rail-pop .label`);
          if (
            (what === "two-schedules" || what === "longest") &&
            (await bar.getAttribute("data-fold")) === "0"
          ) {
            const isWhole = await schedule.evaluate(
              (word) => word.scrollWidth <= word.clientWidth
            );
            assert.ok(isWhole, `${said}, the schedule is cut`);
          }
          // A phone's gives way only as far as it must.
          if (what === "two-schedules" && width === 390) {
            const box = await schedule.boundingBox();
            assert.ok((box?.width ?? 0) > 60, `${said}, the schedule`);
          }
          // Which week it is, and which view, are never cut to "Wee…"; a long set's name may be.
          for (const picker of ["week", "view-picker"]) {
            const cut = await page
              .locator(`${id(picker)} c-rail-pop .label`)
              .evaluateAll((words) =>
                (words as HTMLElement[])
                  .filter((word) => {
                    // A part of a pixel too little is enough for "Wee…", and scrollWidth is whole ones.
                    const has = word.getBoundingClientRect().width;
                    word.style.maxWidth = "none";
                    const needs = word.getBoundingClientRect().width;
                    word.style.maxWidth = "";
                    return needs - has > 0.05;
                  })
                  .map((word) => word.textContent)
              );
            assert.deepEqual(cut, [], `${said}, ${picker}`);
          }
        }
        await page.setViewportSize(DESK);
      };
      await measured("before");
      await page.locator(id("primary")).click();
      await page
        .locator(id("status"))
        .getByText(/^\d+ of 37 placed\.$/)
        .waitFor();
      await measured("assigned");

      // A schedule by hand as well, so the week has two and the bar asks which.
      await go(page, "manualBuild");
      await page.locator('[data-id="start-week"]:visible button').click();
      await page.locator('[data-id="start-week"]:visible').waitFor({
        state: "detached"
      });
      await page.waitForTimeout(1200);
      await go(page, "electiveSeats");
      await page.locator(id("schedule")).waitFor();
      await measured("two-schedules");

      // The longest a schedule's name gets: with its program, and published.
      await go(page, "generatedSchedule");
      const { out } = weekOn(page, "generated-schedule");
      const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
      await out.publish();
      await ask.or(out.published).first().waitFor();
      if (await ask.isVisible()) {
        await ask.locator('[data-id="yes"]').click();
      }
      await out.published.waitFor();
      await go(page, "programs");
      const program = page
        .locator(
          '[data-id="programs"] lightning-input[data-field="Name"] input'
        )
        .last();
      await program.fill("Afternoon Enrichment");
      await program.press("Enter");
      await page.waitForTimeout(1200);
      await go(page, "electiveSeats");
      // The seats stay with the draft (ELECT-2.12): here they were worked on the published one.
      await changeKept(page, ({ camp, rows }) => {
        const published = rows.find(
          ({ kind, row }) =>
            kind === "schedules" &&
            (row as { status: string }).status === "Published"
        );
        return {
          camp,
          rows: rows.map((one) =>
            one.kind === "electiveRuns"
              ? { ...one, row: { ...one.row, schedule: published?.id } }
              : one
          )
        };
      });
      await page
        .locator(`${id("schedule")} .label`)
        .getByText(/^.+ · Generated Schedule · Published$/)
        .waitFor();
      await page.locator(id("primary")).waitFor();
      await measured("longest");
    }));

  it("ELECT-5.12: goes from week to week and schedule to schedule by key, each with only its own seats", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      // A second week, after the one the camp has.
      await go(page, "weeks");
      const weeks = page.locator('[data-screen="weeks"]');
      const field = (name: string): Locator =>
        weeks.locator(`[data-field^="${name}"] input`);
      await field("Name").first().waitFor();
      for (const name of ["StartDate", "EndDate"]) {
        const next = new Date(await field(name).first().inputValue());
        next.setUTCDate(next.getUTCDate() + 7);
        await field(name).last().fill(next.toISOString().slice(0, 10));
      }
      await field("Name").last().fill("Week 2");
      await field("Name").last().press("Enter");
      await page
        .getByRole("button", { name: "Delete Week 2" })
        .waitFor({ state: "attached" });
      await buildTheWeek(page);
      await go(page, "manualBuild");
      await page.locator('[data-id="start-week"]:visible button').click();
      await page.locator('[data-id="start-week"]:visible').waitFor({
        state: "detached"
      });
      await page.waitForTimeout(1200);
      await go(page, "electiveSeats");
      await page.locator(id("schedule")).waitFor();
      await page.locator(id("primary")).click();
      const placedAll = page
        .locator(id("status"))
        .getByText(/^\d+ of 37 placed\.$/);
      await placedAll.waitFor();
      const board = page.locator(id("by-offering"));
      const seated = await board.innerText();
      /** Picked with the keyboard, which stays on the picker, now saying what was picked. */
      const pick = async (picker: string, down: number): Promise<string> => {
        const button = page.locator(`${id(picker)} [data-id="button"]`);
        await button.focus();
        await page.keyboard.press("Enter");
        const rows = page.locator(`${id(picker)} [role="menuitemradio"]`);
        await rows.nth(down).waitFor();
        const row = (await rows.nth(down).innerText()).trim();
        await rows.nth(down).press("Enter");
        await button.getByText(row).waitFor();
        await page.waitForTimeout(400);
        assert.ok((await focused(page)).includes(row), await focused(page));
        return row;
      };
      const none = page.locator(id("no-run"));

      const manual = await pick("schedule", 1);
      await none.waitFor();
      assert.ok((await none.innerText()).includes(manual));
      assert.equal(await board.count(), 0);
      await picture(page, "picked-1-no-choices-by-hand");
      await pick("schedule", 0);
      await board.waitFor();
      assert.equal(await board.innerText(), seated);

      const second = await pick("week", 1);
      await none.waitFor();
      assert.ok((await none.innerText()).includes(second));
      // Nothing left there acts on the first week's seats.
      assert.equal(await board.count(), 0);
      assert.equal(await page.locator(id("edit-menu")).count(), 0);
      await picture(page, "picked-2-second-week");
      await pick("week", 0);
      await board.waitFor();
      assert.equal(await board.innerText(), seated);
      await picture(page, "picked-3-back");
    }));

  it("finalizes, downloads every list, starts a new version, and clears the season", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await buildTheWeek(page);
        // Generated Schedule, to lay Clear beside.
        const beside: Record<number, Record<string, string>> = {};
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 844 });
          await page.waitForTimeout(500);
          beside[width] = await measures(page, ".bar", {
            week: ".grid_header .head:not(.corner)",
            label: ".row-head",
            cell: ".cell_activity .cell-inner",
            name: ".cell_activity .cell-name"
          });
          await picture(page, `14-beside-${String(width)}`);
        }
        await page.setViewportSize(DESK);
        await go(page, "electiveSeats");
        const says = page.locator(id("status"));
        const primary = page.locator(id("primary"));
        await primary.click();
        await says.getByText(/^\d+ of 37 placed\.$/).waitFor();
        // Every cell of both views is Generated Schedule's: its corners, its surface, its lift.
        const cellThere = (beside[1440]?.["cell"] ?? "")
          .split(" | ")
          .slice(0, 3);
        for (const [view, cells] of [
          ["offering", ["button.seat-cell:not(.seat-cell_off)"]],
          ["camper", [".camper-row th", ".camper-row td"]]
        ] as const) {
          await page.locator(`[data-view="${view}"]:visible`).click();
          for (const cell of cells) {
            const drawnAs = await page
              .locator(`${cell}:visible`)
              .first()
              .evaluate((one) => {
                const look = getComputedStyle(one);
                return [
                  look.borderRadius,
                  look.backgroundColor,
                  look.boxShadow
                ];
              });
            assert.deepEqual(drawnAs, cellThere, cell);
          }
          await page.mouse.move(0, 0);
          await picture(page, `12-by-${view}`);
        }
        await page.locator('[data-view="offering"]:visible').click();
        await choose(page, "primary", "finalize");
        await says.getByText(/^Finalized: Final/).waitFor();
        await picture(page, "12-final");

        const book = async (which: string) => {
          const file = await downloaded(page, () =>
            choose(page, "primary", "download", `download-${which}`)
          );
          assert.match(file.name, /^Chugim.*\.xlsx$/);
          return file;
        };
        const rosters = await book("rosters");
        assert.ok(rosters.sheets.length >= 3);
        for (const one of ["Archery", "Nature Walk", "Ropes Course"]) {
          assert.ok(rosters.words.includes(one), one);
        }
        const { words: schedules } = await book("schedules");
        // Their group's whole week, with their elective in its place.
        for (const one of ["Pickle Moonbeam", "Lunch", "Archery"]) {
          assert.ok(schedules.includes(one), one);
        }
        for (const list of ["report", "campers"]) {
          assert.ok((await book(list)).words.includes("Pickle Moonbeam"), list);
        }

        // Print Rosters: the paper waits until it is drawn, is the only thing on it, and goes after.
        const prints = (): Promise<number> =>
          page.evaluate(() => (window as unknown as { prints: number }).prints);
        await choose(page, "primary", "download", "download-print");
        for (let n = 0; (await prints()) === 0; n++) {
          assert.ok(n < 100, "nothing was sent to print");
          await page.waitForTimeout(50);
        }
        await page.emulateMedia({ media: "print" });
        const paper = page.locator('[data-id="roster-print"]');
        const pages = await paper.locator(".paper-roster-page").count();
        assert.ok(pages >= 3, `${String(pages)} pages`);
        const onPaper = await paper.innerText();
        for (const one of ["Archery", "Nature Walk", "Ropes Course"]) {
          assert.ok(onPaper.includes(one), one);
        }
        assert.match(onPaper, /page 1 of \d+/);
        assert.equal(await page.locator("c-menu").isVisible(), false);
        const pdf = await page.pdf({ preferCSSPageSize: true });
        assert.ok(
          (pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length >=
            pages
        );
        if (PICTURE_FOLDER !== undefined) {
          mkdirSync(PICTURE_FOLDER, { recursive: true });
          writeFileSync(path.join(PICTURE_FOLDER, "rosters-on-paper.pdf"), pdf);
        }
        await page.emulateMedia({ media: null });
        await page.evaluate(() =>
          window.dispatchEvent(new Event("afterprint"))
        );
        await paper.waitFor({ state: "detached" });
        assert.equal(await page.locator("c-menu").isVisible(), true);
        // Again, straight after: the paper is drawn and printed afresh, with the same pages, and goes again.
        const printAgain = async (): Promise<void> => {
          const before = await prints();
          await choose(page, "primary", "download", "download-print");
          for (let n = 0; (await prints()) === before; n++) {
            assert.ok(n < 100, "nothing was sent to print");
            await page.waitForTimeout(50);
          }
          await page.emulateMedia({ media: "print" });
          assert.equal(
            await paper.locator(".paper-roster-page").count(),
            pages
          );
          assert.equal(await paper.innerText(), onPaper);
          await page.emulateMedia({ media: null });
          await page.evaluate(() =>
            window.dispatchEvent(new Event("afterprint"))
          );
          await paper.waitFor({ state: "detached" });
        };
        await printAgain();
        await printAgain();
        // And with another week opened right after Print Rosters is chosen: it prints what was asked for,
        // and the screen is the other week's, whole, when it is done.
        const printsBefore = await prints();
        await choose(page, "primary", "download", "download-print");
        const week = page.locator(id("week"));
        await week.locator('[data-id="button"]').click();
        await week.locator('[role="menuitemradio"]').nth(1).click();
        for (let n = 0; (await prints()) === printsBefore; n++) {
          assert.ok(n < 100, "nothing was sent to print");
          await page.waitForTimeout(50);
        }
        await page.evaluate(() =>
          window.dispatchEvent(new Event("afterprint"))
        );
        await paper.waitFor({ state: "detached" });
        assert.equal(await page.locator("c-menu").isVisible(), true);
        await page.locator(id("no-run")).waitFor();
        await week.locator('[data-id="button"]').click();
        await week.locator('[role="menuitemradio"]').nth(0).click();
        await says.waitFor();
        await choose(page, "primary", "new-version");
        await says.getByText(/^A new draft of these seats/).waitFor();
        await choose(page, "build-menu", "clear-open");
        const why = page.locator(id("clear-why"));
        await why.waitFor();
        assert.match(await why.innerText(), /still being worked on/);
        await picture(page, "13-clear-waits");
        await page.locator(id("clear-cancel")).click();
        await primary.click();
        await says.getByText(/^\d+ of 37 placed\.$/).waitFor();
        await choose(page, "primary", "finalize");
        await says.getByText(/^Finalized: Final/).waitFor();

        // One more camper, who chose nothing: in no week's seats, and deleted with the season.
        await changeKept(page, ({ camp, rows }) => {
          const run = rows.find(({ kind }) => kind === "electiveRuns");
          const nowhere = {
            id: "nowhere",
            season: (run?.row as { season: string }).season,
            name: "Fern Puddlewick",
            camperNumber: null,
            comment: null,
            withdrawn: false
          };
          return {
            camp,
            rows: [...rows, { kind: "campers", id: "nowhere", row: nowhere }]
          };
        });
        await page.locator(id("build-menu")).waitFor();
        await choose(page, "build-menu", "clear-open");
        await page.locator(id("clear-table")).waitFor();
        const campersRow = page.locator('[data-row="campers"] .clear-count');
        assert.equal(await campersRow.first().innerText(), "37");
        const season = page.locator('[data-scope="season"]');
        assert.match(await season.innerText(), / · 38 campers$/);
        // On the shared bar: one line, nothing cut or past its edge, whatever the width.
        const laid: [string, object, object][] = [];
        for (const [name, width] of [
          ["14-clear", 1440],
          ["14-clear-768", 768],
          ["14-clear-phone", 390],
          ["14-clear-320", 320]
        ] as const) {
          await page.setViewportSize({ width, height: 844 });
          await page.waitForTimeout(300);
          const bar = page.locator(id("clear-rail"));
          const { height, over } = await bar.evaluate((one) => ({
            height: one.getBoundingClientRect().height,
            over:
              (one.lastElementChild?.getBoundingClientRect().right ?? 0) -
              one.getBoundingClientRect().right
          }));
          assert.ok(height < 60, `${name}: ${String(height)} tall`);
          assert.ok(over <= 0, `${name}: ${String(over)} over`);
          // Which camp and season, what goes, and that it can't be undone: always in sight, whole.
          const isNarrow = Number(await bar.getAttribute("data-fold")) >= 2;
          const said = isNarrow
            ? page.locator(`${id("clear-below")} span`)
            : bar.locator(
                '[data-id="clear-heading"], [data-scope="season"], .no-undo'
              );
          assert.equal(await said.count(), 3, name);
          assert.match(await said.nth(1).innerText(), /38 campers$/, name);
          for (const one of await said.all()) {
            const box = await one.boundingBox();
            assert.ok(box !== null && box.width > 60, name);
            assert.ok(box.x >= 0 && box.x + box.width <= width, name);
          }
          const cut = await bar
            .locator("c-rail-pop:visible .label")
            .evaluateAll((words) =>
              words
                .filter((word) => word.scrollWidth > word.clientWidth)
                .map((word) => word.textContent)
            );
          assert.deepEqual(cut, [], name);
          await picture(page, name);
          const labels = await page
            .locator(`${id("clear-table")} [role=rowheader] .clear-word`)
            .evaluateAll((words) =>
              words
                .filter((word) => word.scrollWidth > word.clientWidth)
                .map((word) => word.textContent)
            );
          assert.deepEqual(labels, [], name);
          const wanted = beside[width];
          if (wanted !== undefined) {
            // One of what stays: a plain cell. Its rows are all of one height.
            const now = await measures(page, ".bar", {
              week: ".clear-week",
              label: ".clear-label",
              cell: ".clear-cell_across",
              name: ".clear-cell_across .clear-count"
            });
            const going = await measures(page, ".bar", {
              week: ".clear-week",
              label: ".clear-label",
              cell: ".clear-cell_going",
              name: ".clear-cell_going .clear-count"
            });
            const drawn: Record<string, string | undefined> = {
              ...going,
              cell: now["cell"],
              "cell's words": now["cell's words"]
            };
            const { "labels' width": labelled, ...drawnAs } = drawn;
            const { "labels' width": least, ...asThere } = wanted;
            if (width === PHONE.width) {
              // The line under the bar comes first, the schedule's cells go on past the edge, and
              // its names take two lines.
              for (const one of [
                "bar to weeks",
                "cells to the edge",
                "row's height"
              ]) {
                Reflect.deleteProperty(drawnAs, one);
                Reflect.deleteProperty(asThere, one);
              }
            }
            laid.push([name, drawnAs, asThere]);
            // Its labels' column is as wide as there, or as its longest label needs.
            assert.ok(
              Number(labelled) - Number(least) >= 0 &&
                Number(labelled) - Number(least) <= 12,
              `${name}: labels ${String(labelled)}, ${String(least)} there`
            );
          }
        }
        assert.deepEqual(
          laid.map(([name, drawnAs]) => [name, drawnAs]),
          laid.map(([name, , asThere]) => [name, asThere])
        );
        // Picked from the narrow bar's menu, then the whole season again.
        const scope = page.locator(id("clear-scope"));
        for (const row of [/^Week 1$/, /^Whole Season/]) {
          await scope.locator('[data-id="button"]').click();
          await scope
            .locator('[role="menuitemradio"]', { hasText: row })
            .click();
          await scope.locator(".label", { hasText: row }).first().waitFor();
        }
        await page.setViewportSize(DESK);
        await page.locator(id("clear-go")).click();
        await says
          .getByText(/^Cleared these seats and 38 campers\.$/)
          .waitFor();
        await picture(page, "15-cleared");
        await page.reload();
        await page.locator(id("no-run")).waitFor();
      },
      {
        start: (page) =>
          page.addInitScript(() => {
            Object.assign(window, { prints: 0 });
            window.print = () => {
              (window as unknown as { prints: number }).prints += 1;
            };
          })
      }
    ));

  /** A core that hears nothing while `deaf`, whatever it is asked, and a minute that is then three seconds. */
  const mayBeDeaf = (page: Page): Promise<unknown> =>
    page.addInitScript(() => {
      const isDeaf = (): boolean =>
        (globalThis as { deaf?: boolean }).deaf === true;
      globalThis.Worker = class extends Worker {
        override postMessage(message: unknown): void {
          if (!isDeaf()) {
            super.postMessage(message);
          }
        }
      };
      const wait = globalThis.setTimeout.bind(globalThis);
      Object.assign(globalThis, {
        setTimeout: (then: () => void, ms?: number) =>
          wait(then, ms === 60_000 && isDeaf() ? 3_000 : ms)
      });
    });
  const deaf = (page: Page, isSo: boolean): Promise<void> =>
    page.evaluate((now) => {
      Object.assign(globalThis, { deaf: now });
    }, isSo);
  /** The cells of the week on Generated Schedule's card, none while it is only an outline. */
  const drawn = (page: Page): Locator =>
    page.locator(
      'c-roots [data-card="generatedSchedule"] c-roots-glimpse rect:not([class*="s400"])'
    );
  /** Roots' card, as its picture says it. */
  const cardSays = (page: Page, card: string): Locator =>
    page.locator(`c-roots [data-card="${card}"] c-roots-glimpse text`);

  it("gives up on a core that never answers, says so, and does it all at the next press", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await buildTheWeek(page);
        await go(page, "electiveSeats");
        const assign = page.locator(id("primary"));
        const said = page.locator(id("error"));
        const says = page.locator(id("status"));
        await assign.waitFor();
        await deaf(page, true);
        await assign.click();
        assert.equal(await assign.isDisabled(), true);
        await said.waitFor();
        assert.match(await said.innerText(), /^Seats weren't assigned\./);
        assert.equal(await assign.isDisabled(), false);
        await picture(page, "11-the-core-never-answered");
        await deaf(page, false);
        await assign.click();
        await says.getByText(/^\d+ of 37 placed\.$/).waitFor();

        // A lock by hand, which is also the core's to check.
        const cell = page
          .locator('tr[data-offering="of1"] button[data-cell]')
          .last();
        await cell.click();
        const lock = placed(page, "lock").first();
        await lock.waitFor();
        await deaf(page, true);
        await lock.click();
        await said.waitFor();
        assert.doesNotMatch(await said.innerText(), /can't tell whether/);
        await picture(page, "16-a-lock-not-kept");
        assert.equal(await lock.getAttribute("aria-pressed"), "false");
        await page.locator(id("close")).click();
        // Roots: the schedules at once, and only the seats unread.
        await go(page, "roots");
        await cardSays(page, "electiveSeats")
          .getByText("Couldn't be read")
          .waitFor();
        // Heard as well as drawn.
        assert.equal(
          await page
            .locator('c-roots [data-card="electiveSeats"]')
            .getAttribute("aria-label"),
          "Elective Seats. Couldn't be read."
        );
        assert.ok((await drawn(page).count()) > 5, "the schedule isn't drawn");
        await page.waitForTimeout(900);
        await picture(page, "17-roots-seats-unread");
        await deaf(page, false);
        await go(page, "electiveSeats");
        await cell.click();
        await lock.click();
        await page
          .locator('[data-group="here"] [data-id="lock"][aria-pressed="true"]')
          .waitFor();
        await page.locator(id("close")).click();
        await go(page, "roots");
        await cardSays(page, "electiveSeats").getByText("Archery").waitFor();
      },
      {
        // Its support code, said for whoever helps the camp.
        allowed: [/: not shown to the director /, /: not kept in this camp/],
        start: mayBeDeaf
      }
    ));

  it("opens and assigns seats when only what the campers chose isn't known, and says so", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await buildTheWeek(page);
        await go(page, "electives");
        await page
          .locator('[data-screen="electives"]:visible')
          .locator('[data-row-key="row-of1"][data-id="details"]')
          .click();
        const details = page.locator(`c-elective-details ${id("details")}`);
        await details.locator(id("add-linked-choice")).click();
        await details.locator(id("period")).click();
        await keeps(page, [{ name: "Archery" }]);
        await page.reload();
        await go(page, "electiveSeats");
        await page.locator(id("primary")).click();
        await page
          .locator(id("status"))
          .getByText(/^\d+ of 37 placed\.$/)
          .waitFor();
        assert.equal(await page.locator(id("error")).count(), 0);
        for (const width of [1024, 390]) {
          await page.setViewportSize({ width, height: 844 });
          await page.waitForTimeout(400);
          await page
            .locator(`${id("build-menu")} button`)
            .first()
            .click();
          await page
            .locator(`${id("why")} button`)
            .first()
            .click();
          const said = page
            .locator('[data-section="others"]:visible')
            .getByText("Linked choices couldn't be checked", { exact: true });
          await said.scrollIntoViewIfNeeded();
          await said.waitFor();
          await page
            .locator('[data-section="others"]:visible')
            .getByText("Choices couldn't be read", { exact: true })
            .waitFor();
          await picture(page, `18-not-checked-${String(width)}`);
          await page.keyboard.press("Escape");
          await page.keyboard.press("Escape");
          // Nor who chose an activity and is placed elsewhere, in its place among the lists.
          await page.locator("button[data-cell]:enabled").first().click();
          await page
            .locator('[data-group="elsewhere"]')
            .getByText("Choices couldn't be read", { exact: true })
            .waitFor();
          await picture(page, `18-not-checked-lists-${String(width)}`);
          await page.locator(`c-elective-time ${id("close")}`).click();
        }
      },
      {
        // The core answers everything but this, which is noted each of the three times it is
        // asked, for whoever looks into it.
        allowed: Array<RegExp>(3).fill(/^What the campers chose isn't known\./),
        start: (page) =>
          page.addInitScript(() => {
            globalThis.Worker = class extends Worker {
              override postMessage(message: unknown): void {
                const { ask, request } = message as {
                  ask?: number;
                  request?: string;
                };
                if (request?.includes('"call":"linkedGiven"') === true) {
                  setTimeout(() => {
                    this.dispatchEvent(
                      new MessageEvent("message", { data: { failed: ask } })
                    );
                  });
                } else {
                  super.postMessage(message);
                }
              }
            };
          })
      }
    ));

  it("draws Roots' schedules while the core is still coming, and its seats once it is there", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      const held = Promise.withResolvers<undefined>();
      await page.route("**/engine.wasm", async (route) => {
        await held.promise;
        await route.continue();
      });
      await page.reload();
      await go(page, "roots");
      await drawn(page).nth(5).waitFor();
      assert.equal(await cardSays(page, "electiveSeats").count(), 0);
      held.resolve(undefined);
      await cardSays(page, "electiveSeats").getByText("Archery").waitFor();
    }));

  it("marks a linked choice's periods as guessed, and Looks right takes the mark off", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await buildTheWeek(page);
      await go(page, "electives");
      const list = page.locator('[data-screen="electives"]:visible');
      const details = page.locator(`c-elective-details ${id("details")}`);
      const open = async (): Promise<void> => {
        await list
          .locator('[data-row-key="row-of1"][data-id="details"]')
          .click();
        await details.waitFor();
      };
      await open();
      await details.locator(id("add-linked-choice")).click();
      await details.locator(id("period")).first().click();
      await keeps(page, [{ name: "Archery" }]);
      // What an import would have guessed about that choice's periods.
      const recordId = ((await kept(page)) as { id: string }[])[0]?.id ?? "";
      const rows = (await keptIn(page)).rows;
      const here = page.url();
      const guessed = {
        kind: "learned",
        id: "learned-00000001",
        row: {
          id: "learned-00000001",
          question: `guessed|old|x|x|x|periods|${recordId}`,
          answer: "x",
          shape: null,
          fromSuggestion: false,
          fromLearned: false,
          guess: `${recordId}|periods`,
          savedAt: "2026-07-03T12:01:00.000Z",
          answeredOn: "2026-07-03",
          byYou: true,
          byName: null,
          inBin: false
        }
      };
      await keepFirst(page, new URL(`/${EMPTY_PAGE}`, here).href, [
        ...rows,
        guessed
      ]);
      // A reload stays on its screen: the Electives list, as it was left.
      await page.goto(here);
      await list
        .locator('[data-row-key="row-of1"][data-id="details"]')
        .waitFor();
      await open();
      const mark = details.locator('[data-id="periods-guess"]');
      await mark.waitFor();
      await picture(page, "18-periods-guessed");
      await mark.locator('[data-id="guess-mark"]').click();
      await mark.locator('[data-id="looks-right"]').click();
      await mark.waitFor({ state: "detached" });
      await page.reload();
      await open();
      await details.locator(id("period")).first().waitFor();
      assert.equal(await mark.count(), 0, "the mark stays off");
    }));

  // The org's look: a long elective's name was cut in both directions along the bottom at 1024 wide.
  it("shows every elective's name whole along the bottom, at every width", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await buildTheWeek(page);
        await go(page, "electiveSeats");
        await page.locator(id("primary")).click();
        await page
          .locator(id("status"))
          .getByText(/^\d+ of 37 placed\.$/)
          .waitFor();
        await page
          .locator('tr[data-offering="of1"] button[data-cell]')
          .last()
          .click();
        const tiles = page.locator(id("tile"));
        await tiles.first().waitFor();
        assert.ok((await tiles.count()) >= 2);
        for (const width of [320, 390, 1024, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(400);
          await picture(page, `tile-names-${String(width)}`);
          // Room for "10 of 12" beside or under the longest name.
          const cut = await tiles.evaluateAll((all) =>
            all.flatMap((tile) => {
              const name = tile.querySelector(".tile-name");
              const words = tile.querySelector(".tile-words");
              if (name === null || words === null) {
                return ["no name or words"];
              }
              const before = words.textContent;
              words.textContent = "10 of 12";
              const box = tile.getBoundingClientRect();
              const inside = (one: Element | Range): boolean =>
                [...one.getClientRects()].every(
                  (r) =>
                    r.left >= box.left - 0.5 &&
                    r.right <= box.right + 0.5 &&
                    r.top >= box.top - 0.5 &&
                    r.bottom <= box.bottom + 0.5
                );
              const text = document.createRange();
              text.selectNodeContents(name);
              const n = name.getBoundingClientRect();
              const w = words.getBoundingClientRect();
              const apart =
                n.right <= w.left + 0.5 ||
                w.right <= n.left + 0.5 ||
                n.bottom <= w.top + 0.5 ||
                w.bottom <= n.top + 0.5;
              const problems = [
                !inside(text) && "the name leaves its tile",
                !inside(words) && "the seats leave their tile",
                !apart && "the name and the seats overlap",
                name.scrollWidth > name.clientWidth + 0.5 &&
                  "the name is cut across",
                name.scrollHeight > name.clientHeight + 0.5 &&
                  "the name is cut below",
                tile.scrollHeight > tile.clientHeight + 0.5 && "the tile is cut"
              ].filter(Boolean);
              words.textContent = before;
              return problems.map(
                (what) => `${name.textContent}: ${String(what)}`
              );
            })
          );
          assert.deepEqual(cut, [], `${String(width)} wide`);
          const names = await page
            .locator(`${id("tile")} .tile-name`)
            .allInnerTexts();
          assert.ok(
            names.includes(LONG_NAME),
            `${String(width)}: ${names.join()}`
          );
        }
      },
      { start: (page) => page.route("**/camps/medium.json", renameNature) }
    ));
  // The org's look: Season actions was a 20 px target (WCAG 2.5.8 asks 24).
  for (const width of [320, 390, 1024, 1440]) {
    it(`makes Season actions a 24 px target, ${String(width)} wide`, () =>
      chrome.walked(
        { width, height: 844, touch: width < 800 },
        async (page) => {
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          // On a phone the menu is one row until it is opened, and Season actions is in it.
          const row = page.getByRole("button", { name: /^Menu/ });
          if (await row.isVisible()) {
            await row.tap();
          }
          const button = page.locator(
            '[data-id="season-menu"] [data-id="button"]'
          );
          await button.first().waitFor();
          const box = await button.first().boundingBox();
          assert.ok(
            (box?.width ?? 0) >= 24 && (box?.height ?? 0) >= 24,
            JSON.stringify(box)
          );
        }
      ));
  }
  // A mark in a tile's corner is never written over by a long name (the mark is drawn by the
  // screen only when an elective is over its seats, so this puts one where it would sit).
  it("keeps a long name off the mark in a tile's corner, on a desktop", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await openedWithTiles(page);
        const overlaps = await page.evaluate(() => {
          const found: Element[] = [];
          const look = (root: ParentNode): void => {
            found.push(...root.querySelectorAll('[data-id="tile"]'));
            for (const one of root.querySelectorAll("*")) {
              if (one.shadowRoot) look(one.shadowRoot);
            }
          };
          look(document);
          return [...new Set(found)]
            .filter((one) => one.getClientRects().length > 0)
            .map((tile) => {
              const name = tile.querySelector(".tile-name");
              const mark = document.createElement("span");
              mark.className = "scheduler-look-mark tile-mark";
              // Scoped as the screen's own, so its styles reach it.
              for (const key of name?.getAttributeNames() ?? []) {
                if (key.startsWith("lwc-")) mark.setAttribute(key, "");
              }
              if (name === null) {
                return true;
              }
              // One long word fills the first line to its edge, the worst case beside the mark.
              name.textContent =
                "Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww";
              name.classList.add("tile-name_marked");
              tile.append(mark);
              const text = document.createRange();
              text.selectNodeContents(name);
              if (getComputedStyle(mark).position !== "absolute") {
                return true;
              }
              const m = mark.getBoundingClientRect();
              return [...text.getClientRects()].some(
                (r) =>
                  r.left < m.right &&
                  r.right > m.left &&
                  r.top < m.bottom &&
                  r.bottom > m.top
              );
            });
        });
        assert.ok(overlaps.length >= 2);
        assert.deepEqual(overlaps.filter(Boolean), []);
      },
      { start: (page) => page.route("**/camps/medium.json", renameNature) }
    ));

  // A short phone with many long-named tiles: the row scrolls, its last tile is reached by key, and
  // the campers are still there above it.
  it("keeps campers in view above a scrolling row of long-named tiles, on a short phone", () =>
    chrome.walked(
      { width: 320, height: 568, touch: true },
      async (page) => {
        await openedWithTiles(page);
        const done = await page.evaluate(() => {
          const find = (selector: string): Element[] => {
            const found: Element[] = [];
            const look = (root: ParentNode): void => {
              found.push(...root.querySelectorAll(selector));
              for (const one of root.querySelectorAll("*")) {
                if (one.shadowRoot) look(one.shadowRoot);
              }
            };
            look(document);
            return [...new Set(found)].filter(
              (one) => one.getClientRects().length > 0
            );
          };
          const [first] = find('[data-id="tile"]');
          const before = find('[data-id="tile"]').length;
          const item = first?.parentElement;
          for (let n = 0; n < 6; n++) {
            item?.parentElement?.append(item.cloneNode(true));
          }
          return [before, find('[data-id="tile"]').length];
        });
        assert.deepEqual(done, [done[0], (done[0] ?? 0) + 6]);
        assert.ok((done[0] ?? 0) >= 2, String(done));
        const last = page.locator(id("tile")).last();
        await last.focus();
        const state = await page.evaluate(() => {
          const find = (selector: string): Element[] => {
            const found: Element[] = [];
            const look = (root: ParentNode): void => {
              found.push(...root.querySelectorAll(selector));
              for (const one of root.querySelectorAll("*")) {
                if (one.shadowRoot) look(one.shadowRoot);
              }
            };
            look(document);
            return [...new Set(found)].filter(
              (one) => one.getClientRects().length > 0
            );
          };
          const [row] = find('[data-id="tiles"]');
          const tiles = find('[data-id="tile"]');
          let at = document.activeElement;
          while (at?.shadowRoot?.activeElement) {
            at = at.shadowRoot.activeElement;
          }
          const end =
            at !== null && tiles.includes(at)
              ? at.getBoundingClientRect()
              : undefined;
          const box = row?.getBoundingClientRect();
          const top = box?.top ?? 0;
          const campers = find('[data-id="name"]').filter((one) => {
            const r = one.getBoundingClientRect();
            return r.height > 0 && r.top >= 0 && r.bottom <= top;
          });
          return {
            scrolls: (row?.scrollHeight ?? 0) > (row?.clientHeight ?? 0),
            reached:
              end !== undefined &&
              box !== undefined &&
              end.top >= box.top - 0.5 &&
              end.bottom <= box.bottom + 0.5 &&
              end.bottom <= window.innerHeight,
            campers: campers.length
          };
        });
        await picture(page, "tiles-short-phone");
        assert.ok(state.scrolls, JSON.stringify(state));
        assert.ok(state.reached, JSON.stringify(state));
        assert.ok(state.campers >= 3, JSON.stringify(state));
      },
      { start: (page) => page.route("**/camps/medium.json", renameNature) }
    ));
});
