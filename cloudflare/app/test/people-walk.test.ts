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

        // Refused: the words are the camp's site's own, what was typed is kept.
        await added(page, "lee@example.org");
        const refused = card(page).locator('[data-id="refused"]:not(:empty)');
        await refused.waitFor();
        assert.equal(
          await card(page).locator('[data-id="email"]').inputValue(),
          "lee@example.org"
        );
        assert.equal(await rows(page).count(), 3);
      },
      {
        at,
        // The browser's own line for the one refusal above.
        allowed: [/409/]
      }
    ));

  it("is not there for a scheduler", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const name = page.locator('[data-id="camp-name"] input');
        await name.or(page.locator("c-roots")).first().waitFor();
        if (await name.isVisible()) {
          await campNamed(page);
        }
        await menuGo(page, "learned");
        await page.locator("c-about").waitFor();
        await page.waitForTimeout(500);
        assert.equal(await card(page).count(), 0);
      },
      {
        at,
        start: async (page) => {
          await localCamp(server, "camp").run({
            query: `INSERT OR IGNORE INTO "person" ("email", "role") VALUES (?, 'scheduler')`,
            values: [SCHEDULER]
          });
          await page.setExtraHTTPHeaders({
            "cf-access-jwt-assertion": server.access.signIn(SCHEDULER)
          });
        }
      }
    ));
});
