/**
 * Versions and publishing in a real Chrome, in both made-up camps: a week built, saved as a version,
 * replaced, compared, published, unpublished, restored, renamed, deleted, viewed, printed and downloaded.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { focused, picture, startChrome, type Chrome } from "./chrome.ts";
import { publishMenu } from "./week-screens.ts";

const DESK = { width: 1440, height: 900 };
const CELL = "c-schedule-grid [data-cell]";

interface Sheets {
  readonly read: (data: Uint8Array) => {
    readonly SheetNames: string[];
    readonly Sheets: Readonly<Record<string, object>>;
  };
  readonly utils: { readonly sheet_to_csv: (sheet: object) => string };
}
/** The app's own Excel library, here to read what it wrote. */
const XLSX = createRequire(import.meta.url)(
  path.resolve(
    import.meta.dirname,
    "../../../force-app/main/default/staticresources/SheetJS.js"
  )
) as Sheets;

const on = (page: Page, screen: string) => {
  const within = page.locator(`[data-id="${screen}"]:visible`);
  const button = (name: string | RegExp, exact = true) =>
    within.getByRole("button", { name, exact });
  const panel = within.locator('[data-id="versions-panel"]');
  const out = publishMenu(within);
  return {
    out,
    within,
    button,
    panel,
    cells: async (): Promise<string[]> =>
      (await within.locator(CELL).allInnerTexts()).map((text) => text.trim()),
    /** The Versions list, opened if it isn't. */
    versions: async (): Promise<string[]> => {
      if (!(await panel.isVisible())) {
        if (await out.word.isVisible()) {
          await out.versions();
        } else {
          await within.locator('[data-id="versions-button"]').click();
        }
      }
      await panel.waitFor();
      return panel.locator(".version-name").allInnerTexts();
    },
    /** One line of it. */
    line: (name: string | RegExp) =>
      panel.locator(".version").filter({
        has: page.locator(".version-name", { hasText: name })
      })
  };
};

const go = (page: Page, screen: string): Promise<void> =>
  page.locator(`c-menu [data-screen="${screen}"]`).click();

/** Waits until what the page keeps of the built week is another one. */
async function changesTheWeek(
  page: Page,
  doing: () => Promise<void>
): Promise<void> {
  const week = (): Promise<string | null> =>
    page.evaluate(() => {
      const key = Object.keys(sessionStorage).find((one) =>
        one.startsWith("app-kept")
      );
      const { camp } = JSON.parse(
        (key === undefined ? null : sessionStorage.getItem(key)) ?? "{}"
      ) as { camp?: { schedules: object[] } | null };
      return JSON.stringify(camp?.schedules ?? null);
    });
  const before = await week();
  await doing();
  for (let n = 0; (await week()) === before; n++) {
    assert.ok(n < 100, "the week never changed");
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(900);
}

/** Prints as a person would: the paper as Chrome would make it, then the page as it was. */
async function printed(page: Page, choose: () => Promise<void>) {
  const count = (): Promise<number> =>
    page.evaluate(() => (window as unknown as { prints: number }).prints);
  const before = await count();
  await choose();
  for (let n = 0; (await count()) === before; n++) {
    assert.ok(n < 100, "nothing was sent to print");
    await page.waitForTimeout(50);
  }
  await page.emulateMedia({ media: "print" });
  const words = await page.locator(".herecomesthe-print").innerText();
  // Only the printout is on the paper.
  assert.equal(await page.locator("c-menu").isVisible(), false);
  const landscape = (await page.pdf({ preferCSSPageSize: true })).toString(
    "latin1"
  );
  await page.emulateMedia({ media: null });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.locator(".herecomesthe-print").waitFor({ state: "detached" });
  return {
    words,
    pages: (landscape.match(/\/Type \/Page\b/g) ?? []).length,
    boxes: [...landscape.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)]
  };
}

async function downloaded(page: Page, choose: () => Promise<void>) {
  const coming = page.waitForEvent("download");
  await choose();
  const file = await coming;
  const book = XLSX.read(readFileSync(await file.path()));
  return {
    name: file.suggestedFilename(),
    sheets: book.SheetNames,
    words: Object.values(book.Sheets)
      .map((sheet) => XLSX.utils.sheet_to_csv(sheet))
      .join("\n")
  };
}

