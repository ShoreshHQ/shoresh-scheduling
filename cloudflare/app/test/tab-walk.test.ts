/**
 * How long a preview camp lives (door/tab.ts), in a real Chrome with real tabs: through a reload, Back and
 * Forward, a copy and the browser's own sleep; not through its tab being closed, nor longer than a day.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { focused, picture } from "./chrome.ts";
import {
  camps,
  FIRST,
  firstBunk,
  isFirst,
  isFresh,
  kept,
  MEDIUM,
  PAST_A_MINUTE,
  RealTabs,
  rename,
  SENTENCE,
  up
} from "./real-tabs.ts";

describe("how long a preview camp lives", () => {
  it("goes on through a reload, Back and Forward, the first page, and a copy of the tab", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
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
      const copy = await real.copyOf(page);
      assert.equal(await firstBunk(copy), "Acorn Owls");
      // A new visit, in a tab of its own, has none of it.
      await isFresh(await real.camp());
    }));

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
      await page.reload();
      await isFirst(page);
      await page.getByRole("link", { name: /Medium Camp/ }).click();
      await up(page);
      assert.notEqual(await firstBunk(page), "Oak Owls");
    }));

  it("starts over at a reload just after the day, in a tab that slept through it, and in one left on another camp", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp();
      await rename(page, "Acorn Owls");
      await later(page, 24);
      await page.reload();
      await isFirst(page, true);

      const asleep = await real.camp();
      await rename(asleep, "Acorn Owls");
      await asleep.evaluate(() => {
        // As if it fell asleep a day ago: nothing says it was here since.
        Storage.prototype.setItem = () => undefined;
        sessionStorage["app-here"] = String(Date.now() - 25 * 3_600_000);
      });
      const wakes = await real.sleeps(asleep);
      await isFirst(await wakes(), true);
    }));

  it("a copied tab ends only what is its own: closed, or its day up, the first tab has all its camps, asleep too", () =>
    RealTabs.walked(async (real) => {
      const page = await real.camp("small");
      await rename(page, "Acorn Owls");
      await page.goto(real.url("medium"));
      await up(page);
      await rename(page, "Oak Owls");
      const ids = await kept(page);
      assert.equal(ids.length, 2);
      const [closed, old] = [await real.copyOf(page), await real.copyOf(page)];
      for (const copy of [closed, old]) {
        assert.equal(await firstBunk(copy), "Oak Owls");
        // The one it shows is a copy of its own by now; the other is still the first tab's.
        const its = await kept(copy);
        assert.equal(its.filter((id) => ids.includes(id)).length, 1);
      }
      const wakes = await real.sleeps(page);
      await later(old, 24);
      await comesBackToIt(old);
      await isFirst(old, true);
      // Opened only now, with the first tab asleep: still a copy, and changed as one.
      await closed.goto(real.url("small"));
      await up(closed);
      await rename(closed, "Copied Owls");
      await closed.close();
      const signed = await old.evaluate(() =>
        Object.keys(localStorage)
          .filter((one) => one.startsWith("app-left "))
          .map((one) => one.slice("app-left ".length))
      );
      assert.equal(signed.length, 3, "each copy's own is signed for");
      assert.deepEqual(
        signed.filter((id) => ids.includes(id)),
        []
      );
      const woken = await wakes();
      assert.equal(await firstBunk(woken), "Oak Owls");
      await woken.goto(real.url("small"));
      assert.equal(await firstBunk(woken), "Acorn Owls");
      assert.equal(await woken.getByRole("alert").count(), 0);
    }));

  for (const isSaid of [true, false]) {
    it(`a copy of a sleeping tab has camps of its own, where the browser ${isSaid ? "says" : "never says"} a tab was asleep`, () =>
      RealTabs.walked(async (real) => {
        if (!isSaid) {
          await real.context.addInitScript(() => {
            delete (Document.prototype as { wasDiscarded?: boolean })
              .wasDiscarded;
          });
        }
        const page = await real.camp("small");
        await rename(page, "Acorn Owls");
        await page.goto(real.url("medium"));
        await up(page);
        await rename(page, "Oak Owls");
        const ids = await kept(page);
        const wakes = await real.sleeps(page);
        const copy = await real.copyAsleep(real.url("medium"));
        assert.equal(await firstBunk(copy), "Oak Owls");
        await rename(copy, "Copied Owls");
        await copy.goto(real.url("small"));
        assert.equal(await firstBunk(copy), "Acorn Owls");
        const its = await kept(copy);
        assert.equal(its.length, 2);
        assert.deepEqual(
          its.filter((id) => ids.includes(id)),
          []
        );
        const other = await real.camp();
        await copy.close();
        const signed = await other.evaluate(() =>
          Object.keys(localStorage)
            .filter((one) => one.startsWith("app-left "))
            .map((one) => one.slice("app-left ".length))
        );
        assert.deepEqual(signed.sort(), isSaid ? its.sort() : []);
        await other.close();
        const woken = await wakes();
        assert.equal(await firstBunk(woken), "Oak Owls");
        await woken.goto(real.url("small"));
        assert.equal(await firstBunk(woken), "Acorn Owls");
        assert.equal(await woken.getByRole("alert").count(), 0);
      }));
  }

  it("a copy made as the first tab was between two pages has a camp of its own, in a browser that says less", () =>
    RealTabs.walked(async (real) => {
      await real.context.addInitScript(() => {
        delete (globalThis as { navigation?: unknown }).navigation;
      });
      const page = await real.camp();
      await rename(page, "Oak Owls");
      const ids = await kept(page);
      await page.evaluate(() => {
        // What a page leaves as it goes, which the copy then has too.
        sessionStorage.setItem("app-went", "1");
      });
      const copy = await real.copyOf(page);
      assert.equal(await firstBunk(copy), "Oak Owls");
      assert.notDeepEqual(await kept(copy), ids);
      await page.reload();
      assert.equal(await firstBunk(page), "Oak Owls");
      assert.deepEqual(await kept(page), ids, "the first tab keeps its own");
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
      await page.locator("#day-over").waitFor();
      assert.equal((await kept(page)).length, 1);
      await page.getByRole("link", { name: /Medium Camp/ }).click();
      assert.equal(await firstBunk(page), "Oak Owls");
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

describe(
  "a preview camp after more than a minute",
  { concurrency: true },
  () => {
    it("goes on in a sleeping tab, and in one left on the first page; closed and opened again, it starts over", () =>
      RealTabs.walked(async (real) => {
        const [asleep, first, closed] = [
          await real.camp(),
          await real.camp(),
          await real.camp("small")
        ];
        for (const one of [asleep, first, closed]) {
          await one.bringToFront();
          await rename(one, "Acorn Owls");
        }
        await first.getByRole("link", { name: "All Camps" }).click();
        await first.waitForURL(FIRST);
        await closed.close();
        const wakes = await real.sleeps(asleep);
        await real.tabs.waitForTimeout(PAST_A_MINUTE);

        const woken = await wakes();
        assert.equal(await firstBunk(woken), "Acorn Owls");
        assert.equal(
          await woken.evaluate(
            () => (document as { wasDiscarded?: boolean }).wasDiscarded
          ),
          true
        );
        await first.bringToFront();
        await first.getByRole("link", { name: /Medium Camp/ }).click();
        assert.equal(await firstBunk(first), "Acorn Owls");

        const reopened = await real.reopen("small");
        await isFirst(reopened);
        await reopened.getByRole("link", { name: /Small Camp/ }).click();
        await isFresh(reopened);
      }));

    it("starts over when the browser was closed and opens again with all it had", () =>
      RealTabs.walked(async (real) => {
        for (const name of ["medium", "small"]) {
          await rename(await real.camp(name), "Acorn Owls");
        }
        await real.restarts("closed", PAST_A_MINUTE);
        const one = await real.pageAt();
        const other = await real.pageAt([one]);
        for (const page of [one, other]) {
          await page.bringToFront();
          await isFirst(page);
        }
        // And none of it is on the disk, once a page of the app has looked: at once, and each minute.
        for (let n = 0; (await camps(one)) > 0; n++) {
          assert.ok(n < 80, "it was never deleted");
          await one.waitForTimeout(1_000);
        }
      }));

    it("is kept until its day is up where the browser never says a tab was only asleep: closed and opened again too", () =>
      RealTabs.walked(async (real) => {
        // As Safari and Firefox are.
        await real.context.addInitScript(() => {
          delete (Document.prototype as { wasDiscarded?: boolean })
            .wasDiscarded;
        });
        const closed = await real.camp();
        await rename(closed, "Acorn Owls");
        const other = await real.camp("small");
        await closed.close();
        await real.tabs.waitForTimeout(PAST_A_MINUTE);
        assert.deepEqual(
          await other.evaluate(() =>
            Object.keys(localStorage).filter((one) =>
              one.startsWith("app-left ")
            )
          ),
          [],
          "nothing says its records may go"
        );
        const reopened = await real.reopen("medium");
        assert.equal(await firstBunk(reopened), "Acorn Owls");
        assert.equal(
          await reopened.evaluate(() => "wasDiscarded" in document),
          false
        );
        // A day later it is gone, and that is what the first page says.
        await reopened.evaluate(() => {
          Storage.prototype.setItem = () => undefined;
          sessionStorage["app-here"] = String(Date.now() - 24 * 3_600_000);
        });
        await reopened.reload();
        await isFirst(reopened, true);
      }));

    it("goes on after a crash when it is back within the minute, and starts over later", () =>
      RealTabs.walked(async (real) => {
        const page = await real.camp();
        await rename(page, "Acorn Owls");
        // Chrome writes what a tab keeps to its disk every few seconds.
        await page.waitForTimeout(12_000);
        await real.restarts("crashed", 0);
        const back = await real.pageAt();
        await back.bringToFront();
        assert.equal(await firstBunk(back), "Acorn Owls");
        await back.waitForTimeout(12_000);
        await real.restarts("crashed", PAST_A_MINUTE);
        const late = await real.pageAt();
        await late.bringToFront();
        await isFirst(late);
      }));
  }
);
