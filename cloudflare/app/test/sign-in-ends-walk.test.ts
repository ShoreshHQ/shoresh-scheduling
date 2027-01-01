/**
 * The sign-in ends mid-build: a small camp is typed on the Worker on this computer, the stand-in
 * sign-in stops being sent, and the week is generated. The page says so and keeps the week; the
 * person signs in in another tab, and the week is saved. Before that: a save whose first sending got no
 * answer, and the camp read again after it, each asked in its own words; and Don't Save.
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
const LOST = /net::ERR_FAILED/;
const LOGGED = /^Shoresh [A-Z0-9]{3}-[A-Z0-9]{3}: /;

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
          const ask = page.getByRole("dialog", { name: "Sign In Again" });
          const button = (name: string) => ask.getByRole("button", { name });

          // The first sending gets no answer and the second meets the ended sign-in.
          await signedIn(page, false);
          let isLost = true;
          await page.route("**/camp/save", (route) => {
            const lose = isLost;
            isLost = false;
            return lose ? route.abort() : route.continue();
          });
          await page.locator(GENERATE).click();
          await ask
            .getByText("Shoresh can't tell yet whether it was saved.")
            .waitFor();
          await button("Cancel").click();
          await page.unroute("**/camp/save");
          // The screen reads again at once. Nothing waits on the page, so no change is spoken of.
          await ask
            .getByText("Your sign-in ended. Sign in again to go on.")
            .waitFor();
          assert.doesNotMatch(await ask.innerText(), /change|sav/i);
          await picture(page, "sign-in-ends-0-read");
          await signedIn(page, true);
          await button("Continue").click();
          await ask.waitFor({ state: "detached" });

          // Don't Save drops the change, and the question goes.
          await signedIn(page, false);
          await page.locator(GENERATE).click();
          await button("Don't Save").click();
          await ask.waitFor({ state: "detached" });
          await page.getByText("Sign in to use Shoresh.").first().waitFor();

          await page.locator(GENERATE).click();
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
          at: "",
          campWords,
          start: signInAtStart,
          // In order: the lost sending, the page asking who is signed in because a sending failed, the
          // refused one, what the app logs of the two it couldn't make, then one refusal for each
          // question.
          allowed: [
            LOST,
            REFUSED,
            REFUSED,
            LOGGED,
            REFUSED,
            LOGGED,
            REFUSED,
            REFUSED,
            REFUSED
          ]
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
