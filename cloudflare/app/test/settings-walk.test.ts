/** Settings, the menu's names, the camp's words and what Shoresh learned, in a real Chrome. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { BUILT_FOR_WALKS, versionIn } from "../build.ts";
import { picture, useChrome } from "./chrome.ts";
import { EMPTY_PAGE, keepFirst } from "./kept-in-tab.ts";
import { menu, saved, opened, DESK, LEARNED } from "./walk-steps.ts";

describe("Settings and the camp's words, walked", () => {
  const chrome = useChrome();

  it("keeps the terms out of Settings until they are this page's, with no blank left", async () => {
    const file = (name: string): string => readFileSync(name, "utf8");
    const [whole, html] = [
      file(path.join(versionIn(BUILT_FOR_WALKS), "app.js")),
      file(path.join(BUILT_FOR_WALKS, "try/medium/index.html"))
    ];
    const BLANKS = [
      "[WEBSITE]",
      "[EFFECTIVE DATE]",
      "[GOVERNING LAW]",
      "[SECURITY CONTACT]"
    ];
    /** Settings, with only these left blank, on a page that says the terms are its own, or doesn't. */
    const settings = (left: readonly string[], own: boolean, shown: boolean) =>
      chrome.walked(
        DESK,
        async (page) => {
          await opened(page);
          await menu(page, "learned").click();
          await page.locator('c-about [data-id="copyright"]').waitFor();
          const ways = page.getByRole("button", {
            name: /Terms of Use|AI Use Policy/
          });
          const about = page.locator("c-about");
          const says = await about.innerText();
          assert.equal(await ways.count(), shown ? 2 : 0, left.join());
          assert.equal(says.includes("The short version"), shown, left.join());
          assert.doesNotMatch(says, /\[[A-Z]/);
          if (shown) {
            await ways.first().click();
            await about.getByText("Effective filled.").waitFor();
          }
        },
        {
          allowed: LEARNED,
          start: async (page) => {
            await page.route("**/app.js", (route) =>
              route.fulfill({
                contentType: "text/javascript",
                body: BLANKS.filter((one) => !left.includes(one)).reduce(
                  (now, one) => now.replaceAll(one, "filled"),
                  whole
                )
              })
            );
            await page.route("**/medium/", (route) =>
              route.fulfill({
                contentType: "text/html",
                body: own
                  ? html.replace(/data-terms="[^"]*"/, 'data-terms="shown"')
                  : html
              })
            );
          }
        }
      );
    await settings([], true, true);
    await settings([], false, false);
    for (const one of BLANKS) {
      await settings([one], true, false);
    }
  });

  it("sets every built-in menu name on one line at 1440, with its tick", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      const tall = await page.locator("c-menu").evaluate((menu) => {
        const found: string[] = [];
        const rows = menu.shadowRoot?.querySelectorAll(".menu-action") ?? [];
        for (const row of rows) {
          const label = row.querySelector(".menu-label");
          if (label === null || row.getClientRects().length === 0) {
            continue;
          }
          const line = parseFloat(getComputedStyle(label).lineHeight);
          // Not "taller than": a line height that isn't a number must fail too.
          if (!(label.getBoundingClientRect().height <= line * 1.5)) {
            found.push(label.textContent.trim());
          }
        }
        return { found, count: rows.length };
      });
      assert.ok(
        tall.count > 10,
        `only ${String(tall.count)} menu rows were seen`
      );
      assert.deepEqual(tall.found, []);
      await picture(page, "12-menu-one-line");
    }));

  it("says in Settings only what is so on this page", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await menu(page, "learned").click();
        const all = page.locator('[data-screen="learned"]:visible').last();
        await page.getByRole("button", { name: "Getting started" }).click();
        await picture(page, "11-settings");
        const says = await all.innerText();
        for (const untrue of [
          /Salesforce/,
          /AppExchange/,
          /\badmin/i,
          /connect/i,
          /\bAI\b|artificial/,
          /export/i,
          /uninstall/i,
          /isn't here yet/
        ]) {
          assert.doesNotMatch(says, untrue);
        }
        // The steps that work here: the walks by mouse are their clicks (last-year.test.ts has the first, choices.test.ts the electives').
        assert.deepEqual(
          await page.locator("c-guide [data-click]").allInnerTexts(),
          [
            "▾",
            "New Season",
            "Create Season",
            "Roots",
            "Import Last Year",
            "Sample camp (made up).xlsx",
            "Generated Schedule",
            "Generate a Schedule",
            "Electives",
            "Import a List",
            "Sample electives (made up).csv",
            "Elective Seats",
            "Build",
            "Import Choices",
            "Sample choices (made up).csv",
            "Assign Seats",
            "Finalize",
            "Generated Schedule",
            "Publish"
          ]
        );
        assert.equal(
          await page.locator("c-about .notes-rule").isVisible(),
          false
        );
        const about = await page.locator("c-about").innerText();
        assert.ok(about.includes("The preview starts over after a day."));
        assert.doesNotMatch(about, /you close/);
        // Its parts are the ones whose licences the page gives, all of them.
        const parts = await page
          .locator('c-about [data-id="parts"] li')
          .allInnerTexts();
        const licences = await page.evaluate(async () =>
          (
            await fetch(
              new URL(
                "licences.txt",
                document.querySelector<HTMLScriptElement>(
                  "script[src*='app.js']"
                )?.src ?? ""
              )
            )
          ).text()
        );
        assert.deepEqual(
          parts.map((part) => part.replace(/ \([^(]*\)$/, "")),
          `\n${licences}`
            .split(`\n${"-".repeat(72)}\n`)
            .map((one) => /^\s*(.*), in /.exec(one)?.[1])
        );
        assert.match(
          (await page
            .locator('[data-id="licence-text"]')
            .getAttribute("href")) ?? "",
          /^\.\.\/v\/[0-9a-f]{12}\/licences\.txt$/
        );
      },
      { allowed: LEARNED }
    ));

  it("changes the camp's words, so every screen says them at once, and after a reload", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "campWords").click();
      const box = page.locator(
        'input[data-term="Group"][data-field="singular"]'
      );
      await box.waitFor();
      assert.equal(await box.inputValue(), "Bunk");
      await box.fill("Cabin");
      await box.press("Enter");
      await saved(page).waitFor();
      await picture(page, "30-camp-words-changed");
      // Every screen uses it at once: the menu's, and the screen's own.
      await menu(page, "groups").getByText("Cabins").first().waitFor();
      await menu(page, "groups").click();
      await page
        .locator('[data-screen="groups"]:visible')
        .getByText("Cabins")
        .first()
        .waitFor();
      await picture(page, "31-camp-words-on-a-screen");
      await page.reload();
      await menu(page, "groups").getByText("Cabins").first().waitFor();
      await menu(page, "campWords").click();
      assert.equal(await box.inputValue(), "Cabin");
    }));

  it("says what Shoresh learned: nothing at first, then each answer, changed, forgotten and brought back", async () => {
    const rows = [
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
    const learned = (page: Page) =>
      page.locator('[data-screen="learned"]:visible c-learned').last();
    await chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "learned").click();
      await learned(page).locator('[data-id="empty"]').waitFor();
      await picture(page, "40-learned-empty");
    });
    await chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await menu(page, "learned").click();
        const shown = learned(page).locator('[data-id="lines"] > li');
        await shown.first().waitFor();
        await picture(page, "41-learned-rows");
        const titles = (): Promise<string[]> =>
          learned(page).locator('[data-id="title"]').allInnerTexts();
        const before = await titles();
        assert.ok(before.length >= 3, before.join());
        // Change one answer, and undo it.
        const swim = learned(page).locator("li", { hasText: "Swim" }).first();
        await swim.locator('[data-id="change"]').click();
        await swim.locator('[data-id="choice"]').first().click();
        await swim.locator('[data-id="save"]').click();
        await learned(page).locator('[data-id="undo"]').first().waitFor();
        await picture(page, "42-learned-changed");
        await learned(page).locator('[data-id="undo"]').first().click();
        await learned(page).locator('[data-id="undo"]').first().waitFor({
          state: "detached"
        });
        // Forget one: it is kept as forgotten, and still is after a reload.
        const riflery = learned(page)
          .locator("li", { hasText: "Riflery" })
          .first();
        await riflery.locator('[data-id="forget"]').click();
        await learned(page).locator('[data-id="undo"]').first().waitFor();
        await picture(page, "43-learned-forgotten");
        await page.reload();
        await shown.first().waitFor();
        // Still there as forgotten, kept in the history, with no Forget left to press.
        const gone = learned(page)
          .locator("li", { hasText: "Riflery" })
          .first();
        await gone.waitFor();
        assert.match(await gone.innerText(), /Can come back/);
        assert.equal(await gone.locator('[data-id="forget"]').count(), 0);
        await picture(page, "44-learned-after-reload");
      },
      {
        start: (page, url) => keepFirst(page, url + EMPTY_PAGE, rows)
      }
    );
  });

  it("marks what an import guessed on its screen, and keeps the mark through a rename, until Looks right or a real change", async () => {
    const guess = (id: string, record: string, field: string, at: number) => ({
      kind: "learned",
      id,
      row: {
        id,
        question: `guessed|old|x|x|x|${field}|${record}`,
        answer: "x",
        shape: null,
        fromSuggestion: false,
        fromLearned: false,
        guess: `${record}|${field}`,
        savedAt: `2026-07-03T12:0${String(at)}:00.000Z`,
        answeredOn: "2026-07-03",
        byYou: true,
        byName: null,
        inBin: false
      }
    });
    const rows = [
      guess("learned-00000001", "g00", "division", 1),
      guess("learned-00000002", "g01", "division", 2),
      guess("learned-00000003", "loc0", "fits", 3)
    ];
    await chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        const marks = page.locator('[data-id="guess"]:visible');
        const marksLeft = async (n: number): Promise<void> => {
          for (
            let tries = 0;
            tries < 60 && (await marks.count()) !== n;
            tries++
          ) {
            await page.waitForTimeout(250);
          }
          assert.equal(await marks.count(), n);
        };
        await menu(page, "groups").click();
        await marks.first().waitFor();
        assert.equal(await marks.count(), 2);
        await picture(page, "50-guessed-on-a-screen");
        // A rename around a guess is no say on it: both marks stay.
        await menu(page, "divisions").click();
        const names = page.locator(
          '[data-screen="divisions"]:visible lightning-input input'
        );
        await names.first().waitFor();
        await names.first().fill("Juniors");
        await names.first().press("Enter");
        await saved(page).waitFor();
        await menu(page, "groups").click();
        await marks.first().waitFor();
        assert.equal(await marks.count(), 2);
        // Looks right on one: only that mark goes.
        await marks.first().locator('[data-id="guess-mark"]').click();
        await marks.first().locator('[data-id="looks-right"]').click();
        await marksLeft(1);
        await picture(page, "51-looks-right");
        // A real change to the number it guessed: that mark goes too.
        await menu(page, "locations").click();
        await marks.first().waitFor();
        const fit = page
          .locator(
            '[data-screen="locations"]:visible td:has([data-guess-field="fits"]) input'
          )
          .first();
        await fit.fill("9");
        await fit.press("Enter");
        await saved(page).waitFor();
        await marksLeft(0);
        await page.reload();
        await menu(page, "groups").click();
        await marks.first().waitFor();
        assert.equal(await marks.count(), 1);
      },
      {
        start: (page, url) => keepFirst(page, url + EMPTY_PAGE, rows)
      }
    );
  });
});
