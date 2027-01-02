/**
 * Signing out of a camp's own site, walked in a real Chrome on the Worker on this computer: Settings
 * says who is signed in and has Sign Out, as does the page for someone not on the list, and Back
 * afterwards shows nothing of the camp. Cloudflare's sign-out address exists only online, so a
 * stand-in answers it here and stops signing the page's requests.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { localCamp } from "../../local/camp.ts";
import {
  OWNER,
  SCHEDULER,
  startLocal,
  type LocalServer
} from "../../local/server.ts";
import {
  NARROWEST,
  picture,
  resize,
  useChrome,
  type Served
} from "./chrome.ts";
import { menuGo } from "./menu-go.ts";

const DESK = { width: 1280, height: 900 } as const;
const SIGN_OUT = "/cdn-cgi/access/logout";
const STRANGER = "stranger@camp.example";

let server: LocalServer;

/** The Worker on this computer, signing nobody in by itself: each walk's page says who it is. */
async function camp(): Promise<Served> {
  const recordsIn = mkdtempSync(path.join(tmpdir(), "own-site-"));
  server = await startLocal({
    minutes: 3,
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

/** Signs the page in as them, and stands in for Cloudflare's sign-out. */
const signedInAs =
  (email: string) =>
  async (page: Page): Promise<void> => {
    await page.setExtraHTTPHeaders({
      "cf-access-jwt-assertion": server.access.signIn(email)
    });
    await page.route(`**${SIGN_OUT}`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Signed Out</title>"
      })
    );
  };

/** Sign Out pressed, and from then on the page is signed in as nobody. */
async function pressSignOut(page: Page): Promise<void> {
  await signOut(page).click();
  await page.waitForURL(`**${SIGN_OUT}`);
  await page.setExtraHTTPHeaders({});
}

const signedIn = (page: Page) => page.locator('[data-id="signed-in"]');
/** By where it goes, so a change of its words breaks nothing here. */
const signOut = (page: Page) => page.locator(`a[href="${SIGN_OUT}"]`);
const words = (page: Page): Promise<string> =>
  page.evaluate(() => document.body.innerText);

/** Settings open, on a camp named by whichever walk came first. */
async function atSettings(page: Page): Promise<void> {
  const name = page.locator('[data-id="camp-name"] input');
  await name.or(page.locator("c-roots")).first().waitFor();
  if (await name.isVisible()) {
    await name.fill("Maple Grove");
    await page.getByRole("button", { name: "Create camp" }).click();
    await page.locator('[data-field="name"] input').fill("Summer 2026");
    await page.locator('[data-field="start"] input').fill("2026-06-22");
    await page.locator('[data-field="end"] input').fill("2026-07-03");
    await page.getByRole("button", { name: /^Create/ }).click();
    await page.locator("c-roots").first().waitFor();
  }
  await menuGo(page, "learned");
}

/** Save Camp File pressed: the name the file came to this computer under, and what is in it. */
async function savedFile(page: Page) {
  const coming = page.waitForEvent("download");
  await page.locator('[data-id="save-file"]').click();
  const download = await coming;
  return {
    name: download.suggestedFilename(),
    held: JSON.parse(readFileSync(await download.path(), "utf8")) as {
      camp: { seasons: unknown[] };
      rows: { kind: string; row: { name?: string } }[];
    }
  };
}

/** Every screen the menu has, each once. */
const screens = (page: Page): Promise<string[]> =>
  page
    .locator("c-menu nav [data-screen]")
    .evaluateAll((all) => [
      ...new Set(all.map((one) => (one as HTMLElement).dataset["screen"] ?? ""))
    ]);

describe("signing out of a camp's own site, walked", () => {
  const chrome = useChrome(camp);
  const at = "";

  it("says in Settings who is signed in, with Sign Out, and no screen speaks of a preview", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        await signedIn(page).getByText(OWNER, { exact: true }).waitFor();
        await signedIn(page).locator(signOut(page)).waitFor();
        // First on the screen, above the admin's People card.
        await page.locator('[data-id="people"]').waitFor();
        await page
          .locator('[data-id="signed-in"] + [data-id="people"]')
          .waitFor();
        await picture(page, "own-site-settings-1280");
        await resize(page, NARROWEST);
        await signOut(page).scrollIntoViewIfNeeded();
        await picture(page, "own-site-settings-768");
        assert.ok(
          await signedIn(page).evaluate(
            (one) => one.scrollWidth <= one.clientWidth
          )
        );
        await resize(page, DESK);
        const all = await screens(page);
        assert.ok(all.includes("learned") && all.length > 3, all.join());
        for (const screen of all) {
          await menuGo(page, screen);
          await page.waitForTimeout(300);
          assert.doesNotMatch(await words(page), /preview|made[ -]up/i, screen);
        }
      },
      { at, start: signedInAs(OWNER) }
    ));

  // This holds that a signed-out page is refused. Chrome here keeps no copy of a page to go back to, so
  // that the browser keeps none is held by test/files.test.ts ("no-store") and test/app-front.test.ts.
  it("shows nothing of the camp with the Back button after signing out", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        await signedIn(page).getByText(OWNER, { exact: true }).waitFor();
        await pressSignOut(page);
        await page.goBack();
        // The Worker's refusal, which is not the app.
        await page.locator("main h1").waitFor();
        const shown = await words(page);
        for (const theirs of ["Maple Grove", "Summer 2026", OWNER]) {
          assert.ok(!shown.includes(theirs), `still shown: ${theirs}`);
        }
        // The refusal is a sentence for a heading, which the wording rule is not about.
        await page.goto("about:blank");
      },
      // The browser's own line for the page refused.
      { at, allowed: [/403/], start: signedInAs(OWNER) }
    ));

  it("has both for a scheduler too, and names whoever signed in since", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        await signedIn(page).getByText(SCHEDULER, { exact: true }).waitFor();
        await signedIn(page).locator(signOut(page)).waitFor();
        await signedInAs(OWNER)(page);
        await menuGo(page, "programs");
        await menuGo(page, "learned");
        await signedIn(page).getByText(OWNER, { exact: true }).waitFor();
      },
      {
        at,
        start: async (page) => {
          await localCamp(server, "camp").run({
            query: `INSERT OR IGNORE INTO "person" ("email", "role") VALUES (?, ?)`,
            values: [SCHEDULER, "scheduler"]
          });
          await signedInAs(SCHEDULER)(page);
        }
      }
    ));

  it("saves the whole camp to a file from Settings, for an admin and not a scheduler", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        const { name, held } = await savedFile(page);
        assert.match(name, /^Maple Grove \d{4}-\d{2}-\d{2}\.camp$/);
        assert.equal(held.camp.seasons.length, 1);
        assert.equal(
          held.rows.find(({ kind }) => kind === "campNamed")?.row.name,
          "Maple Grove"
        );
        const card = page.locator('[data-id="camp-file"]');
        await card.getByRole("status").getByText(name).waitFor();
        await page
          .locator('[data-id="people"] + [data-id="camp-file"]')
          .waitFor();
        await resize(page, NARROWEST);
        await card.scrollIntoViewIfNeeded();
        await picture(page, "own-site-camp-file-768");
        assert.ok(
          await card.evaluate((one) => one.scrollWidth <= one.clientWidth)
        );
        await resize(page, DESK);
        // A download the browser refuses: the page is never told, so it claims nothing it can't know.
        await page.reload();
        await menuGo(page, "learned");
        const browser = page.context().browser();
        assert.ok(browser);
        const chromeItself = await browser.newBrowserCDPSession();
        await chromeItself.send("Browser.setDownloadBehavior", {
          behavior: "deny"
        });
        await page.locator('[data-id="save-file"]').click();
        const status = card.getByRole("status");
        await status.getByText(/\.camp/).waitFor();
        assert.doesNotMatch(await status.innerText(), /\bsaved\b/i);
        await page.route("**/camp/read", (route) => route.abort());
        await page.locator('[data-id="save-file"]').click();
        await card.getByRole("alert").getByText(/./).waitFor();
        assert.equal(await card.getByRole("status").innerText(), "");
        await page.unroute("**/camp/read");
        let files = 0;
        page.on("download", () => (files += 1));
        const alert = card.getByRole("alert");
        // Nobody can say who is signed in at the press: no file.
        await page.route("**/me", (route) => route.fulfill({ status: 503 }));
        await page.locator('[data-id="save-file"]').click();
        await alert.getByText(/who is signed in/).waitFor();
        await page.unroute("**/me");
        // A scheduler signs in, in another tab, with the admin's Settings still open: no file either.
        await signedInAs(SCHEDULER)(page);
        await page.locator('[data-id="save-file"]').click();
        await alert.getByText(/Only an admin/).waitFor();
        assert.equal(files, 0);
        // And the card goes when Settings is next shown, and stays gone.
        await menuGo(page, "programs");
        await menuGo(page, "learned");
        await card.waitFor({ state: "detached" });
        // Time for it to be put back, which nothing announces.
        await page.waitForTimeout(600);
        assert.equal(await card.count(), 0);
        await picture(page, "own-site-camp-file-scheduler-1280");
      },
      {
        at,
        // The browser's own lines: the request that was stopped, who is signed in not answered, and the
        // People card the admin left behind, refused to the scheduler.
        allowed: [/ERR_FAILED/, /503/, /403/],
        start: async (page) => {
          await localCamp(server, "camp").run({
            query: `INSERT OR IGNORE INTO "person" ("email", "role") VALUES (?, ?)`,
            values: [SCHEDULER, "scheduler"]
          });
          await signedInAs(OWNER)(page);
        }
      }
    ));

  it("names nobody in Settings when it can't tell who is signed in now", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        const who = signedIn(page).getByText(OWNER, { exact: true });
        await who.waitFor();
        await page.route("**/me", (route) => route.fulfill({ status: 503 }));
        await menuGo(page, "programs");
        await menuGo(page, "learned");
        await who.waitFor({ state: "detached" });
        await signedIn(page).locator(signOut(page)).waitFor();
      },
      // The browser's own lines for the answers that didn't come: Sign Out's card and the camp file's.
      { at, allowed: [/503/, /503/], start: signedInAs(OWNER) }
    ));

  it("offers Sign Out to someone signed in who isn't on the list", () =>
    chrome.walked(
      NARROWEST,
      async (page) => {
        await signOut(page).waitFor();
        await picture(page, "own-site-no-access-768");
        await pressSignOut(page);
      },
      { at, allowed: [/403/], start: signedInAs(STRANGER) }
    ));
});
