/**
 * The app on a camp's own site, walked in a real Chrome: signed in on the Worker on this computer,
 * Roots opens, a workbook (the made-up sample camp) is read, and a week is built from it, with
 * nothing refused by the page's security policy (chrome.ts fails on anything the browser complains of).
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { startLocal } from "../../local/server.ts";
import { NARROWEST, picture, useChrome, type Served } from "./chrome.ts";
import { XLSX_TYPE } from "./files.ts";
import { menuGo } from "./menu-go.ts";
import { BUILT_CELL, DESK, GENERATE } from "./walk-steps.ts";

const SAMPLE = path.resolve(
  import.meta.dirname,
  "../../../force-app/main/default/staticresources/SampleCamp/sample-camp.xlsx"
);

/** The Worker on this computer, the made-up owner signed in as Access would sign them. */
async function signedIn(): Promise<Served> {
  const recordsIn = mkdtempSync(path.join(tmpdir(), "signed-in-"));
  const server = await startLocal({
    minutes: 3,
    signsOwnerIn: true,
    recordsIn,
    settings: { LOCAL_PEOPLE: undefined }
  });
  return {
    url: `${server.url}/`,
    stop: async () => {
      await server.stop();
      rmSync(recordsIn, { recursive: true, force: true });
    }
  };
}

/** A camp not begun opens on its first question, not on Roots: it has nothing to show yet. */
const notBegun = (page: Page): Promise<void> =>
  page.locator('[data-id="camp-name"] input').waitFor();

/** The camp named and its first season made, as a person starts one, which lands on Roots. */
async function begin(page: Page): Promise<void> {
  await notBegun(page);
  await page.locator('[data-id="camp-name"] input').fill("Maple Grove");
  await page.getByRole("button", { name: "Create camp" }).click();
  await page.locator('[data-field="name"] input').fill("Summer 2026");
  await page.locator('[data-field="start"] input').fill("2026-06-22");
  await page.locator('[data-field="end"] input').fill("2026-07-03");
  await page.getByRole("button", { name: /^Create/ }).click();
  await page.locator('c-roots [data-screen="import"]').first().waitFor();
}

describe("the app on a camp's own site, walked", () => {
  const chrome = useChrome(signedIn);
  const at = "";

  it("opens Roots, reads a workbook and builds a week", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await begin(page);
        assert.equal(await page.title(), "Your camp · Shoresh");
        // One camp, its own, with nothing about another or a preview.
        assert.equal(await page.getByText("All Camps").count(), 0);
        assert.equal(await page.getByText("This is a preview").count(), 0);
        await picture(page, "signed-in-1-roots");

        await page.locator('c-roots [data-screen="import"]').first().click();
        const screen = page.locator("c-import-screen");
        await screen.locator('input[type="file"]').setInputFiles({
          name: "sample camp.xlsx",
          mimeType: XLSX_TYPE,
          buffer: readFileSync(SAMPLE)
        });
        await screen.getByText("Same: call it “Music”").click();
        await screen.getByText("Week 1 (starts Jun 22)").first().click();
        await screen.locator('[data-id="save"]').click();
        await screen.locator('[data-id="continue"]').click();

        await menuGo(page, "generatedSchedule");
        await page.locator(GENERATE).click();
        await page.locator(BUILT_CELL).first().waitFor();
        await page.waitForTimeout(1200);
        const cells = await page.locator(BUILT_CELL).allInnerTexts();
        assert.ok(cells.filter((one) => one.trim() !== "").length > 10);
        await picture(page, "signed-in-2-week");

        // The camp's own records: a reload has the same week. And two days on, at each of two
        // reloads: it has no day limit, and nothing tidies it away.
        await page.clock.setSystemTime(Date.now() + 2 * 24 * 60 * 60_000);
        for (let time = 0; time < 2; time += 1) {
          await page.reload();
          await page.locator(BUILT_CELL).first().waitFor();
          // As when the person comes back to the page: a day limit is looked at then too (tab.ts).
          // And the camp is asked whether someone else saved it meanwhile (two people, one camp).
          await Promise.all([
            page.waitForRequest(/\/camp\/read$/),
            page.evaluate(() => window.dispatchEvent(new Event("focus")))
          ]);
          await page.waitForTimeout(1200);
          assert.deepEqual(
            await page.locator(BUILT_CELL).allInnerTexts(),
            cells
          );
        }
      },
      // An activity of the camp's own, read from its workbook: its name, not Shoresh's words.
      { at, campWords: ["Gym games"] }
    ));
});

// A server of its own: its camp is not begun, whatever the walk above made.
describe("a camp's own site whose record is missing, walked", () => {
  const chrome = useChrome(signedIn);
  const at = "";

  it("at its narrowest, says it can't read its records rather than start again", () =>
    chrome.walked(
      NARROWEST,
      async (page) => {
        await begin(page);
        // The camp as a server that lost its record would answer: saved before, and nothing there.
        await page.route("**/camp/read", (route) =>
          route.fulfill({
            json: { answer: { revision: 3, camp: null, rows: [] } }
          })
        );
        // And again: a second reload must not find a camp not begun.
        for (const time of ["first", "second"]) {
          await page.reload();
          await page
            .getByText(
              "This camp's records can't be read, so nothing was changed."
            )
            .waitFor()
            .catch(() => assert.fail(`not said at the ${time} reload`));
          await picture(page, `signed-in-unread-${time}`);
        }
        // A sign-in that ended as the page opened is said as that, not as the connection.
        await page.unroute("**/camp/read");
        await page.route("**/camp/read", (route) =>
          route.fulfill({
            json: {
              failure: { kind: "refused", problem: { says: "signInNeeded" } }
            }
          })
        );
        await page.reload();
        await page
          .getByText(
            "Sign in to use Shoresh. If you just did, reload the page."
          )
          .waitFor();
        await picture(page, "signed-in-signed-out");
        // Nothing was changed: answered whole again, the camp is all there.
        await page.unroute("**/camp/read");
        await page.reload();
        await page.locator('c-roots [data-screen="import"]').first().waitFor();
        assert.equal(
          await page.locator('span[data-id="camp-name"]').innerText(),
          "Maple Grove"
        );
      },
      {
        at,
        // Said in the console at each of the two reloads.
        allowed: [1, 2].map(
          () => "This camp's records can't be read. They are left as is."
        )
      }
    ));
});

// A server of its own, for a camp named with what a page could take for its own markup.
describe("a camp's own site with markup in a name, walked", () => {
  const chrome = useChrome(signedIn);
  const name = "<img src=x onerror=ran()><b>Maple</b>&amp;";

  it("shows the name just as typed, and makes none of it part of the page", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await notBegun(page);
        await page.locator('[data-id="camp-name"] input').fill(name);
        await page.getByRole("button", { name: "Create camp" }).click();
        await page.locator('[data-field="name"] input').fill("Summer 2026");
        await page.locator('[data-field="start"] input').fill("2026-06-22");
        await page.locator('[data-field="end"] input').fill("2026-07-03");
        await page.getByRole("button", { name: /^Create/ }).click();
        await page.locator('c-roots [data-screen="import"]').first().waitFor();
        // Read back from the camp's own records, as the next person meets it.
        await page.reload();
        await page.locator('c-roots [data-screen="import"]').first().waitFor();
        assert.equal(
          await page.locator('span[data-id="camp-name"]').innerText(),
          name
        );
        assert.equal(await page.locator('img[src="x"]').count(), 0);
        assert.equal(await page.locator("b", { hasText: "Maple" }).count(), 0);
      },
      { at: "", campWords: [name, "Maple"] }
    ));
});
