/**
 * The People card in Settings on a camp's own site, walked in a real Chrome: signed in on the Worker
 * on this computer, the owner adds a person, changes their role and removes them, and each change is
 * what the camp then keeps. A scheduler has no card.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { localCamp } from "../../local/camp.ts";
import { SCHEDULER, startLocal, type LocalServer } from "../../local/server.ts";
import {
  NARROWEST,
  picture,
  resize,
  useChrome,
  type Served
} from "./chrome.ts";
import { menuGo } from "./menu-go.ts";

let server: LocalServer;

/** The Worker on this computer, the made-up owner signed in as Access would sign them. */
async function signedIn(): Promise<Served> {
  const recordsIn = mkdtempSync(path.join(tmpdir(), "people-"));
  server = await startLocal({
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

const ADMIN = "admin@camp.example";

/** Puts them on the camp's list and signs the page in as them. */
const signedInAs =
  (email: string, role: string) =>
  async (page: Page): Promise<void> => {
    await localCamp(server, "camp").run({
      query: `INSERT OR IGNORE INTO "person" ("email", "role") VALUES (?, ?)`,
      values: [email, role]
    });
    await page.setExtraHTTPHeaders({
      "cf-access-jwt-assertion": server.access.signIn(email)
    });
  };

const DESK = { width: 1280, height: 900 } as const;
const card = (page: Page) => page.locator('[data-id="people"]');
const rows = (page: Page) => card(page).locator("li[data-email]");

/** The list the camp keeps, as its own address gives it. */
const kept = (page: Page): Promise<unknown> =>
  page.evaluate(async () => {
    const response = await fetch("./people");
    return ((await response.json()) as { answer: unknown }).answer;
  });

async function campNamed(page: Page): Promise<void> {
  await page.locator('[data-id="camp-name"] input').fill("Maple Grove");
  await page.getByRole("button", { name: "Create camp" }).click();
  await page.locator('[data-field="name"] input').fill("Summer 2026");
  await page.locator('[data-field="start"] input').fill("2026-06-22");
  await page.locator('[data-field="end"] input').fill("2026-07-03");
  await page.getByRole("button", { name: /^Create/ }).click();
  await page.locator("c-roots").first().waitFor();
}

/** Settings open on the card's screen, on the camp made by whichever walk came first. */
async function atSettings(page: Page): Promise<void> {
  const name = page.locator('[data-id="camp-name"] input');
  await name.or(page.locator("c-roots")).first().waitFor();
  if (await name.isVisible()) {
    await campNamed(page);
  }
  await menuGo(page, "learned");
}

/** Away from Settings and back, which reads the list again. */
async function comeBack(page: Page): Promise<void> {
  await menuGo(page, "generatedSchedule");
  await menuGo(page, "learned");
}

const person = (page: Page, email: string) =>
  card(page).locator(`li[data-email="${email}"]`);

/** Removes them, then takes that back. */
async function removedAndUndone(page: Page, email: string): Promise<void> {
  await person(page, email).locator('[data-id="remove"]').click();
  await person(page, email).waitFor({ state: "detached" });
  await card(page).locator('[data-id="undo"]').click();
  await person(page, email).waitFor();
}

const roleKept = async (page: Page, email: string): Promise<unknown> =>
  ((await kept(page)) as { email: string; role: string }[]).find(
    (one) => one.email === email
  )?.role;

async function added(page: Page, email: string): Promise<void> {
  await card(page).locator('[data-id="email"]').fill(email);
  await card(page).locator('[data-id="add"]').click();
}

describe("the People card in Settings, walked", () => {
  const chrome = useChrome(signedIn);
  const at = "";

  it("adds, changes and removes a person, and says why when it can't", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await campNamed(page);
        await menuGo(page, "learned");
        await rows(page).first().waitFor();
        const owner = { email: "owner@camp.example", role: "admin" };
        // The owner stays: nothing on their row changes it.
        assert.equal(await rows(page).first().locator("select").count(), 0);
        assert.equal(await rows(page).first().locator("button").count(), 0);

        await added(page, "  Dana@example.org ");
        await rows(page).nth(1).waitFor();
        await added(page, "lee@example.org");
        await rows(page).nth(2).waitFor();
        assert.deepEqual(await kept(page), [
          owner,
          { email: "dana@example.org", role: "scheduler" },
          { email: "lee@example.org", role: "scheduler" }
        ]);

        const dana = card(page).locator('li[data-email="dana@example.org"]');
        await dana.locator("select").focus();
        await dana.locator("select").selectOption("admin");
        await card(page).locator('[data-id="said"]:not(:empty)').waitFor();
        // Only a removal offers Undo, and the keyboard stays on the role it chose.
        assert.equal(
          await card(page).locator('[data-id="undo"]').isVisible(),
          false
        );
        await dana.locator("select:focus").waitFor();
        await picture(page, "people-1280");
        await resize(page, NARROWEST);
        await card(page).scrollIntoViewIfNeeded();
        await picture(page, "people-768");
        // Nothing runs off the side at the narrowest.
        assert.ok(
          await card(page).evaluate((one) => one.scrollWidth <= one.clientWidth)
        );
        await resize(page, DESK);

        const lee = card(page).locator('li[data-email="lee@example.org"]');
        await lee.locator('[data-id="remove"]').click();
        await lee.waitFor({ state: "detached" });
        await card(page).locator('[data-id="undo"]').click();
        await lee.waitFor();
        assert.deepEqual(await kept(page), [
          owner,
          { email: "dana@example.org", role: "admin" },
          { email: "lee@example.org", role: "scheduler" }
        ]);

        // Undo gives back the role taken off: an admin's, and one lowered by another admin after
        // this card was read.
        await removedAndUndone(page, "dana@example.org");
        assert.equal(await roleKept(page, "dana@example.org"), "admin");
        await localCamp(server, "camp").run({
          query: `UPDATE "person" SET "role" = 'scheduler' WHERE "email" = ?`,
          values: ["dana@example.org"]
        });
        await removedAndUndone(page, "dana@example.org");
        assert.equal(await roleKept(page, "dana@example.org"), "scheduler");

        // Refused: the words are the camp's site's own, what was typed is kept.
        await added(page, "lee@example.org");
        const refused = card(page).locator('[data-id="refused"]:not(:empty)');
        await refused.waitFor();
        assert.equal(
          await card(page).locator('[data-id="email"]').inputValue(),
          "lee@example.org"
        );
        assert.equal(await rows(page).count(), 3);

        // A day's limit is not a bad connection: the card says when it works again, whether the camp
        // says so or Cloudflare's own page does.
        const again = await page.evaluate(() => {
          const day = 86_400_000;
          return new Date(
            (Math.floor(Date.now() / day) + 1) * day
          ).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        });
        const saysWhen = (): Promise<unknown> =>
          card(page)
            .locator('[data-id="refused"]', { hasText: again })
            .waitFor();
        await localCamp(server, "camp").fail("rows-written");
        await added(page, "kim@example.org");
        await saysWhen();
        await localCamp(server, "camp").fail(null);
        await comeBack(page);
        await page.route("**/people/add", (route) =>
          route.fulfill({ status: 429, body: "error code: 1027" })
        );
        await added(page, "kim@example.org");
        await saysWhen();
        assert.equal(await rows(page).count(), 3);
      },
      {
        at,
        // The browser's own lines for the refusals above.
        allowed: [/409/, /429/, /429/]
      }
    ));

  it("shows what the camp keeps when a change gets no answer", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        await added(page, "kim@example.org");
        const kim = person(page, "kim@example.org");
        await kim.waitFor();
        const cut = ["**/people", "**/people/role", "**/people/remove"];
        for (const address of cut) {
          await page.route(address, (route) => route.abort());
        }
        const refused = card(page).locator('[data-id="refused"]:not(:empty)');
        await kim.locator("select").selectOption("admin");
        await refused.waitFor();
        assert.equal(await kim.locator("select").inputValue(), "scheduler");
        await kim.locator('[data-id="remove"]').click();
        await refused.waitFor();
        await page.waitForTimeout(200);
        assert.ok(await kim.locator('[data-id="remove"]').isEnabled());
        // The connection back: the next read takes the sentence down.
        for (const address of cut) {
          await page.unroute(address);
        }
        await comeBack(page);
        await card(page)
          .locator('[data-id="refused"]:empty')
          .waitFor({ state: "attached" });
      },
      // The browser's own lines: each change cut, and the read after it.
      { at, allowed: [1, 2, 3, 4].map(() => /ERR_FAILED/) }
    ));

  it("goes back to the role the camp last kept, when the list couldn't be read after it", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        await added(page, "pat@example.org");
        const pat = person(page, "pat@example.org");
        await pat.waitFor();
        const refused = card(page).locator('[data-id="refused"]:not(:empty)');
        await page.route("**/people", (route) => route.abort());
        await pat.locator("select").selectOption("admin");
        await refused.waitFor();
        await page.route("**/people/role", (route) => route.abort());
        const cut = page.waitForEvent("requestfailed", (request) =>
          request.url().endsWith("/people/role")
        );
        await pat.locator("select").selectOption("scheduler");
        await cut;
        await refused.waitFor();
        assert.equal(await pat.locator("select").inputValue(), "admin");
        await page.unroute("**/people");
        assert.equal(await roleKept(page, "pat@example.org"), "admin");
      },
      // The browser's own lines: the read after each change, and the second change.
      { at, allowed: [1, 2, 3].map(() => /ERR_FAILED/) }
    ));

  it("still offers Undo when its own try got no answer", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        await added(page, "jo@example.org");
        const jo = person(page, "jo@example.org");
        await jo.waitFor();
        await jo.locator('[data-id="remove"]').click();
        await jo.waitFor({ state: "detached" });
        await page.route("**/people/add", (route) => route.abort());
        const undo = card(page).locator('[data-id="undo"]');
        await undo.click();
        await card(page).locator('[data-id="refused"]:not(:empty)').waitFor();
        await page.unroute("**/people/add");
        await undo.click({ timeout: 5000 });
        await jo.waitFor();
        assert.equal(await roleKept(page, "jo@example.org"), "scheduler");
      },
      { at, allowed: [/ERR_FAILED/] }
    ));

  it("asks to sign in again when the sign-in has ended, then finishes", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        await rows(page).first().waitFor();
        // As Cloudflare Access answers an ended sign-in: sent to its own site.
        await page.route("**/people/add", (route) =>
          route.fulfill({
            status: 302,
            headers: { location: "https://camp.cloudflareaccess.com/login" }
          })
        );
        await added(page, "sam@example.org");
        const asked = page.locator("dialog.sign-in-again");
        await asked.waitFor();
        await page.unroute("**/people/add");
        await asked.locator("button").last().click();
        await person(page, "sam@example.org").waitFor();
        assert.equal(await roleKept(page, "sam@example.org"), "scheduler");
      },
      { at }
    ));

  it("asks again who is looking, when the first ask got no answer", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.route("**/me", (route) => route.abort());
        await atSettings(page);
        await page.locator("c-about").waitFor();
        await page.waitForTimeout(500);
        assert.equal(await card(page).count(), 0);
        await page.unroute("**/me");
        await comeBack(page);
        await rows(page).first().waitFor();
      },
      // Settings asks three times who is looking: for this card, for the camp file's, and for the email
      // beside Sign Out.
      { at, allowed: [/ERR_FAILED/, /ERR_FAILED/, /ERR_FAILED/] }
    ));

  it("has no controls on an admin's own row", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        const own = person(page, ADMIN);
        await own.waitFor();
        assert.equal(await own.locator("select, button").count(), 0);
        // The card is theirs to use all the same.
        await added(page, "ari@example.org");
        await person(page, "ari@example.org").locator("select").waitFor();
      },
      { at, start: signedInAs(ADMIN, "admin") }
    ));

  it("is not there for a scheduler", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        await page.locator("c-about").waitFor();
        await page.waitForTimeout(500);
        assert.equal(await card(page).count(), 0);
      },
      { at, start: signedInAs(SCHEDULER, "scheduler") }
    ));
});
