/**
 * A real Chrome with real tabs, that can close one, open it again, put it to sleep, and be closed or crash and
 * open again with all it had: what only an extension, or the browser itself, may ask.
 */
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Writable } from "node:stream";
import type { BrowserContext, Page } from "playwright-core";
import { CHROMES } from "../../local/browser.ts";
import {
  deleteFolder,
  startProgram,
  temporaryFolder,
  type Program
} from "../../local/program.ts";
import { BUILT_FOR_WALKS } from "../build.ts";
import { serveApp } from "../serve.ts";
import { withShelves, type WithShelves } from "./kept-in-tab.ts";

const { chromium } = createRequire(
  path.resolve(import.meta.dirname, "../../../package.json")
)("playwright-core") as typeof import("playwright-core");

/** What only an extension may ask of Chrome's tabs. */
declare const chrome: {
  tabs: {
    query: (
      all: object
    ) => Promise<{ id: number; url: string; discarded: boolean }[]>;
    discard: (id: number) => Promise<unknown>;
    duplicate: (id: number) => Promise<unknown>;
    reload: (id: number) => Promise<unknown>;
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
export const MEDIUM = /\/try\/medium\/$/;
export const FIRST = /\/try\/$/;
export const SENTENCE =
  "Use fictional data only. The preview starts over after a day.";

/** Sent to a page: its clock is this many hours on. */
export const turn = (hours: number): void => {
  const now = Date.now.bind(Date);
  Date.now = () => now() + hours * 3_600_000;
};
export const up = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();

/** Renames the first bunk, and waits until it is saved. */
export async function rename(page: Page, name: string): Promise<void> {
  await page.bringToFront();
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
  await page.bringToFront();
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
  await page.bringToFront();
  await page.waitForURL(FIRST);
  await page.getByRole("heading", { name: "Choose a Camp" }).waitFor();
  assert.deepEqual(
    await page.evaluate(() =>
      Object.keys(sessionStorage).filter((one) => one.startsWith("app-kept "))
    ),
    []
  );
  await page.locator("body[data-day-over]").waitFor({
    state: isDay ? "attached" : "detached"
  });
  // Said to everyone, once: a visitor whose day is up lands on the same page and isn't told twice.
  const words = await said(page);
  assert.equal(words.split(SENTENCE).length - 1, 1);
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

/** The ids of the camps on this computer. */
export async function camps(page: Page): Promise<string[]> {
  await withShelves(page);
  return page.evaluate(async () => {
    const { opened } = (globalThis as unknown as WithShelves).shelves;
    const db = await opened();
    const asked = db.transaction("heads").objectStore("heads").getAllKeys();
    const ids = await new Promise<string[]>((resolve) => {
      asked.onsuccess = () => {
        resolve(asked.result as string[]);
      };
    });
    db.close();
    return ids;
  });
}
/** One Chrome of its own, with a profile of its own. */
export class RealTabs {
  readonly #folder = temporaryFolder("real-tabs");
  readonly #server: Awaited<ReturnType<typeof serveApp>>;
  #program!: Program;
  context!: BrowserContext;
  /** The extension's page. */
  tabs!: Page;

  private constructor(server: Awaited<ReturnType<typeof serveApp>>) {
    this.#server = server;
  }
  /** Does `walk` with one, and leaves nothing of it. */
  static async walked(walk: (real: RealTabs) => Promise<void>): Promise<void> {
    const real = new RealTabs(await serveApp(0, BUILT_FOR_WALKS));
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
      await real.#program.stop();
      await real.#server.stop();
      deleteFolder(real.#folder);
    }
  }

  /**
   * Started here and not by Playwright, which tells every page it is in front: what a page is told as it is
   * put to sleep, or closed, is what these walks are about.
   */
  async #start(args: readonly string[] = []): Promise<void> {
    const profile = path.join(this.#folder, "profile");
    const said = path.join(profile, "DevToolsActivePort");
    rmSync(said, { force: true });
    const chrome = CHROMES.find((one) => one !== undefined && existsSync(one));
    assert.ok(chrome, "no Chrome here");
    this.#program = startProgram(
      chrome,
      [
        "--headless=new",
        "--window-size=1280,900",
        "--remote-debugging-port=0",
        // Only over this may an extension be loaded.
        "--remote-debugging-pipe",
        "--enable-unsafe-extension-debugging",
        `--user-data-dir=${profile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-sync",
        "--password-store=basic",
        "--use-mock-keychain",
        ...args
      ],
      { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] },
      "SIGKILL"
    );
    const [, , , asks, answers] = this.#program.child.stdio;
    const loaded = new Promise<string>((resolve, reject) => {
      let all = "";
      answers?.on("data", (part: Buffer) => {
        all += part.toString();
        const [first, rest] = all.split("\0");
        if (rest !== undefined) {
          const { result } = JSON.parse(first ?? "") as {
            result?: { id: string };
          };
          if (result === undefined) {
            reject(new Error(first));
          } else {
            resolve(result.id);
          }
        }
      });
      void this.#program.ended.then(() => {
        reject(new Error("Chrome ended"));
      });
    });
    (asks as Writable).write(
      `${JSON.stringify({
        id: 1,
        method: "Extensions.loadUnpacked",
        params: { path: path.join(this.#folder, "tabs") }
      })}\0`
    );
    const id = await loaded;
    for (
      let n = 0;
      !existsSync(said) || readFileSync(said, "utf8") === "";
      n++
    ) {
      assert.ok(n < 600, "Chrome says no port");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const [port] = readFileSync(said, "utf8").split("\n");
    if (args.length > 0) {
      // The tabs it brings back go to the first page meanwhile: one just on its way isn't seen by who connects.
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
    const browser = await chromium.connectOverCDP(
      `http://127.0.0.1:${String(port)}`,
      { noDefaults: true }
    );
    const [context] = browser.contexts();
    assert.ok(context);
    this.context = context;
    this.context.setDefaultTimeout(20_000);
    this.tabs = await this.context.newPage();
    await this.tabs.goto(`chrome-extension://${id}/tabs.html`);
  }

  url(camp: string): string {
    return `${this.#server.url}try/${camp}/`;
  }
  /** A tab of its own with this camp open, chosen this many hours ago: only this page's clock is still there. */
  async camp(name = "medium", ago = 0): Promise<Page> {
    const page = await this.context.newPage();
    await page.addInitScript(turn, -ago);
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
          if (how === "discard") {
            await chrome.tabs.discard(tab.id);
            return;
          }
          await chrome.tabs.update(tab.id, { active: true });
          await new Promise((resolve) => setTimeout(resolve, 500));
          const [now] = (await chrome.tabs.query({})).filter(
            ({ id }) => id === tab.id
          );
          if (now?.discarded === true) {
            // With no screen, Chrome may leave it asleep in front once a copy had a window of its own.
            await chrome.tabs.reload(tab.id);
          }
        },
        [url, what] as const
      );
    const others = this.context.pages().filter((one) => one !== page);
    await doing("discard");
    return async () => {
      // Another first: the one in front closed may have left it in front, still asleep.
      await this.tabs.bringToFront();
      // A copy made meanwhile isn't it.
      const now = this.appPages();
      await doing("wake");
      return this.pageAt([...others, ...now]);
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

  /** Chrome is closed, or goes with no word to its pages, and opens again with all it had. */
  async restarts(how: "closed" | "crashed"): Promise<void> {
    const session = await this.context.browser()?.newBrowserCDPSession();
    session
      ?.send(how === "closed" ? "Browser.close" : "Browser.crash")
      .catch(() => undefined);
    await this.#program.ended;
    await this.#program.stop();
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
    const tabs = await this.tabs.evaluate(() => chrome.tabs.query({}));
    const pages = this.context.pages().map((one) => one.url());
    throw new Error(`no such page: ${JSON.stringify({ tabs, pages })}`);
  }
  readonly appPages = (): Page[] =>
    this.context.pages().filter((one) => one.url().includes("/try/"));
}
