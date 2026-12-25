/** How long a preview camp lives (tab-walk.test.ts), where it takes more than a minute to see. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  camps,
  FIRST,
  firstBunk,
  isFirst,
  isFresh,
  PAST_A_MINUTE,
  RealTabs,
  rename
} from "./real-tabs.ts";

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
