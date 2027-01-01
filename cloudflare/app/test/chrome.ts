/** A real Chrome for the app's tests, over what app/build.ts made, with the page's own policy. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before } from "node:test";
import type { Browser, Page } from "playwright-core";
import { BUILT_FOR_WALKS } from "../build.ts";
import { serveApp } from "../serve.ts";
import { keepsTheWordingRule } from "./wording-check.ts";

const { chromium } = createRequire(
  path.resolve(import.meta.dirname, "../../../package.json")
)("playwright-core") as typeof import("playwright-core");

/** No step waits longer: a page that hangs fails its test, by name. */
const LONGEST_STEP = 20_000;

/**
 * Desktop only, no phones (Greg, 2026-11-10, 2026-12-30); 768 is the narrowest. A walk's window is one
 * of these widths, and has no touch: anything else does not compile (`npm run types`). A new width goes
 * in this list only at 768 or more. The lint rules refuse a window set any other way.
 */
export interface WalkWidths {
  768: true;
  800: true;
  850: true;
  900: true;
  1024: true;
  1100: true;
  1180: true;
  1200: true;
  1280: true;
  1440: true;
  1920: true;
  2560: true;
}
export type Width = keyof WalkWidths;

export interface Size {
  readonly width: Width;
  readonly height: number;
}

/** The narrowest window there is. */
export const NARROWEST: Size = { width: 768, height: 1024 };

/** A width a walk works out as it goes, refused under 768. */
export function worked(width: number): Width {
  assert.ok(width >= 768, `${String(width)} wide: 768 is the narrowest`);
  return width as Width;
}

/** The only way a walk changes its window's size. */
export const resize = (page: Page, { width, height }: Size): Promise<void> =>
  page.setViewportSize({ width, height });

export interface Chrome {
  /**
   * Opens the page and does `walk`. Anything the browser complains of on the way, a refusal by the
   * page's policy too, fails it, but for exactly what `allowed` lists, in order. `start` is done before the
   * page is asked for, and then nobody waits for it to finish loading; `url` is where all of it is.
   */
  readonly walked: (
    size: Size,
    walk: (page: Page) => Promise<void>,
    but?: {
      readonly allowed?: readonly (string | RegExp)[];
      readonly start?: (page: Page, url: string) => Promise<unknown>;
      /** The address opened: the medium camp's, unless said. */
      readonly at?: string;
      /** Words the camp chose in place of Shoresh's terms: names made of them stay outside the wording rule. */
      readonly campWords?: readonly string[];
    }
  ) => Promise<void>;
  readonly stop: () => Promise<void>;
}

/** What gives a walk its pages: an address, and how to stop it. */
export interface Served {
  readonly url: string;
  readonly stop: () => unknown;
}

/**
 * `folder`: something else than the app with the test camps given out, at its own top; or a server
 * of the walk's own to start.
 */
export async function startChrome(
  folder?: string | (() => Promise<Served>),
  /** Why this page's words are not the app's (a page made to show a stand-in), when they are not. */
  wordingNotChecked?: string
): Promise<Chrome> {
  const server: Served =
    typeof folder === "function"
      ? await folder()
      : await serveApp(0, folder ?? BUILT_FOR_WALKS);
  let browser: Browser;
  try {
    browser = await chromium.launch({ channel: "chrome", timeout: 30_000 });
  } catch (error) {
    await server.stop();
    throw error;
  }
  return {
    async walked(
      { width, height },
      walk,
      {
        allowed = [],
        start,
        at = folder === undefined ? "try/medium/" : "",
        campWords = []
      } = {}
    ) {
      const context = await browser.newContext({
        viewport: { width, height }
      });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(LONGEST_STEP);
        if (SLOWER > 1) {
          const session = await context.newCDPSession(page);
          await session.send("Emulation.setCPUThrottlingRate", {
            rate: SLOWER
          });
        }
        // What is typed into a field is the camp's own words: kept, so a name made of it is not judged.
        await page.addInitScript(() => {
          const typed = new Set<string>();
          (window as unknown as { __typed: Set<string> }).__typed = typed;
          const grab = (event: Event): void => {
            const at = event.composedPath()[0];
            if (
              at instanceof HTMLInputElement ||
              at instanceof HTMLTextAreaElement
            ) {
              typed.add(at.value.trim());
            }
          };
          addEventListener("input", grab, true);
          addEventListener("change", grab, true);
        });
        const complaints: string[] = [];
        page.on("console", (said) => {
          if (["error", "warning"].includes(said.type())) {
            complaints.push(said.text());
          }
        });
        page.on("pageerror", (error) => complaints.push(error.message));
        await start?.(page, server.url);
        await page.goto(server.url + at, {
          waitUntil: start === undefined ? "load" : "commit"
        });
        await walk(page);
        // Every heading, button, tab and menu item shown at the end keeps the one wording rule.
        assert.deepEqual(
          wordingNotChecked === undefined
            ? await keepsTheWordingRule(page, campWords)
            : [],
          [],
          "a heading, button, tab or menu item breaks the wording rule (scripts/wording-rule.js)"
        );
        assert.ok(
          complaints.length === allowed.length &&
            allowed.every((words, i) => {
              const said = complaints[i] ?? "";
              return typeof words === "string"
                ? words === said
                : words.test(said);
            }),
          `the browser complained: ${JSON.stringify(complaints)}`
        );
      } catch (error) {
        // What the screen showed when it stopped, which its error alone doesn't say.
        for (const [n, page] of context.pages().entries()) {
          const name = `stopped-${String(width)}-${String(Date.now())}-${String(n)}`;
          await picture(page, name).catch(() => undefined);
        }
        throw error;
      } finally {
        await context.close();
      }
    },
    async stop() {
      // Chrome first, and it waits for it to end: then nothing asks the server for anything.
      await browser.close();
      await server.stop();
    }
  };
}

/**
 * For a `describe`: starts Chrome before its tests and stops it after them, whether they passed or not,
 * and gives back the Chrome the tests walk with (the arguments are `startChrome`'s).
 */
export function useChrome(...args: Parameters<typeof startChrome>): Chrome {
  let started: Chrome | undefined;
  const running = (): Chrome => {
    assert.ok(started, "Chrome is not started: only a test or a hook may ask");
    return started;
  };
  before(async () => {
    started = await startChrome(...args);
  });
  after(async () => {
    await started?.stop();
  });
  return {
    walked: (...walk) => running().walked(...walk),
    stop: () => running().stop()
  };
}

/** `CPU_SLOWDOWN=4`: every walk's Chrome runs that many times slower, to find what only a slow machine shows. */
const SLOWER = Number(process.env["CPU_SLOWDOWN"] ?? 1);

const PICTURES = process.env["PICTURES"];
/** Kept only when asked: `PICTURES=<folder> npm run app:test`. */
export async function picture(page: Page, name: string): Promise<void> {
  if (PICTURES !== undefined) {
    mkdirSync(PICTURES, { recursive: true });
    await page.screenshot({ path: path.join(PICTURES, `${name}.png`) });
  }
}

/** The words of what the cursor is on, looking inside components. */
export const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) {
      at = at.shadowRoot.activeElement;
    }
    return at === null || at === document.body
      ? ""
      : `${at.tagName} ${at.getAttribute("aria-label") ?? ""} ${at.textContent} ${at instanceof HTMLInputElement ? at.value : ""}`
          .replace(/\s+/g, " ")
          .trim();
  });
