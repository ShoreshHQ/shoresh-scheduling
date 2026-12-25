/** What the page does when one of its first files never comes. Each waits the page's own 15 seconds. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { picture, startChrome, type Chrome, type Size } from "./chrome.ts";

const DESK: Size = { width: 1440, height: 900 };
const PHONE: Size = { width: 390, height: 844, touch: true };

describe("the app, when a file never comes", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  /** Read easily, whatever did not come: the tent, the words and the way on, in the middle. */
  async function looksRight(page: Page): Promise<void> {
    const wide = page.viewportSize()?.width ?? 0;
    const middle = async (what: Locator): Promise<number> => {
      const box = await what.boundingBox();
      assert.ok(box);
      return box.x + box.width / 2;
    };
    for (const what of [
      page.locator("#opening svg"),
      page.getByRole("heading"),
      page.getByRole("link", { name: "Reload" })
    ]) {
      assert.ok(Math.abs((await middle(what)) - wide / 2) < 2);
    }
    const drawn = (what: string, how: string): Promise<string> =>
      page
        .locator(what)
        .first()
        .evaluate(
          (el, name) => getComputedStyle(el).getPropertyValue(name),
          how
        );
    assert.equal(await drawn("#opening h4", "color"), "rgb(38, 35, 27)");
    assert.equal(await drawn("body", "background-color"), "rgb(243, 245, 242)");
    for (const words of ["All Camps", "This is a preview"]) {
      const font = await page
        .getByText(words, { exact: true })
        .evaluate((el) => getComputedStyle(el).fontFamily);
      assert.match(font, /Inter/, words);
    }
  }

  /** The page says so, and its Reload opens it. */
  for (const [files, words, size] of [
    ["app.js", "Shoresh didn't open", DESK],
    ["app.js", "Shoresh didn't open", PHONE],
    ["app.css", "Shoresh didn't open", DESK],
    ["medium.json", "Your camp didn't open", DESK],
    // The page alone: nothing can change its words, and its way on is there.
    ["*.*", "Opening Shoresh", DESK],
    ["*.*", "Opening Shoresh", PHONE]
  ] as const) {
    const name = `${files === "*.*" ? "any-file" : files}-${String(size.width)}`;
    it(`has a way on when it never comes: ${name}`, () => {
      let hangs = true;
      return chrome.walked(
        size,
        async (page) => {
          await page.getByRole("heading", { name: words }).waitFor();
          const reload = page.getByRole("link", { name: "Reload" });
          await reload.waitFor();
          await looksRight(page);
          if (files === "medium.json") {
            // At the foot of the window, as this page is shorter than it.
            const note = await page
              .getByText("This is a preview")
              .boundingBox();
            assert.ok(note && size.height - note.y - note.height < 40);
          }
          await picture(page, `12-never-came-${name}`);
          hangs = false;
          await reload.click();
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          assert.equal(await page.locator("#opening").count(), 0);
        },
        {
          start: (page) =>
            page.route(`**/${files}`, (route) =>
              hangs ? undefined : route.continue()
            )
        }
      );
    });
  }

  it("opens as ever when only the script that times it never comes", () =>
    chrome.walked(
      DESK,
      (page) => page.locator('c-roots [data-card="weeks"]').waitFor(),
      { start: (page) => page.route("**/opening.js", () => undefined) }
    ));

  it("can be read in dark high contrast, with nothing but the page itself", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.getByRole("link", { name: "Reload" }).waitFor();
        // In the person's own colours: white words on black, and links in theirs.
        for (const [what, colour] of [
          ["#opening h4", "CanvasText"],
          ["#opening svg", "CanvasText"],
          ["#opening a", "LinkText"]
        ] as const) {
          const [drawn, theirs, behind] = await page
            .locator(what)
            .evaluate((el, name) => {
              const sample = document.createElement("p");
              sample.style.color = name;
              sample.style.backgroundColor = "Canvas";
              document.body.append(sample);
              const { color, backgroundColor } = getComputedStyle(sample);
              const at = getComputedStyle(el);
              return [
                el.tagName === "svg" ? at.stroke : at.color,
                color,
                backgroundColor
              ];
            }, colour);
          assert.equal(drawn, theirs, what);
          assert.notEqual(drawn, behind, what);
        }
        assert.equal(await page.locator("#opening text").count(), 0);
        await picture(page, "12-never-came-high-contrast");
      },
      {
        start: async (page) => {
          await page.emulateMedia({
            forcedColors: "active",
            colorScheme: "dark"
          });
          await page.route("**/*.*", () => undefined);
        }
      }
    ));

  it("offers no Reload while it is only opening", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.getByRole("heading", { name: "Opening Shoresh" }).waitFor();
        await page
          .getByRole("link", { name: "Reload" })
          .waitFor({ state: "hidden" });
      },
      { start: (page) => page.route("**/app.js", () => undefined) }
    ));
});
