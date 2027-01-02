/**
 * Seats and choices still coming, walked on a camp's own site: only their place waits, it keeps its
 * room, and one that can't be read says so, with a way to try again.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Route } from "playwright-core";
import { summer, wholeSave } from "../../bench/big-camp.ts";
import { atTheSet } from "../../bench/lines.ts";
import { localCamp } from "../../local/camp.ts";
import { focused, picture, resize, useChrome } from "./chrome.ts";
import { menuGo } from "./menu-go.ts";
import {
  DESK,
  WIDTHS,
  held,
  ownCamp,
  signedIn,
  server,
  notesTheFirstPaint,
  outlineIsThePage
} from "./loading-steps.ts";

/** A made-up summer with seats assigned, saved to the camp before the page opens. */
async function withSeats(): Promise<void> {
  const one = atTheSet(summer(1));
  const camp = { id: "camp", name: "Maple Grove" };
  const named = {
    format: 1,
    kind: "campNamed",
    id: "camp",
    bundle: null,
    row: camp
  };
  const reply = await localCamp(server, "camp").send(
    `${server.url}/camp/save`,
    {
      method: "POST",
      body: JSON.stringify(
        wholeSave(0, {
          ...one,
          finalized: [...one.finalized, named as (typeof one.finalized)[number]]
        })
      )
    }
  );
  const said = await reply.text();
  assert.match(said, /"revision"/);
}

const isOfARun = (route: Route): boolean =>
  (route.request().postData() ?? "").includes('"run"');

describe("seats still coming, walked", () => {
  const chrome = useChrome(ownCamp);
  let isFilled = false;
  /** Once for this camp, by whichever walk comes first. */
  const filled = async (): Promise<void> => {
    if (!isFilled) {
      isFilled = true;
      await withSeats();
    }
  };

  it("are grey where they will be, say so when they can't be read, and come on Try Again", () => {
    let mode: "hold" | "fail" | "go" = "go";
    const first = held();
    return chrome.walked(
      DESK,
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        mode = "hold";
        await menuGo(page, "electiveSeats");
        const grey = page.locator('[data-id="board"] [data-id="waiting"]');
        await grey.waitFor();
        // The menu keeps working while it waits.
        await menuGo(page, "roots");
        await menuGo(page, "electiveSeats");
        await grey.waitFor();
        for (const size of WIDTHS) {
          await resize(page, size);
          await page.waitForTimeout(300);
          await picture(page, `loading-seats-waiting-${String(size.width)}`);
        }
        await resize(page, DESK);
        mode = "fail";
        first.letGo();
        const again = page.locator('[data-id="board"] [data-id="try-again"]');
        await again.waitFor();
        await picture(page, "loading-seats-not-read-1440");
        // Clear reads them too: the same words where its table would be, and the same way on.
        await page
          .locator('[data-id="build-menu"] > [data-id="button"]:visible')
          .first()
          .click();
        await page.locator('[data-id="clear-open"]').click();
        const clearAgain = page.locator(
          '[data-id="clear"] [data-id="try-again"]'
        );
        await clearAgain.waitFor();
        // Another scope reads nothing, and never leaves its place waiting on that.
        await page
          .locator('[data-scope]:not([data-scope="season"]):visible')
          .click();
        await page.waitForTimeout(300);
        assert.equal(await clearAgain.isVisible(), true);
        assert.equal(
          await page.locator('[data-id="clear"] [data-id="waiting"]').count(),
          0
        );
        mode = "go";
        await clearAgain.click();
        await page.locator('[data-id="clear-table"]').waitFor();
        await page.keyboard.press("Escape");
        await again.click();
        await page.locator('[data-id="by-offering"]').waitFor();
        assert.equal(await grey.count(), 0);
        assert.notEqual(await focused(page), "");
      },
      {
        at: "",
        // The reads refused on purpose: one for each opening that waited on the run, then Clear's.
        allowed: Array.from({ length: 8 }, () => /status of 503/),
        start: async (page) => {
          await filled();
          await signedIn(page);
          await page.route("**/camp/read", async (route) => {
            if (!isOfARun(route) || mode === "go") {
              await route.continue();
              return;
            }
            if (mode === "hold") {
              await first.route(route);
              return;
            }
            await route.fulfill({ status: 503, body: "gone" });
          });
        }
      }
    );
  });

  for (const size of WIDTHS) {
    it(`draws the outline where a camp's own page first puts things: ${String(size.width)}`, () => {
      const app = held();
      return chrome.walked(
        size,
        async (page) => {
          await outlineIsThePage(page, app.letGo);
        },
        {
          at: "",
          start: async (page) => {
            await filled();
            await signedIn(page);
            await notesTheFirstPaint(page);
            await page.route("**/app.js", app.route);
          }
        }
      );
    });
  }

  for (const size of WIDTHS) {
    it(`keep their room, so nothing moves when they come: ${String(size.width)}`, () => {
      const first = held();
      return chrome.walked(
        size,
        async (page) => {
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          await menuGo(page, "electiveSeats");
          const board = page.locator('[data-id="board"]');
          await board.locator('[data-id="waiting"]').waitFor();
          // The grey shows a moment after it is there.
          await page.waitForTimeout(600);
          const kept = [
            '[data-id="work"]',
            '[data-id="week"] button',
            '[data-view="camper"], [data-id="view-picker"] button',
            '[data-id="build-menu"] button'
          ];
          const boxes = async () =>
            Promise.all(
              kept.map(async (one) => {
                const seen = page.locator(one).locator("visible=true");
                return (await seen.count()) > 0
                  ? seen.first().boundingBox()
                  : null;
              })
            );
          const before = await boxes();
          first.letGo();
          await page.locator('[data-id="by-offering"]').waitFor();
          await page.waitForTimeout(600);
          const after = await boxes();
          kept.forEach((one, at) => {
            const [was, is] = [before[at], after[at]];
            assert.ok(was && is, `${one} is there before and after`);
            for (const side of ["x", "y", "width", "height"] as const) {
              assert.ok(
                Math.abs(was[side] - is[side]) <= 3,
                `${one} ${side}: ${String(was[side])} then ${String(is[side])}`
              );
            }
          });
        },
        {
          at: "",
          start: async (page) => {
            await filled();
            await signedIn(page);
            await page.route("**/camp/read", async (route) => {
              if (isOfARun(route)) {
                await first.route(route);
                return;
              }
              await route.continue();
            });
          }
        }
      );
    });
  }

  it("leave Roots' elective picture grey until they come", () => {
    const first = held();
    return chrome.walked(
      DESK,
      async (page) => {
        const art = page
          .locator('c-roots [data-card="electiveSeats"] svg')
          .first();
        await page.waitForFunction(
          () => document.body.dataset["seats"] === "coming"
        );
        const seen = (): Promise<string> =>
          art.evaluate((one) => getComputedStyle(one).opacity);
        assert.equal(await seen(), "0.25");
        first.letGo();
        await page.waitForFunction(
          () => document.body.dataset["seats"] === undefined
        );
        assert.equal(await seen(), "1");
      },
      {
        at: "",
        start: async (page) => {
          await filled();
          await signedIn(page);
          await page.route("**/camp/read", async (route) => {
            if (isOfARun(route)) {
              await first.route(route);
              return;
            }
            await route.continue();
          });
        }
      }
    );
  });
});
