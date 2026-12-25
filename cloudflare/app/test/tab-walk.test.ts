/**
 * How long a preview camp lives (door/tab.ts), in a real Chrome with real tabs: through a reload, Back and
 * Forward, a copy and the browser's own sleep; not through its tab being closed, nor longer than a day.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { serveApp } from "../serve.ts";
import { focused, picture } from "./chrome.ts";
import { withShelves, type WithShelves } from "./kept-in-tab.ts";

const { chromium } = createRequire(
  path.resolve(import.meta.dirname, "../../../package.json")
)("playwright-core") as typeof import("playwright-core");

/** What only an extension may ask of Chrome's tabs. */
declare const chrome: {
  tabs: {
    query: (all: object) => Promise<{ id: number; url: string }[]>;
    discard: (id: number) => Promise<unknown>;
    update: (id: number, to: object) => Promise<unknown>;
    remove: (id: number) => Promise<unknown>;
  };
  sessions: {
    getRecentlyClosed: () => Promise<
      { tab?: { url: string; sessionId: string } }[]
    >;
    restore: (id: string) => Promise<unknown>;
  };
};
const PAST_A_MINUTE = 66_000;
const MEDIUM = /\/try\/medium\/$/;
const FIRST = /\/try\/$/;
const SENTENCE = "The preview starts over after a day.";

let server: Awaited<ReturnType<typeof serveApp>>;
let folder: string;
let context: BrowserContext;
/** The extension's page: it asks Chrome to close, reopen, or put a tab to sleep. */
let tabs: Page;

async function start(args: string[] = []): Promise<void> {
  context = await chromium.launchPersistentContext(
    path.join(folder, "profile"),
    {
      channel: "chrome",
      args: ["--enable-unsafe-extension-debugging", ...args],
      ignoreDefaultArgs: [
        "--disable-back-forward-cache",
        "--disable-extensions"
      ]
    }
  );
  context.setDefaultTimeout(20_000);
  const session = await context.browser()?.newBrowserCDPSession();
  // Not in Playwright's list of what a session takes.
  const send = session?.send.bind(session) as unknown as (
    what: string,
    asked: object
  ) => Promise<{ id: string }>;
  const { id } = await send("Extensions.loadUnpacked", {
    path: path.join(folder, "tabs")
  });
  tabs = await context.newPage();
  await tabs.goto(`chrome-extension://${id}/tabs.html`);
}

async function camp(name = "medium"): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${server.url}try/${name}/`);
  await up(page);
  return page;
}
const up = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();

/** Renames the first bunk, and waits until it is saved. */
async function rename(page: Page, name: string): Promise<void> {
  await page.locator('c-menu [data-screen="groups"]').click();
  const field = page
    .locator('[data-screen="groups"] lightning-input input')
    .first();
  await field.fill(name);
  await field.press("Enter");
  await page
    .locator('[data-id="saved"]:visible', { hasText: "Saved" })
    .first()
    .waitFor();
}
/** The first bunk, on the screen the tab was on or once it is opened. */
async function firstBunk(page: Page): Promise<string> {
  const field = page
    .locator('[data-screen="groups"] lightning-input input')
    .first();
  await page.locator('c-menu [data-screen="groups"]').waitFor();
  if (!(await field.isVisible())) {
    await page.locator('c-menu [data-screen="groups"]').click();
  }
  await field.waitFor();
  return field.inputValue();
}
const isFresh = async (page: Page): Promise<void> => {
  assert.notEqual(await firstBunk(page), "Acorn Owls");
  assert.equal(await page.getByRole("alert").count(), 0);
};

const said = (page: Page): Promise<string> =>
  page.evaluate(() => document.body.innerText);
/** It is on the first page, with nothing kept in the tab. */
async function isFirst(page: Page, isDay = false): Promise<void> {
  await page.waitForURL(FIRST);
  await page.getByRole("heading", { name: "Choose a Camp" }).waitFor();
  assert.deepEqual(
    await page.evaluate(() =>
      Object.keys(sessionStorage).filter((one) => one.startsWith("app-kept "))
    ),
    []
  );
  await page.locator("#day-over").waitFor({
    state: isDay ? "visible" : "detached"
  });
  assert.equal((await said(page)).includes(SENTENCE), isDay);
}
/** How many camps are on this computer. */
async function camps(page: Page): Promise<number> {
  await withShelves(page);
  return page.evaluate(async () => {
    const { opened } = (globalThis as unknown as WithShelves).shelves;
    const db = await opened();
    const asked = db.transaction("heads").objectStore("heads").count();
    const count = await new Promise<number>((resolve) => {
      asked.onsuccess = () => {
        resolve(asked.result);
      };
    });
    db.close();
    return count;
  });
}
/** Does this with the tab at `url`, which Chrome has whether or not its page is there. */
const withTab = (
  url: string,
  doing: "discard" | "remove" | "wake"
): Promise<void> =>
  tabs.evaluate(
    async ([at, what]) => {
      const [tab] = (await chrome.tabs.query({})).filter(
        (one) => one.url === at
      );
      if (tab === undefined) {
        throw new Error(`no tab at ${at}`);
      }
      if (what === "wake") {
        await chrome.tabs.update(tab.id, { active: true });
      } else {
        await chrome.tabs[what](tab.id);
      }
    },
    [url, doing] as const
  );
/** The page Chrome makes for a tab it wakes, reopens or restores. */
async function pageAt(url: RegExp, but: readonly Page[] = []): Promise<Page> {
  for (let n = 0; n < 100; n++) {
    const found = context
      .pages()
      .find((one) => url.test(one.url()) && !but.includes(one));
    if (found !== undefined) {
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no page at ${String(url)}`);
}

