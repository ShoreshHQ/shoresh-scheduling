/**
 * How long a preview camp lives (door/shared/tab.ts), in a real Chrome with real tabs: a day, whether its tab is
 * open, asleep or closed.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { focused, picture } from "./chrome.ts";
import { keptAsFormat, keptIn } from "./kept-in-tab.ts";
import {
  camps,
  FIRST,
  firstBunk,
  isFirst,
  isFresh,
  kept,
  MEDIUM,
  RealTabs,
  rename,
  SENTENCE,
  turn,
  up
} from "./real-tabs.ts";

/** Back, once the page has answered: it is gone then. */
const goesBack = (page: Page): Promise<void> =>
  page.evaluate(() => {
    setTimeout(() => {
      history.back();
    });
  });

describe("how long a preview camp lives", () => {
  it("goes on through a reload, Back and Forward, the first page, and a copy of the tab", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      await rename(page, "Acorn Owls");
      await page.reload();
      assert.equal(await firstBunk(page), "Acorn Owls");
      // By way of the first page, where another camp is opened.
      await page.getByRole("link", { name: "All Camps" }).click();
      await page.getByRole("link", { name: /Small Camp/ }).click();
      await up(page);
      await goesBack(page);
      await page.waitForURL(FIRST);
      await goesBack(page);
      await page.waitForURL(MEDIUM);
      assert.equal(await firstBunk(page), "Acorn Owls");
      // By way of another site.
      await page.goto("data:text/html,elsewhere");
      await goesBack(page);
      await page.waitForURL(MEDIUM);
      assert.equal(await firstBunk(page), "Acorn Owls");
      const copy = await real.copyOf(page);
      assert.equal(await firstBunk(copy), "Acorn Owls");
      // A new visit, in a tab of its own, has none of it.
      await isFresh(await real.camp());
    }));

  /** From now on this tab's is, through a reload too. */
  async function later(page: Page, hours: number): Promise<void> {
    await page.addInitScript(turn, hours);
    await page.evaluate(turn, hours);
  }
  const comesBackToIt = async (page: Page): Promise<void> => {
    await page.bringToFront();
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  };

  it("starts over a day after it was chosen, however much it is used, and says so once", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      await rename(page, "Acorn Owls");
      // A minute to go: nothing happens, whatever is done.
      await later(page, 24 - 1 / 60);
      await comesBackToIt(page);
      await rename(page, "Oak Owls");
      await page.reload();
      assert.equal(await firstBunk(page), "Oak Owls");
      // A copy has the first one's day, not one of its own.
      const copy = await real.copyOf(page);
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
      // The same page at the two sizes the preview is looked at.
      const was = page.viewportSize() ?? { width: 1440, height: 900 };
      await page.setViewportSize({ width: 1440, height: 900 });
      await picture(page, "room-day-over-1440");
      await page.setViewportSize({ width: 390, height: 844 });
      await picture(page, "room-day-over-390");
      await page.setViewportSize(was);
      await page.reload();
      await isFirst(page);
      await page.getByRole("link", { name: /Medium Camp/ }).click();
      await up(page);
      assert.notEqual(await firstBunk(page), "Oak Owls");
    }));

  it("starts over at a reload just after the day, and in a tab that slept through it", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      await rename(page, "Acorn Owls");
      await later(page, 24);
      await page.reload();
      await isFirst(page, true);

      const asleep = await real.camp("medium", 24);
      await rename(asleep, "Acorn Owls");
      const wakes = await real.sleeps(asleep);
      await isFirst(await wakes(), true);
    }));

  /** Sent to a page: what it does each minute, it does at once. */
  const quickMinutes = (): void => {
    const every = globalThis.setInterval.bind(globalThis);
    globalThis.setInterval = ((doing: () => void, ms: number) =>
      every(doing, ms === 60_000 ? 100 : ms)) as typeof setInterval;
  };
  it("ends in a tab left open that nobody touches, and is off the disk", () =>
    RealTabs.walked(async (real) => {
      await real.context.addInitScript(quickMinutes);
      const page = await real.camp();
      await rename(page, "Acorn Owls");
      await page.waitForTimeout(500);
      assert.equal((await camps(page)).length, 1);
      await later(page, 24);
      await page.waitForURL(FIRST);
      await isFirst(page, true);
      await isGone(page, await camps(page));
    }));

  /** Its page deletes them as it opens. */
  async function isGone(page: Page, ids: readonly string[]): Promise<void> {
    for (let n = 0; (await camps(page)).some((id) => ids.includes(id)); n++) {
      assert.ok(n < 50, "it was never deleted");
      await page.waitForTimeout(100);
    }
  }

  it("closed, it is taken off the disk by any page of the app open when its day is up", () =>
    RealTabs.walked(async (real) => {
      await real.context.addInitScript(quickMinutes);
      const other = await real.camp("small");
      const page = await real.camp("medium", 24);
      const ids = await kept(page);
      assert.equal(ids.length, 1);
      await rename(page, "Acorn Owls");
      await page.close();
      await isGone(other, ids);
      assert.equal((await kept(other)).length, 1, "its own camp goes on");
    }));

  it("closed, it is there when the tab is opened again, and in no new tab; a day after it was chosen it is gone", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      const ids = await kept(page);
      await later(page, 23);
      // Late in its day: that gives it no more.
      await rename(page, "Acorn Owls");
      await page.close();
      await real.context.addInitScript(turn, 23.9);
      const other = await real.camp("small");
      await isFresh(await real.camp());
      const reopened = await real.reopen("medium");
      assert.equal(await firstBunk(reopened), "Acorn Owls");
      assert.deepEqual(await kept(reopened), ids);
      await reopened.close();
      await real.context.addInitScript(turn, 0.1);
      await other.goto(new URL("../", real.url("medium")).href);
      await isGone(other, ids);
      await isFirst(await real.reopen("medium"), true);
    }));

  for (const how of ["closed", "crashed"] as const) {
    it(`goes on when the browser was ${how} and opens again hours later with all it had`, () =>
      RealTabs.walked(async (real) => {
        const page = await real.camp("medium", 20);
        await rename(page, "Acorn Owls");
        // Chrome writes what a tab keeps to its disk every few seconds.
        await page.waitForTimeout(12_000);
        await real.restarts(how);
        const back = await real.pageAt();
        await back.bringToFront();
        assert.equal(await firstBunk(back), "Acorn Owls");
      }));
  }

  it("goes on when it is back hours later from another site, and in a tab that slept as long", () =>
    RealTabs.walked(async (real) => {
      const [page, asleep] = [
        await real.camp("medium", 20),
        await real.camp("medium", 20)
      ];
      for (const one of [page, asleep]) {
        await rename(one, "Acorn Owls");
      }
      const wakes = await real.sleeps(asleep);
      await page.goto("data:text/html,elsewhere");
      // On the computer's own clock again, as the one that wakes is.
      await page.addInitScript(turn, 20);
      await goesBack(page);
      await page.waitForURL(MEDIUM);
      assert.equal(await firstBunk(page), "Acorn Owls");
      assert.equal(await firstBunk(await wakes()), "Acorn Owls");
    }));

  /** Each renames its own and reloads, and has only that; its ids are its own. */
  async function areApart(first: Page, copy: Page): Promise<void> {
    await rename(first, "First Owls");
    await rename(copy, "Copied Owls");
    await rename(first, "First Owls Again");
    await first.reload();
    await copy.reload();
    assert.equal(await firstBunk(first), "First Owls Again");
    assert.equal(await firstBunk(copy), "Copied Owls");
  }
  const shares = async (one: Page, other: Page): Promise<boolean> => {
    const ids = await kept(one);
    return (await kept(other)).some((id) => ids.includes(id));
  };

  it("a copied tab and the first one, both open, each keep their own, in every camp they had", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp("small");
      await rename(page, "Acorn Owls");
      await page.goto(real.url("medium"));
      await up(page);
      await rename(page, "Oak Owls");
      const ids = await kept(page);
      const copy = await real.copyOf(page);
      assert.equal(await firstBunk(copy), "Oak Owls");
      await areApart(page, copy);
      // The one the first tab isn't showing is its own too.
      await copy.goto(real.url("small"));
      assert.equal(await firstBunk(copy), "Acorn Owls");
      await rename(copy, "Copied Owls");
      assert.equal(await shares(page, copy), false);
      await copy.close();
      await page.goto(real.url("small"));
      assert.equal(await firstBunk(page), "Acorn Owls");
      assert.deepEqual(await kept(page), ids);
    }));

  it("a tab copied from a page of ours that isn't the app shares no camp either, once both are open", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      await rename(page, "Acorn Owls");
      await page.goto(new URL("../empty.txt", real.url("medium")).href);
      const copy = await real.copyOf(page);
      for (const one of [copy, page]) {
        await one.goto(real.url("medium"));
        assert.equal(await firstBunk(one), "Acorn Owls");
      }
      await areApart(page, copy);
      assert.equal(await shares(page, copy), false);
    }));

  it("a sleeping tab wakes with a camp of its own while its copy is open, and with its copy's once that is closed", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      await rename(page, "Oak Owls");
      const ids = await kept(page);
      const wakes = await real.sleeps(page);
      const copy = await real.copyAsleep(real.url("medium"));
      assert.equal(await firstBunk(copy), "Oak Owls");
      const woken = await wakes();
      assert.equal(await firstBunk(woken), "Oak Owls");
      await areApart(woken, copy);
      assert.equal(await shares(woken, copy), false);

      const again = await real.sleeps(woken);
      const second = await real.copyAsleep(real.url("medium"));
      await rename(second, "Second Owls");
      await second.close();
      const last = await again();
      assert.equal(await firstBunk(last), "Second Owls");
      assert.equal(await last.getByRole("alert").count(), 0);
      assert.deepEqual(
        (await camps(last)).sort(),
        [...ids, ...(await kept(last))].sort(),
        "nothing was deleted, and nothing is there twice"
      );
    }));

  it("a copy made twelve hours on has twelve more, not a day of its own", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      await rename(page, "Acorn Owls");
      await real.context.addInitScript(turn, 12);
      const copy = await real.copyOf(page);
      assert.equal(await firstBunk(copy), "Acorn Owls");
      await later(copy, 12);
      await comesBackToIt(copy);
      await isFirst(copy, true);
    }));

  it("a camp chosen later than one whose day is up stays", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp("small");
      await later(page, 1);
      await page.goto(real.url("medium"));
      await up(page);
      await rename(page, "Oak Owls");
      await page.goto(real.url("small"));
      await up(page);
      await later(page, 23);
      await comesBackToIt(page);
      await page.waitForURL(FIRST);
      await page.locator("body[data-day-over]").waitFor({ state: "attached" });
      assert.equal((await kept(page)).length, 1);
      await page.getByRole("link", { name: /Medium Camp/ }).click();
      assert.equal(await firstBunk(page), "Oak Owls");
    }));

  it("a camp goes on at a reload when another of its tab, chosen before it, has had its day", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp("small");
      await later(page, 1);
      await page.goto(real.url("medium"));
      await up(page);
      await rename(page, "Oak Owls");
      await later(page, 23);
      await page.reload();
      assert.equal(await firstBunk(page), "Oak Owls");
      assert.equal((await kept(page)).length, 1);
      // On the same screen still, at the reload after too.
      for (let n = 0; n < 2; n++) {
        await page.reload();
        await page
          .locator('[data-screen="groups"] lightning-input input')
          .first()
          .waitFor();
      }
    }));

  it("leaves a camp a newer Shoresh saved as it is, and asks for a reload; one saved before there was a number opens", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      await rename(page, "Acorn Owls");
      const before = await keptIn(page);
      // Twice: the first look doesn't take it away.
      for (let n = 0; n < 2; n += 1) {
        await keptAsFormat(page, 99);
        await page.reload();
        await page
          .getByRole("heading", { name: "Your camp didn't open" })
          .waitFor();
        await page
          .getByText("It was saved by a newer Shoresh. Reload to open it.")
          .waitFor();
        await page.getByRole("link", { name: "Reload" }).waitFor();
      }
      // As the build online before this one leaves it.
      await keptAsFormat(page, null);
      assert.deepEqual(await keptIn(page), before);
      await page.reload();
      assert.equal(await firstBunk(page), "Acorn Owls");
      assert.equal(await page.getByRole("alert").count(), 0);
    }));

  it("takes a clock set back for no time gone by", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      await rename(page, "Acorn Owls");
      await later(page, -48);
      await comesBackToIt(page);
      await rename(page, "Oak Owls");
      await page.reload();
      assert.equal(await firstBunk(page), "Oak Owls");
    }));
});
