/**
 * The sign-in ends mid-build: a small camp is typed on the Worker on this computer, the stand-in
 * sign-in stops being sent, and the week is generated. The page says so and keeps the week; the
 * person signs in in another tab, and the week is saved.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { OWNER, startLocal, type LocalServer } from "../../local/server.ts";
import { picture, startChrome } from "./chrome.ts";
import { menuGo } from "./menu-go.ts";
import { tuesday, typeACamp } from "./typed-camp.ts";
import { DESK, GENERATE } from "./walk-steps.ts";

const recordsIn = mkdtempSync(path.join(tmpdir(), "sign-in-ends-"));
after(() => {
  rmSync(recordsIn, { recursive: true, force: true });
});

const REFUSED = /status of 403/;

describe("a sign-in that ends mid-build", () => {
  it("keeps the week, and saves it once they sign in in another tab", async () => {
    let server: LocalServer | undefined;
    const chrome = await startChrome(async () => {
      server = await startLocal({
        minutes: 3,
        recordsIn,
        settings: { LOCAL_PEOPLE: undefined }
      });
      return { url: `${server.url}/`, stop: server.stop };
    });
    const campWords = ["Swim", "Lunch", "Archery", "Pottery"];
    try {
      await chrome.walked(
        DESK,
        async (page) => {
          await typeACamp(page);
          await menuGo(page, "generatedSchedule");
          await signedIn(page, false);
          await page.locator(GENERATE).click();
          const ask = page.getByRole("dialog", { name: "Sign In Again" });
          await ask.waitFor();
          // Painted as the app's own questions are, not see-through.
          assert.equal(
            await ask.evaluate((box) => getComputedStyle(box).backgroundColor),
            "rgb(246, 248, 245)"
          );
          await picture(page, "sign-in-ends-1-asked");
          // Not signed in yet: it asks again, and says so.
          await ask.getByRole("button", { name: "Finish Saving" }).click();
          await ask.getByText("You're not signed in yet.").waitFor();
          await page.keyboard.press("Escape");
          await page.keyboard.press("Escape");
          await ask.waitFor();
          // They sign in, in the tab the link opens.
          await signedIn(page, true);
          const [tab] = await Promise.all([
            page.context().waitForEvent("page"),
            ask.getByRole("link", { name: "Sign In" }).click()
          ]);
          await tab.locator("c-roots").first().waitFor();
          await tab.close();
          await ask.getByRole("button", { name: "Finish Saving" }).click();
          await ask.waitFor({ state: "detached" });
          const cells = await tuesday(page);
          await page.reload();
          await page.locator("c-app").waitFor();
          await menuGo(page, "generatedSchedule");
          assert.deepEqual(await tuesday(page), cells);
          await picture(page, "sign-in-ends-2-saved");
        },
        {
          at: "app/",
          campWords,
          start: signInAtStart,
          allowed: [REFUSED, REFUSED]
        }
      );
    } finally {
      await chrome.stop();
    }

    /** As Access would: every request of this browser's carries the sign-in, or none does. */
    async function signedIn(
      page: Parameters<typeof menuGo>[0],
      is: boolean
    ): Promise<void> {
      assert.ok(server);
      await page
        .context()
        .setExtraHTTPHeaders(
          is ? { "cf-access-jwt-assertion": server.access.signIn(OWNER) } : {}
        );
    }
    function signInAtStart(page: Parameters<typeof menuGo>[0]): Promise<void> {
      return signedIn(page, true);
    }
  });
});
