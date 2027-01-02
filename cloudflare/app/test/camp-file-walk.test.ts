/**
 * Open Camp File on a camp's own site, walked in a real Chrome on the Worker on this computer: an admin
 * chooses a file saved before, is asked, saves the camp as it is now, and only then can replace it. A
 * scheduler has no camp file card at all. What the server refuses and what a file is checked for are
 * test/camp-file.test.ts's and test/who-may.test.ts's.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { Download, Page } from "playwright-core";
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

let server: LocalServer;

async function camp(): Promise<Served> {
  const recordsIn = mkdtempSync(path.join(tmpdir(), "camp-file-"));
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

const tables = () => localCamp(server, "camp");
async function seasonsKept(): Promise<number> {
  const [ran] = await tables().run({
    query: `SELECT "id" FROM "keptSeason"`,
    values: []
  });
  return ran?.rows.length ?? -1;
}

const card = (page: Page) => page.locator('[data-id="camp-file"]');
const pressed = (page: Page, id: string) =>
  card(page).locator(`[data-id="${id}"]`);

async function downloaded(page: Page, id: string) {
  const coming: Promise<Download> = page.waitForEvent("download");
  await pressed(page, id).click();
  const file = await coming;
  const text = readFileSync(await file.path(), "utf8");
  return {
    name: file.suggestedFilename(),
    text,
    held: JSON.parse(text) as { camp: { seasons: unknown[] } }
  };
}

const choose = (page: Page, text: string) =>
  card(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: "Maple Grove before.camp",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(text)
    });

const signedInAs =
  (email: string) =>
  async (page: Page): Promise<void> => {
    await page.setExtraHTTPHeaders({
      "cf-access-jwt-assertion": server.access.signIn(email)
    });
  };

/** Settings, on a camp with its name and one season, made if this walk is the first. */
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

