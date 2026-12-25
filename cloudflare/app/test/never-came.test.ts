/** What the page does when one of its first files never comes. Each waits the page's own 15 seconds. */
import { after, before, describe, it } from "node:test";
import { picture, startChrome, type Chrome } from "./chrome.ts";

const DESK = { width: 1440, height: 900 };

describe("the app, when a file never comes", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  /** The page says so, and its Reload opens it. */
  for (const [file, words] of [
    ["app.js", /Shoresh didn't open/],
    ["app.css", /Shoresh didn't open/],
    ["camp.json", /Your camp didn't open/],
    ["opening.js", null]
  ] as const) {
    it(`has a way on when ${file} never comes`, () => {
      let hangs = true;
      return chrome.walked(
        DESK,
        async (page) => {
          const reload = page.getByRole("link", { name: "Reload" });
          if (words === null) {
            // Only the timer is missing: the app itself opens.
            await page.locator('c-roots [data-card="weeks"]').waitFor();
            return;
          }
          await reload.waitFor();
          await page.getByText(words).waitFor();
          await picture(page, `12-never-came-${file}`);
          hangs = false;
          await reload.click();
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          await reload.waitFor({ state: "detached" });
        },
        {
          start: (page) =>
            page.route(`**/${file}`, (route) =>
              hangs ? undefined : route.continue()
            )
        }
      );
    });
  }
});
