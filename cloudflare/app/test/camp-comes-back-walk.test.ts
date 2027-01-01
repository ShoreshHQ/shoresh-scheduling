/**
 * A camp of its own comes back: signed in on the Worker on this computer, a small camp is typed by
 * hand, its week built and published; then the Worker and Chrome are both stopped, and a new browser
 * with a new profile, on a new Worker over the same records, finds it all.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { startLocal } from "../../local/server.ts";
import { picture, startChrome, type Served } from "./chrome.ts";
import { menuGo } from "./menu-go.ts";
import { namesOn, tuesday, typeACamp } from "./typed-camp.ts";
import { DESK, GENERATE } from "./walk-steps.ts";
import { publishMenu, weekOn } from "./week-screens.ts";

const recordsIn = mkdtempSync(path.join(tmpdir(), "comes-back-"));
after(() => {
  rmSync(recordsIn, { recursive: true, force: true });
});

/** The Worker on this computer over the same records each time, the made-up owner signed in. */
async function signedIn(): Promise<Served> {
  const server = await startLocal({
    minutes: 3,
    signsOwnerIn: true,
    recordsIn,
    settings: { LOCAL_PEOPLE: undefined }
  });
  return { url: `${server.url}/`, stop: () => server.stop() };
}

describe("a camp of its own, come back to", () => {
  it("is all there after the Worker and the browser are both started again", async () => {
    let cells: Readonly<Record<string, string>> = {};
    const campWords = ["Swim", "Lunch", "Archery", "Pottery"];
    const first = await startChrome(signedIn);
    try {
      await first.walked(
        DESK,
        async (page) => {
          await typeACamp(page);
          await menuGo(page, "generatedSchedule");
          await page.locator(GENERATE).click();
          cells = await tuesday(page);
          const out = publishMenu(weekOn(page, "generated-schedule").within);
          await out.publish();
          // A first publish asks only of what is open or marked.
          const ask = page.locator('[data-id="publish-ask"] [role=dialog]');
          await ask.or(out.published).first().waitFor();
          if (await ask.isVisible()) {
            await ask.locator('[data-id="yes"]').click();
          }
          await out.published.waitFor();
          await picture(page, "comes-back-1-published");
        },
        { at: "app/", campWords }
      );
    } finally {
      await first.stop();
    }
    const again = await startChrome(signedIn);
    try {
      await again.walked(
        DESK,
        async (page) => {
          await page
            .locator('c-roots [data-card="weeks"]')
            .waitFor()
            .catch(() => assert.fail("the camp didn't come back"));
          assert.equal(
            await page.locator('span[data-id="camp-name"]').innerText(),
            "Maple Grove"
          );
          assert.deepEqual(await namesOn(page, "groups"), ["Robins", "Jays"]);
          assert.deepEqual(await namesOn(page, "fixedActivities"), ["Lunch"]);
          assert.deepEqual(await namesOn(page, "recurringActivities"), [
            "Swim"
          ]);
          await menuGo(page, "generatedSchedule");
          assert.deepEqual(await tuesday(page), cells);
          await publishMenu(
            weekOn(page, "generated-schedule").within
          ).published.waitFor();
          await picture(page, "comes-back-2-again");
        },
        { at: "app/", campWords }
      );
    } finally {
      await again.stop();
    }
  });
});