describe("versions and publishing, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  for (const [key, sheets] of [
    ["small", 3],
    ["medium", 5]
  ] as const) {
    it(`in the ${key} camp, by mouse`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          const shot = (name: string) => picture(page, `${key}-${name}`);
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          await go(page, "generatedSchedule");
          const screen = on(page, "generated-schedule");
          await changesTheWeek(page, () =>
            page.locator('[data-id="generate"] button').click()
          );
          const first = await screen.cells();
          assert.ok(first.filter((text) => text !== "").length > 10);

          // Saved, and there after a reload.
          assert.deepEqual(await screen.versions(), []);
          await screen.panel.locator('[data-id="save-name"]').fill("First try");
          await screen.panel.locator('[data-id="save-button"] button').click();
          await screen.line("First try").waitFor();
          await page.reload();
          await page.locator(CELL).first().waitFor();
          assert.deepEqual(await screen.versions(), ["First try"]);
          await shot("1-versions");
          await page.keyboard.press("Escape");

          // Its first publish has nothing to compare; it asks only of what is open or marked.
          const green = screen.out;
          const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
          await green.publish();
          await ask.or(green.published).first().waitFor();
          await shot("2-first-publish");
          if (await ask.isVisible()) {
            await ask.locator('[data-id="yes"]').click();
          }
          await green.published.waitFor();
          await green.open();
          assert.match(
            await green.row("published").innerText(),
            /^Published from Generated Schedule [A-Z][a-z]{2} \d/
          );
          await shot("3-published");
          await page.keyboard.press("Escape");

          // Another week in its place, the first kept.
          const build = screen.within.locator('[data-id="build-menu"]');
          await changesTheWeek(page, async () => {
            await build.locator('[data-id="button"]').first().click();
            await build.locator('[data-id="build-TryAnother"]').click();
          });
          const second = await screen.cells();
          assert.notDeepEqual(second, first);
          assert.deepEqual(await screen.versions(), [
            "Before Try another",
            "First try"
          ]);
          await page.keyboard.press("Escape");

          // What publishing it would change: Cancel changes nothing.
          await green.publish();
          await ask.waitFor();
          assert.match(await ask.innerText(), /Publish .* again\?/);
          assert.match(await ask.innerText(), /: .+ → .+/);
          await shot("4-publish-preview");
          await ask.locator('[data-id="no"]').click();
          assert.deepEqual(await screen.versions(), [
            "Before Try another",
            "First try"
          ]);
          await page.keyboard.press("Escape");
          await green.publish();
          await ask.locator('[data-id="yes"]').click();
          await page.waitForTimeout(900);
          // By when each was made: the published one before the one kept since.
          const [newest, history = "", ...rest] = await screen.versions();
          assert.equal(newest, "Before Try another");
          assert.match(history, /^Published [A-Z][a-z]{2} \d/);
          assert.deepEqual(rest, ["First try"]);
          // One that was published can't be deleted.
          assert.equal(
            await screen
              .line(/^Published/)
              .locator('[data-action="delete"]')
              .count(),
            0
          );

          // The first one back, whole.
          await changesTheWeek(page, () =>
            screen.line("First try").locator('[data-action="open"]').click()
          );
          assert.deepEqual(await screen.cells(), first);
          assert.equal((await screen.versions())[0], "Before Restore");

          // Renamed, and another deleted (asked twice).
          const renaming = screen.line("First try");
          await renaming.locator('[data-action="rename"]').click();
          await screen.panel
            .locator('[data-id="rename-input"]')
            .fill("The good one");
          await screen.panel.locator('[data-id="rename-save"] button').click();
          await screen.line("The good one").waitFor();
          // Only the newest kept by itself is listed until the others are asked for.
          await screen.panel.locator('[data-id="versions-unfold"]').click();
          const gone = screen.line("Before Try another");
          await gone.locator('[data-action="delete"]').click();
          await gone.locator('[data-action="delete"]').click();
          await gone.waitFor({ state: "detached" });
          await page.keyboard.press("Escape");

          // Out of Generated Schedule: Excel and Print.
          const out =
            (of: ReturnType<typeof on>, label: string) => async () => {
              const way = label === "Print" ? "print" : "export";
              // In the Publish menu; on Saved versions, on the bar.
              const inMenu = await of.out.word.isVisible();
              const pop = inMenu
                ? of.out.row(way)
                : of.within.locator(`[data-id="${way}"]:visible`);
              if (inMenu) {
                await of.out.beside(way);
              } else {
                await pop.locator('[data-id="button"]').first().click();
              }
              await pop.locator('[data-id="week"]').click();
            };
          const some = first.find((text) => /^[A-Z][a-z]+$/.test(text)) ?? "";
          const file = await downloaded(page, out(screen, "Excel"));
          assert.match(file.name, /\.xlsx$/);
          assert.ok(file.words.includes(some), some);
          const paper = await printed(page, out(screen, "Print"));
          assert.ok(paper.words.includes(some), some);
          // A page for each day: a group away this week (Geckos) isn't in it, so the rest fit.
          assert.equal(paper.pages, sheets);

          // Saved versions: every one of the week, newest first, each to view.
          await go(page, "schedules");
          const all = on(page, "schedules");
          await all.within.locator(CELL).first().waitFor();
          await page.waitForTimeout(900);
          await shot("5-saved-versions");
          const names = await all.versions();
          assert.equal(names.length, 4);
          assert.ok(names.includes("The good one"), names.join());
          await shot("6-saved-versions-list");
          await all
            .line("The good one")
            .locator('[data-action="open"]')
            .click();
          await page.waitForTimeout(900);
          const viewed = await all.cells();
          assert.ok(viewed.filter((text) => text !== "").length > 10);
          await shot("7-view");
          const view = await downloaded(page, out(all, "Excel"));
          assert.match(view.name, /The good one.*\.xlsx$/);
          assert.ok(view.sheets.length > 0);
          assert.ok(view.words.includes(some), some);
          const sheet = await printed(page, out(all, "Print"));
          assert.match(sheet.words, /Week 1 · The good one/);
          assert.equal(sheet.boxes.length, sheets);
          for (const [, wide, high] of sheet.boxes) {
            assert.ok(Number(wide) > Number(high), "not on its side");
          }

          // Taken back: nothing is published, and it is kept as history.
          await go(page, "generatedSchedule");
          await green.open();
          await green.row("unpublish").click();
          const sure = page.locator('[data-id="unpublish-ask"] [role=dialog]');
          await shot("8-unpublish");
          await sure.locator('[data-id="yes"]').click();
          await green.published.waitFor({ state: "detached" });
          assert.equal(
            (await screen.versions()).filter((name) =>
              name.startsWith("Published ")
            ).length,
            2
          );
          await shot("9-unpublished");
        },
        {
          at: `try/${key}/`,
          start: (page) =>
            page.addInitScript(() => {
              Object.assign(window, { prints: 0 });
              window.print = () => {
                (window as unknown as { prints: number }).prints += 1;
              };
            })
        }
      ));
  }

  it("shows a group renamed in setup as a change to publish", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await go(page, "generatedSchedule");
        const screen = on(page, "generated-schedule");
        await changesTheWeek(page, () =>
          page.locator('[data-id="generate"] button').click()
        );
        const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
        await screen.out.publish();
        await ask.locator('[data-id="yes"]').click();
        await screen.out.published.waitFor();
        await go(page, "groups");
        const field = page
          .locator('[data-screen="groups"] lightning-input input')
          .first();
        const was = await field.inputValue();
        await field.fill("Acorn Owls");
        await field.press("Enter");
        await page.waitForFunction(() =>
          Object.values(sessionStorage).some((text) =>
            String(text).includes("Acorn Owls")
          )
        );
        await go(page, "generatedSchedule");
        await screen.out.publish();
        await ask.waitFor();
        assert.ok(
          (await ask.innerText()).includes(`Renamed: ${was} → Acorn Owls`)
        );
        await ask.locator('[data-id="yes"]').click();
        await ask.waitFor({ state: "detached" });
        const names = await screen.versions();
        assert.equal(names.length, 1);
        assert.match(names[0] ?? "", /^Published /);
        // Its week is kept now: asked to delete it, setup says why not, and it is still there.
        await go(page, "weeks");
        const week = page
          .locator('[data-screen="weeks"]')
          .getByRole("button", { name: "Delete Week 1" });
        await week.first().click();
        await page
          .locator("dialog, [role=dialog], [role=alertdialog]")
          .getByRole("button", { name: "Delete Week 1" })
          .click();
        await page
          .getByText(
            /"Week 1" has published schedules, which are kept as history/
          )
          .first()
          .waitFor();
        await picture(page, "published-week-kept");
        await week.first().waitFor({ state: "attached" });
      },
      {
        // No camper's choices are in this one's week, which would be what keeps it.
        at: "try/small/"
      }
    ));

  it("saves and restores by keyboard alone", () =>
    chrome.walked(DESK, async (page) => {
      const until = async (what: RegExp, key = "Tab"): Promise<void> => {
        for (let n = 0; !what.test(await focused(page)); n++) {
          assert.ok(n < 120, `${key} never reached ${String(what)}`);
          await page.keyboard.press(key);
        }
      };
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await go(page, "generatedSchedule");
      const screen = on(page, "generated-schedule");
      await changesTheWeek(page, () =>
        page.locator('[data-id="generate"] button').click()
      );
      // Versions is a row of the green button's menu.
      await until(/^BUTTON .*Publish/);
      await page.keyboard.press("Enter");
      await until(/^BUTTON .*Versions/, "ArrowDown");
      await page.keyboard.press("Enter");
      await until(/^INPUT Name current version/);
      await page.keyboard.type("By key");
      await page.keyboard.press("Enter");
      await screen.line("By key").waitFor();
      await page.waitForTimeout(500);
      // The versions are above the box their name is typed in.
      await until(/^BUTTON .*Restore/, "Shift+Tab");
      await changesTheWeek(page, () => page.keyboard.press("Enter"));
      assert.deepEqual(await screen.versions(), ["Before Restore", "By key"]);
    }));
});