describe("opening a camp file, walked", () => {
  const chrome = useChrome(camp);

  it("asks, saves the camp as it is first, and puts the file in its place", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        const status = card(page).getByRole("status");
        // An admin has the button, and nothing is asked or said before a file is chosen.
        await pressed(page, "open-file").waitFor();
        assert.ok(!(await pressed(page, "open-copy").isVisible()));
        assert.equal(await status.innerText(), "");
        const before = await downloaded(page, "save-file");
        assert.equal(before.held.camp.seasons.length, 1);
        // The season is lost.
        await tables().run(
          { query: `DELETE FROM "keptSeason"`, values: [] },
          {
            query: `UPDATE "keptCamp" SET "revision" = "revision" + 1`,
            values: []
          }
        );
        await page.reload();
        await menuGo(page, "learned");

        // A file that is cut off asks nothing.
        await choose(page, before.text.slice(0, -10));
        await card(page).getByRole("alert").getByText(/\w/).waitFor();
        assert.ok(!(await pressed(page, "open-copy").isVisible()));

        await choose(page, before.text);
        await pressed(page, "open-copy").waitFor();
        assert.match(await card(page).innerText(), /Maple Grove/);
        // The camp has no season now, so this is the file's: what would come back is said too.
        assert.match(await card(page).innerText(), /Summer 2026/);
        // The check is over, and no longer said to be going on.
        assert.equal(await status.innerText(), "");
        // Another file that is refused takes the question with it.
        await choose(page, before.text.slice(0, -10));
        await pressed(page, "open-copy").waitFor({ state: "hidden" });
        await choose(page, before.text);
        await pressed(page, "open-copy").waitFor();
        // Nothing can replace the camp before the copy.
        assert.ok(!(await pressed(page, "open-replace").isVisible()));
        await pressed(page, "open-cancel").click();
        await pressed(page, "open-copy").waitFor({ state: "hidden" });
        assert.equal(await seasonsKept(), 0);

        await choose(page, before.text);
        // A file chosen while the copy is being made is left alone: the question stays.
        await pressed(page, "open-copy").waitFor();
        const held = Promise.withResolvers<undefined>();
        await page.route("**/camp/read", async (route) => {
          await held.promise;
          await route.continue();
        });
        const reading = page.waitForRequest("**/camp/read");
        const copying = downloaded(page, "open-copy");
        await reading;
        await choose(page, before.text);
        const isStillAsked = await pressed(page, "open-copy").isVisible();
        held.resolve(undefined);
        const copy = await copying;
        await page.unroute("**/camp/read");
        assert.ok(isStillAsked);
        assert.equal(copy.held.camp.seasons.length, 0);
        await pressed(page, "open-replace").waitFor();
        assert.ok(!(await pressed(page, "open-copy").isVisible()));
        assert.equal(await seasonsKept(), 0);
        await picture(page, "camp-file-open-1280");
        await resize(page, NARROWEST);
        await pressed(page, "open-replace").scrollIntoViewIfNeeded();
        await picture(page, "camp-file-open-768");
        assert.ok(
          await card(page).evaluate((one) => one.scrollWidth <= one.clientWidth)
        );
        await resize(page, DESK);

        const loaded = page.waitForEvent("load");
        await pressed(page, "open-replace").click();
        await loaded;
        await menuGo(page, "learned");
        await card(page)
          .getByRole("status")
          .getByText(/Maple Grove before\.camp/)
          .waitFor();
        assert.equal(await seasonsKept(), 1);
        // A camp with a season is asked about by its name.
        await choose(page, before.text);
        await pressed(page, "open-copy").waitFor();
        assert.match(await card(page).innerText(), /Summer 2026/);
        await pressed(page, "open-cancel").click();
        // A scheduler signs in, in another tab, with the question still to come: no copy for them.
        await choose(page, before.text);
        await pressed(page, "open-copy").waitFor();
        let files = 0;
        page.on("download", () => (files += 1));
        await tables().run({
          query: `INSERT OR IGNORE INTO "person" ("email", "role") VALUES (?, ?)`,
          values: [SCHEDULER, "scheduler"]
        });
        await signedInAs(SCHEDULER)(page);
        await pressed(page, "open-copy").click();
        await card(page)
          .getByRole("alert")
          .getByText(/Only an admin/)
          .waitFor();
        assert.equal(files, 0);
        assert.ok(!(await pressed(page, "open-replace").isVisible()));
        await signedInAs(OWNER)(page);
        await menuGo(page, "roots");
        await page.getByText("Summer 2026").first().waitFor();
      },
      { at: "", start: signedInAs(OWNER) }
    ));

  const held = Promise.withResolvers<undefined>();
  it("has no card for a scheduler, not even while it is asked who they are", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        // Time for a card to be put in, which nothing announces.
        await page.waitForTimeout(600);
        assert.equal(await card(page).count(), 0);
        held.resolve(undefined);
        await page
          .locator('[data-id="signed-in"]')
          .getByText(SCHEDULER)
          .waitFor();
        await page.waitForTimeout(600);
        assert.equal(await card(page).count(), 0);
        await picture(page, "camp-file-scheduler-1280");
      },
      {
        at: "",
        start: async (page) => {
          await tables().run({
            query: `INSERT OR IGNORE INTO "person" ("email", "role") VALUES (?, ?)`,
            values: [SCHEDULER, "scheduler"]
          });
          await page.route("**/me", async (route) => {
            await held.promise;
            await route.continue();
          });
          await signedInAs(SCHEDULER)(page);
        }
      }
    ));

  it("comes to an admin, as People does, a few seconds after the camp couldn't say who they are", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await atSettings(page);
        await page.waitForTimeout(600);
        assert.equal(await card(page).count(), 0);
        await page.unroute("**/me");
        // Settings stays shown: the camp is asked again by itself.
        await pressed(page, "save-file").waitFor();
        await pressed(page, "open-file").waitFor();
        assert.match(await card(page).innerText(), /campers' names/);
        // Each card is put in when the camp has answered, and then they stand in this order.
        await page
          .locator(
            '[data-id="signed-in"] + [data-id="people"] + [data-id="camp-file"]'
          )
          .waitFor();
        await picture(page, "camp-file-admin-1280");
        // Asked again and not answered: an admin who has the card keeps it.
        await page.route("**/me", (route) => route.fulfill({ status: 503 }));
        const unanswered = page.waitForResponse("**/me");
        await menuGo(page, "roots");
        await menuGo(page, "learned");
        await unanswered;
        await page.waitForTimeout(600);
        assert.equal(await card(page).count(), 1);
      },
      {
        at: "",
        // The browser's own lines: the three on Settings that ask who is signed in, and later the two that
        // ask again at each showing.
        allowed: [/503/, /503/, /503/, /503/, /503/],
        start: async (page) => {
          await page.route("**/me", (route) => route.fulfill({ status: 503 }));
          await signedInAs(OWNER)(page);
        }
      }
    ));
});
