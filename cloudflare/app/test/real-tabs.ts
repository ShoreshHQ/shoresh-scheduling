/**
 * A real Chrome with real tabs, that can close one, open it again, put it to sleep, and be closed or crash and
 * open again with all it had: what only an extension, or the browser itself, may ask.
 */
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { BrowserContext, Page } from "playwright-core";
import { serveApp } from "../serve.ts";
import { withShelves, type WithShelves } from "./kept-in-tab.ts";

const { chromium } = createRequire(
  path.resolve(import.meta.dirname, "../../../package.json")
)("playwright-core") as typeof import("playwright-core");

/** What only an extension may ask of Chrome's tabs. */
declare const chrome: {
  tabs: {
    query: (all: object) => Promise<{ id: number; url: string }[]>;
    discard: (id: number) => Promise<unknown>;
    duplicate: (id: number) => Promise<unknown>;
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
export const PAST_A_MINUTE = 66_000;
export const MEDIUM = /\/try\/medium\/$/;
export const FIRST = /\/try\/$/;
export const SENTENCE = "The preview starts over after a day.";

export const up = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();

/** Renames the first bunk, and waits until it is saved. */
export async function rename(page: Page, name: string): Promise<void> {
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
export async function firstBunk(page: Page): Promise<string> {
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
export const isFresh = async (page: Page): Promise<void> => {
  assert.notEqual(await firstBunk(page), "Acorn Owls");
  assert.equal(await page.getByRole("alert").count(), 0);
};

const said = (page: Page): Promise<string> =>
  page.evaluate(() => document.body.innerText);
/** It is on the first page, with nothing kept in the tab. */
export async function isFirst(page: Page, isDay = false): Promise<void> {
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
/** The ids of the camps this tab keeps. */
export const kept = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    Object.keys(sessionStorage)
      .filter((one) => one.startsWith("app-kept "))
      .map(
        (one) =>
          (JSON.parse(sessionStorage.getItem(one) ?? "") as { id: string }).id
      )
  );

/** The ids that may be deleted, their page having been left. */
export const signed = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((one) => one.startsWith("app-left "))
      .map((one) => one.slice("app-left ".length))
      .sort()
  );

/** How many camps are on this computer. */
export async function camps(page: Page): Promise<number> {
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
/** One Chrome of its own, with a profile of its own. */
export class RealTabs {
  readonly #folder = mkdtempSync(path.join(os.tmpdir(), "tab-walk-"));
  readonly #server: Awaited<ReturnType<typeof serveApp>>;
  context!: BrowserContext;
  /** The extension's page. */
  tabs!: Page;

  private constructor(server: Awaited<ReturnType<typeof serveApp>>) {
    this.#server = server;
  }
  /** Does `walk` with one, and leaves nothing of it. */
  static async walked(walk: (real: RealTabs) => Promise<void>): Promise<void> {
    const real = new RealTabs(await serveApp(0));
    try {
      const extension = path.join(real.#folder, "tabs");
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
      await real.#start();
      await walk(real);
    } finally {
      await real.context.close();
      await real.#server.stop();
      rmSync(real.#folder, { recursive: true, force: true, maxRetries: 5 });
    }
  }

  async #start(args: string[] = []): Promise<void> {
    this.context = await chromium.launchPersistentContext(
      path.join(this.#folder, "profile"),
      {
        channel: "chrome",
        args: ["--enable-unsafe-extension-debugging", ...args],
        ignoreDefaultArgs: [
          "--disable-back-forward-cache",
          "--disable-extensions"
        ]
      }
    );
    this.context.setDefaultTimeout(20_000);
    const session = await this.context.browser()?.newBrowserCDPSession();
    // Not in Playwright's list of what a session takes.
    const send = session?.send.bind(session) as unknown as (
      what: string,
      asked: object
    ) => Promise<{ id: string }>;
    const { id } = await send("Extensions.loadUnpacked", {
      path: path.join(this.#folder, "tabs")
    });
    this.tabs = await this.context.newPage();
    await this.tabs.goto(`chrome-extension://${id}/tabs.html`);
  }

  url(camp: string): string {
    return `${this.#server.url}try/${camp}/`;
  }
  /** A tab of its own with this camp open. */
  async camp(name = "medium"): Promise<Page> {
    const page = await this.context.newPage();
    await page.goto(this.url(name));
    await up(page);
    return page;
  }
  /** The tab copied from this one, as the browser does it: with all its sessionStorage has. */
  async copyOf(page: Page): Promise<Page> {
    const [copy] = await Promise.all([
      this.context.waitForEvent("page"),
      page.evaluate(() => {
        window.open(location.href, "_blank", "opener");
      })
    ]);
    return copy;
  }

  /** Puts this tab to sleep, and gives what wakes it: its page is another then. */
  async sleeps(page: Page): Promise<() => Promise<Page>> {
    await page.evaluate(() => {
      history.replaceState(null, "", "#asleep");
    });
    const url = page.url();
    await this.tabs.bringToFront();
    const doing = (what: "discard" | "wake"): Promise<void> =>
      this.tabs.evaluate(
        async ([at, how]) => {
          const [tab] = (await chrome.tabs.query({})).filter(
            (one) => one.url === at
          );
          if (tab === undefined) {
            throw new Error(`no tab at ${at}`);
          }
          await (how === "wake"
            ? chrome.tabs.update(tab.id, { active: true })
            : chrome.tabs.discard(tab.id));
        },
        [url, what] as const
      );
    await doing("discard");
    return async () => {
      const others = this.context.pages().filter((one) => one !== page);
      await doing("wake");
      return this.pageAt(others);
    };
  }

  /** Duplicate Tab, of one that is asleep (`sleeps`). */
  async copyAsleep(url: string): Promise<Page> {
    const others = this.context.pages();
    await this.tabs.evaluate(async (at) => {
      const [tab] = (await chrome.tabs.query({})).filter(
        (one) => one.url === at
      );
      await chrome.tabs.duplicate(tab?.id ?? -1);
    }, `${url}#asleep`);
    return this.pageAt(others);
  }

  /** Opens the tab closed last at this camp again, as Reopen Closed Tab does. */
  async reopen(name: string): Promise<Page> {
    const others = this.context.pages();
    await this.tabs.evaluate(async (end) => {
      const closed = (await chrome.sessions.getRecentlyClosed()).find(
        ({ tab }) => tab?.url.endsWith(end)
      );
      await chrome.sessions.restore(closed?.tab?.sessionId ?? "");
    }, `/try/${name}/`);
    return this.pageAt(others);
  }

  /** Chrome is closed, or goes with no word to its pages, and after this long opens again with all it had. */
  async restarts(how: "closed" | "crashed", wait: number): Promise<void> {
    if (how === "closed") {
      await this.context.close();
    } else {
      const gone = new Promise((resolve) => {
        this.context.on("close", resolve);
      });
      const session = await this.context.browser()?.newBrowserCDPSession();
      session?.send("Browser.crash").catch(() => undefined);
      await gone;
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (how === "crashed") {
      // After a crash Chrome asks first, where no test can press: this is Restore pressed.
      const file = path.join(this.#folder, "profile/Default/Preferences");
      const said = readFileSync(file, "utf8");
      writeFileSync(
        file,
        said.replace('"exit_type":"Crashed"', '"exit_type":"Normal"')
      );
    }
    await this.#start(["--restore-last-session"]);
  }

  /** The page of the app Chrome made for a tab it woke, reopened or restored. */
  async pageAt(but: readonly Page[] = []): Promise<Page> {
    for (let n = 0; n < 100; n++) {
      const found = this.appPages().find((one) => !but.includes(one));
      if (found !== undefined) {
        return found;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("no such page");
  }
  readonly appPages = (): Page[] =>
    this.context.pages().filter((one) => one.url().includes("/try/"));
}