describe("how long a preview camp lives", () => {
  before(async () => {
    server = await serveApp(0);
  });
  after(() => server.stop());
  beforeEach(async () => {
    folder = mkdtempSync(path.join(os.tmpdir(), "tab-walk-"));
    const extension = path.join(folder, "tabs");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(extension);
    writeFileSync(
      path.join(extension, "manifest.json"),
      JSON.stringify({
        manifest_version: 3,
        name: "Tabs",
        version: "1",
        permissions: ["tabs", "sessions"]
      })
    );
    writeFileSync(path.join(extension, "tabs.html"), "<title>Tabs</title>");
    await start();
  });
  afterEach(async () => {
    await context.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });

  it("goes on through a reload, Back and Forward, the first page, and a copy of the tab", async () => {
    const page = await camp();
    await rename(page, "Acorn Owls");
    await page.reload();
    assert.equal(await firstBunk(page), "Acorn Owls");
    const back = (): Promise<void> =>
      page.evaluate(() => {
        history.back();
      });
    // By way of the first page, where another camp is opened.
    await page.getByRole("link", { name: "All Camps" }).click();
    await page.getByRole("link", { name: /Small Camp/ }).click();
    await up(page);
    await back();
    await page.waitForURL(FIRST);
    await back();
    await page.waitForURL(MEDIUM);
    assert.equal(await firstBunk(page), "Acorn Owls");
    // By way of another site.
    await page.goto("data:text/html,elsewhere");
    await back();
    await page.waitForURL(MEDIUM);
    assert.equal(await firstBunk(page), "Acorn Owls");
    const [copy] = await Promise.all([
      context.waitForEvent("page"),
      page.evaluate(() => {
        window.open(location.href, "_blank", "opener");
      })
    ]);
    assert.equal(await firstBunk(copy), "Acorn Owls");
    // A new visit, in a tab of its own, has none of it.
    await isFresh(await camp());
  });

  it("after more than a minute: a sleeping tab goes on, and so does one left on the first page; closed, or with the browser itself closed, it starts over", async () => {
    const asleep = await camp();
    await rename(asleep, "Acorn Owls");
    const first = await camp();
    await rename(first, "Acorn Owls");
    await first.getByRole("link", { name: "All Camps" }).click();
    await first.waitForURL(FIRST);
    const closed = await camp("small");
    await rename(closed, "Acorn Owls");
    // Only the sleeping one is at this address of its own.
    await asleep.evaluate(() => {
      history.replaceState(null, "", "#asleep");
    });
    await closed.close();
    await tabs.bringToFront();
    await withTab(`${server.url}try/medium/#asleep`, "discard");
    const open = await camp("blank").catch(() => context.newPage());
    await tabs.waitForTimeout(PAST_A_MINUTE);

    await withTab(`${server.url}try/medium/#asleep`, "wake");
    const woken = await pageAt(/#asleep$/);
    assert.equal(await firstBunk(woken), "Acorn Owls");
    assert.equal(
      await woken.evaluate(
        () => (document as { wasDiscarded?: boolean }).wasDiscarded
      ),
      true
    );
    await first.getByRole("link", { name: /Medium Camp/ }).click();
    assert.equal(await firstBunk(first), "Acorn Owls");

    const known = context.pages();
    await tabs.evaluate(async () => {
      const closedTab = (await chrome.sessions.getRecentlyClosed()).find(
        ({ tab }) => tab?.url.endsWith("/try/small/")
      );
      await chrome.sessions.restore(closedTab?.tab?.sessionId ?? "");
    });
    const reopened = await pageAt(/\/try\//, known);
    await isFirst(reopened);
    await reopened.getByRole("link", { name: /Small Camp/ }).click();
    await isFresh(reopened);
    await open.close();

    // The whole browser is closed, and opened again with all it had.
    await context.close();
    await new Promise((resolve) => setTimeout(resolve, PAST_A_MINUTE));
    await start(["--restore-last-session"]);
    for (let n = 0; n < 50; n++) {
      await tabs.waitForTimeout(200);
      const left = context.pages().filter((one) => one.url().includes("/try/"));
      if (
        left.length >= 3 &&
        left.every((one) => one.url().endsWith("/try/"))
      ) {
        break;
      }
    }
    const restored = context
      .pages()
      .filter((one) => one.url().includes("/try/"));
    assert.ok(restored.length >= 3, String(restored.length));
    for (const one of restored) {
      await one.bringToFront();
      await isFirst(one);
    }
    // And none of it is on the disk, once a page of the app has looked: at once, and each minute.
    const [one] = restored;
    assert.ok(one);
    for (let n = 0; (await camps(one)) > 0; n++) {
      assert.ok(n < 80, "it was never deleted");
      await one.waitForTimeout(1_000);
    }
  });

  /** Chrome goes, with no word to its pages, and is opened again with all it had. */
  async function crash(wait: number): Promise<Page> {
    const gone = new Promise((resolve) => {
      context.on("close", resolve);
    });
    const session = await context.browser()?.newBrowserCDPSession();
    session?.send("Browser.crash").catch(() => undefined);
    await gone;
    await new Promise((resolve) => setTimeout(resolve, wait));
    await start(["--restore-last-session"]);
    const page = await pageAt(/\/try\//);
    await page.bringToFront();
    return page;
  }

  it("goes on after a crash when it is back within the minute, and starts over later", async () => {
    const page = await camp();
    await rename(page, "Acorn Owls");
    // Chrome writes what a tab keeps to its disk every few seconds.
    await page.waitForTimeout(12_000);
    const back = await crash(0);
    assert.equal(await firstBunk(back), "Acorn Owls");
    await back.waitForTimeout(12_000);
    await isFirst(await crash(PAST_A_MINUTE));
  });

  /** From now on this tab's clock is this many hours on, through a reload too. */
  async function later(page: Page, hours: number): Promise<void> {
    const turn = (ms: number): void => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + ms;
      const { timeOrigin } = performance;
      Object.defineProperty(performance, "timeOrigin", {
        configurable: true,
        value: timeOrigin + ms
      });
    };
    const ms = hours * 3_600_000;
    await page.addInitScript(turn, ms);
    await page.evaluate(turn, ms);
  }
  const comesBackToIt = (page: Page): Promise<void> =>
    page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

  it("starts over a day after it was chosen, however much it is used, and says so once", async () => {
    const page = await camp();
    await rename(page, "Acorn Owls");
    // A minute to go: nothing happens, whatever is done.
    await later(page, 24 - 1 / 60);
    await comesBackToIt(page);
    await rename(page, "Oak Owls");
    await page.reload();
    assert.equal(await firstBunk(page), "Oak Owls");
    // A copy has the first one's day, not one of its own.
    const [copy] = await Promise.all([
      context.waitForEvent("page"),
      page.evaluate(() => {
        window.open(location.href, "_blank", "opener");
      })
    ]);
    assert.equal(await firstBunk(copy), "Oak Owls");
    await later(copy, 24);
    await comesBackToIt(copy);
    await isFirst(copy, true);
    // Up: the next save goes to the first page, which says why.
    await later(page, 2 / 60);
    const field = page
      .locator('[data-screen="groups"] lightning-input input')
      .first();
    await field.fill("Too Late");
    await field.press("Enter");
    await isFirst(page, true);
    assert.match(await focused(page), /^H1 .*Choose a Camp/);
    assert.equal(
      await page.locator("h1").evaluate((el) => {
        const id = el.getAttribute("aria-describedby") ?? "";
        return document.getElementById(id)?.textContent;
      }),
      SENTENCE
    );
    await picture(page, "room-day-over");
    await page.reload();
    await isFirst(page);
    await page.getByRole("link", { name: /Medium Camp/ }).click();
    await up(page);
    assert.notEqual(await firstBunk(page), "Oak Owls");
  });

  it("starts over at a reload just after the day, in a tab that slept through it, and in one left on another camp", async () => {
    const page = await camp();
    await rename(page, "Acorn Owls");
    await later(page, 24);
    await page.reload();
    await isFirst(page, true);

    const asleep = await camp();
    await rename(asleep, "Acorn Owls");
    await asleep.evaluate(() => {
      history.replaceState(null, "", "#asleep");
      // As if it fell asleep a day ago: nothing says it was here since.
      Storage.prototype.setItem = () => undefined;
      sessionStorage["app-here"] = String(Date.now() - 25 * 3_600_000);
    });
    await tabs.bringToFront();
    const known = context.pages().filter((one) => one !== asleep);
    await withTab(`${server.url}try/medium/#asleep`, "discard");
    await withTab(`${server.url}try/medium/#asleep`, "wake");
    await isFirst(await pageAt(/\/try\//, known), true);
  });

  it("takes a clock set back for no time gone by", async () => {
    const page = await camp();
    await rename(page, "Acorn Owls");
    await later(page, -48);
    await comesBackToIt(page);
    await rename(page, "Oak Owls");
    await page.reload();
    assert.equal(await firstBunk(page), "Oak Owls");
  });
});
