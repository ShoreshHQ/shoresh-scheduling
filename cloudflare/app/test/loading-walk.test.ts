/**
 * Something is always seen to be happening while a camp opens, walked in a real Chrome: the page's
 * outline and its bar, a slow line, and a file that failed.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { focused, picture, resize, useChrome } from "./chrome.ts";
import { NOT_OPENED, SLOW } from "../page/opening-words.ts";
import {
  DESK,
  WIDTHS,
  held,
  slowedTo,
  notesTheFirstPaint,
  outlineIsThePage,
  opening,
  outline
} from "./loading-steps.ts";

const heading = (page: Page) => opening(page).locator('[data-part="title"]');
const how = (page: Page) => opening(page).locator('[data-part="how"]');

/** What the bar has said it holds, each time it said something new. */
async function notesTheBar(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const said: number[] = [];
    Object.assign(window, { barSaid: said });
    const look = (): void => {
      const width = Number.parseFloat(
        document
          .querySelector('#opening-bar [data-part="filled"]')
          ?.getAttribute("width") ?? ""
      );
      if (Number.isFinite(width) && width !== said.at(-1)) {
        said.push(width);
      }
      requestAnimationFrame(look);
    };
    look();
  });
}

describe("a camp opening, walked", () => {
  const chrome = useChrome();

  for (const size of WIDTHS) {
    const width = String(size.width);
    it(`shows the page in outline and fills its bar as its files arrive: ${width}`, () => {
      const camp = held();
      return chrome.walked(
        size,
        async (page) => {
          await heading(page).getByText("Opening Medium Camp").waitFor();
          // The styles and the app have come, two of three, and the camp's file hasn't.
          await page
            .locator('#opening-bar [data-part="filled"][width="67%"]')
            .waitFor({ state: "attached" });
          await outline(page).waitFor();
          const filled = await page
            .locator('#opening-bar [data-part="filled"]')
            .boundingBox();
          assert.ok(filled);
          assert.equal(filled.x, 0);
          assert.ok(Math.abs(filled.width - size.width * 0.67) < 2);
          await page.waitForTimeout(600);
          await picture(page, `loading-opening-halfway-${width}`);
          camp.letGo();
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          assert.equal(await opening(page).count(), 0);
          // The keyboard is on the screen's heading, not lost with the outline.
          await page.waitForFunction(
            () => document.activeElement !== document.body
          );
          assert.match(await focused(page), /Roots/);
          await picture(page, `loading-after-outline-${width}`);
        },
        { start: (page) => page.route("**/camps/medium.json", camp.route) }
      );
    });

    it(`draws the outline where the preview's page first puts things: ${width}`, () => {
      const app = held();
      return chrome.walked(
        size,
        async (page) => {
          await outlineIsThePage(page, app.letGo);
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          assert.equal(
            await page.locator('#opening-bar [data-part="filled"]').count(),
            0
          );
        },
        {
          start: async (page) => {
            await notesTheFirstPaint(page);
            await page.route("**/app.js", app.route);
          }
        }
      );
    });

    it(`says a quiet line is slow, and still tries: ${width}`, () => {
      const app = held();
      return chrome.walked(
        size,
        async (page) => {
          await how(page).getByText(SLOW).waitFor({ timeout: 25_000 });
          await opening(page).getByRole("link", { name: "Reload" }).waitFor();
          await heading(page).getByText("Opening Medium Camp").waitFor();
          await picture(page, `loading-slow-connection-${width}`);
          app.letGo();
          await page.locator('c-roots [data-card="weeks"]').waitFor();
        },
        { start: (page) => page.route("**/app.js", app.route) }
      );
    });

    it(`says it didn't open once a file has failed, with no outline left: ${width}`, () =>
      chrome.walked(
        size,
        async (page) => {
          await heading(page).getByText(NOT_OPENED).waitFor();
          await opening(page).getByRole("link", { name: "Reload" }).waitFor();
          await outline(page).waitFor({ state: "hidden" });
          await picture(page, `loading-did-not-open-${width}`);
        },
        {
          allowed: [/Failed to load resource/],
          start: (page) => page.route("**/app.js", (route) => route.abort())
        }
      ));
  }

  it("on a slowed line, fills its bar only forward as the files really arrive", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor({
          timeout: 60_000
        });
        const said = await page.evaluate(
          () => (window as unknown as { barSaid: number[] }).barSaid
        );
        assert.ok(
          said.filter((one) => one > 0 && one < 100).length > 0,
          String(said)
        );
        assert.deepEqual(
          said,
          [...said].sort((a, b) => a - b)
        );
      },
      {
        start: async (page) => {
          await notesTheBar(page);
          await slowedTo(page, { down: 400_000, up: 400_000 });
        }
      }
    ));

  it("says JavaScript is needed where it is in sight, when it is off", () =>
    chrome.walked(
      DESK,
      async (page) => {
        const bare = await page
          .context()
          .browser()
          ?.newContext({ javaScriptEnabled: false });
        assert.ok(bare);
        try {
          const off = await bare.newPage();
          await resize(off, DESK);
          await off.goto(page.url());
          const said = await off.locator("noscript").boundingBox();
          assert.ok(
            said && said.y + said.height <= DESK.height,
            JSON.stringify(said)
          );
        } finally {
          await bare.close();
        }
        await page.locator('c-roots [data-card="weeks"]').waitFor();
      },
      {}
    ));

  it("shows nothing of the outline at first, so a quick opening doesn't flash", () => {
    const app = held();
    return chrome.walked(
      DESK,
      async (page) => {
        const seen = (): Promise<string> =>
          outline(page).evaluate((one) => getComputedStyle(one).opacity);
        await outline(page).waitFor({ state: "attached" });
        assert.equal(await seen(), "0");
        await page.waitForTimeout(800);
        assert.equal(await seen(), "1");
        app.letGo();
        await page.locator('c-roots [data-card="weeks"]').waitFor();
      },
      { start: (page) => page.route("**/app.js", app.route) }
    );
  });

  it("leaves no animation running once the camp is open", () => {
    const app = held();
    return chrome.walked(
      DESK,
      async (page) => {
        const states = (): Promise<string[]> =>
          page.evaluate(() =>
            (window as unknown as { started: Animation[] }).started.map(
              (one) => one.playState
            )
          );
        await opening(page).waitFor();
        await page.waitForTimeout(500);
        assert.ok((await states()).includes("running"));
        app.letGo();
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        // Also those on a piece that has gone, which the document no longer lists.
        assert.deepEqual(
          (await states()).filter((one) => one === "running"),
          []
        );
      },
      {
        start: async (page) => {
          await page.addInitScript(() => {
            const started: Animation[] = [];
            Object.assign(window, { started });
            const animate = Reflect.get<Element, "animate">(
              Element.prototype,
              "animate"
            );
            Element.prototype.animate = function (
              this: Element,
              ...said: Parameters<Element["animate"]>
            ) {
              const one = animate.apply(this, said);
              started.push(one);
              return one;
            };
          });
          // None of its files comes yet, so the bar is still moving.
          await page.route(/\/(app\.js|app\.css|medium\.json)$/, app.route);
        }
      }
    );
  });

  it("keeps still for someone who asked for less motion, claiming no amount", () => {
    const app = held();
    return chrome.walked(
      DESK,
      async (page) => {
        await opening(page).waitFor();
        await page.waitForTimeout(500);
        assert.equal(
          await page.evaluate(() => document.getAnimations().length),
          0
        );
        app.letGo();
        await page.locator('c-roots [data-card="weeks"]').waitFor();
      },
      {
        start: async (page) => {
          await page.emulateMedia({ reducedMotion: "reduce" });
          await page.route("**/app.js", app.route);
        }
      }
    );
  });
});
