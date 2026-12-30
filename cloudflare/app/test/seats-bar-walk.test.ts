/**
 * The seats screen's bar in a real Chrome, in the medium made-up camp: its menus by key (arrows, Escape, the
 * cursor back on the word), closed by a press elsewhere or by another opening, and kept inside the window,
 * from a computer to a phone, with a menu open. (That the bar is one line is electives-walk's.)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { focused, picture, useChrome } from "./chrome.ts";

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, touch: true };
const id = (name: string): string => `[data-id="${name}"]:visible`;

async function assigned(page: Page): Promise<void> {
  const go = async (screen: string): Promise<void> => {
    // A phone's menu is one row until it is opened.
    const row = page.getByRole("button", { name: /^Menu/ });
    if (await row.isVisible()) {
      await row.tap();
    }
    await page.locator(`c-menu [data-screen="${screen}"]`).click();
  };
  await page.locator('c-roots [data-card="weeks"]').waitFor();
  await page.waitForTimeout(900);
  await go("generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  await page.locator('[data-id="publish-menu"]:visible').waitFor();
  await page.waitForTimeout(900);
  await go("electiveSeats");
  await page.locator(id("primary")).click();
  await page
    .locator(id("status"))
    .getByText(/^\d+ of 37 placed\.$/)
    .waitFor();
}
/** The word of a menu on the bar. */
const word = (page: Page, menu: string): Locator =>
  page.locator(`${id(menu)} > [data-id="button"]`);
const isOpen = async (page: Page, menu: string): Promise<boolean> =>
  (await word(page, menu).getAttribute("aria-expanded")) === "true";
/** Whether the cursor is on it. */
const hasCursor = (at: Locator): Promise<boolean> =>
  at.evaluate((element) => {
    const root = element.getRootNode() as Document | ShadowRoot;
    return element === root.activeElement;
  });
/** Whether the menu that is open is in the window, to its left and right edges. */
async function openInside(page: Page, menu: string, width: number) {
  const box = await page.locator(id(menu)).evaluate((host) => {
    const inner = host.shadowRoot?.querySelector('[data-id="pop"]');
    const { left, right } = (inner ?? host).getBoundingClientRect();
    return { left, right };
  });
  assert.ok(box.left >= -1, `${String(width)}: ${String(box.left)} left`);
  assert.ok(
    box.right <= width + 1,
    `${String(width)}: ${String(box.right)} right`
  );
}

describe("the seats bar, walked", () => {
  const chrome = useChrome();

  it("ELECT-5.16: by key, Build opens on its first row, the arrows move, and Escape closes it with the cursor back on its word", () =>
    chrome.walked(DESK, async (page) => {
      await assigned(page);
      const build = word(page, "build-menu");
      await build.focus();
      await page.keyboard.press("Enter");
      assert.ok(await isOpen(page, "build-menu"));
      await page.waitForTimeout(300);
      // The rows of Build, in the order it was drawn: placed and Why open rows beside it, then its own.
      const on = async (name: RegExp): Promise<void> => {
        const said = (await focused(page)).replace(/\s+/g, " ");
        assert.match(said, name);
      };
      await on(/^BUTTON .*placed/);
      await page.keyboard.press("ArrowDown");
      await on(/^BUTTON Why/);
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("End");
      await on(/^BUTTON Clear/);
      await picture(page, "build-open-1440");
      await page.keyboard.press("Escape");
      assert.equal(await isOpen(page, "build-menu"), false);
      assert.ok(await hasCursor(build), await focused(page));
      // Arrow Up on the word opens it on the last row.
      await page.keyboard.press("ArrowUp");
      assert.ok(await isOpen(page, "build-menu"));
      await on(/^BUTTON Clear/);
      await page.keyboard.press("Tab");
      assert.equal(await isOpen(page, "build-menu"), false);
    }));

  it("a menu's own shadow holds what its word points at: aria-controls finds the box, the box holds role menu, and the rows are slotted into it", () =>
    chrome.walked(DESK, async (page) => {
      await assigned(page);
      for (const menu of ["build-menu", "primary"]) {
        const host = page.locator(id(menu));
        await word(page, menu).click();
        assert.ok(await isOpen(page, menu), menu);
        const found = await host.evaluate((element) => {
          const root = element.shadowRoot;
          const button = root?.querySelector('[data-id="button"]');
          const controls = button?.getAttribute("aria-controls") ?? "";
          const box = root?.getElementById(controls) ?? null;
          const menuBox = box?.querySelector('[role="menu"]') ?? null;
          const slot = menuBox?.querySelector("slot");
          return {
            expanded: button?.getAttribute("aria-expanded"),
            controls,
            box: box !== null,
            shown: box !== null && !box.hasAttribute("hidden"),
            menu: menuBox !== null,
            rows: slot?.assignedElements({ flatten: true }).length ?? 0,
            // Not found from the page's own tree: the id is the menu's, not the page's.
            outside: element.ownerDocument.getElementById(controls) === null
          };
        });
        assert.deepEqual(
          { ...found, rows: found.rows > 0 },
          {
            expanded: "true",
            controls: "pop",
            box: true,
            shown: true,
            menu: true,
            rows: true,
            outside: true
          },
          menu
        );
        await page.keyboard.press("Escape");
        assert.equal(await isOpen(page, menu), false, menu);
      }
    }));

  it("a press anywhere else closes a menu, and so does another opening; its rows are the ones it was drawn with", () =>
    chrome.walked(DESK, async (page) => {
      await assigned(page);
      await word(page, "build-menu").click();
      assert.ok(await isOpen(page, "build-menu"));
      await page.locator(id("work")).click({ position: { x: 5, y: 5 } });
      assert.equal(await isOpen(page, "build-menu"), false);
      await word(page, "build-menu").click();
      await word(page, "primary").click();
      assert.equal(await isOpen(page, "build-menu"), false);
      assert.ok(await isOpen(page, "primary"));
      await picture(page, "primary-open-1440");
      // The same menu, opened again, has the same rows: nothing is drawn twice.
      const rows = page.locator(`${id("primary")} [data-value]`);
      const was = await rows.count();
      await page.keyboard.press("Escape");
      await word(page, "primary").click();
      assert.equal(await rows.count(), was);
      assert.equal(await page.locator(id("primary")).count(), 1);
      // Nothing is left open: a menu's words are checked as the page's.
      await page.keyboard.press("Escape");
    }));

  it("Versions and Download, rows inside a row of the menu: Right opens one on its first row, Escape closes it back on its row", () =>
    chrome.walked(DESK, async (page) => {
      await assigned(page);
      await page.locator(id("primary")).first().click();
      await page.locator(id("finalize")).click();
      await page
        .locator(id("status"))
        .getByText(/Finalized/)
        .waitFor();
      await word(page, "primary").focus();
      await page.keyboard.press("Enter");
      const sub = page.locator(`${id("versions")} > [data-id="button"]`);
      await sub.focus();
      await page.keyboard.press("ArrowRight");
      assert.equal(await sub.getAttribute("aria-expanded"), "true");
      await picture(page, "versions-open-1440");
      await page.keyboard.press("Escape");
      assert.equal(await sub.getAttribute("aria-expanded"), "false");
      assert.ok(await hasCursor(sub), await focused(page));
      assert.ok(await isOpen(page, "primary"));
      const download = page.locator(`${id("download")} > [data-id="button"]`);
      await download.focus();
      await page.keyboard.press("ArrowRight");
      assert.equal(await page.locator(id("download-rosters")).count(), 1);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      assert.equal(await isOpen(page, "primary"), false);
      assert.ok(await hasCursor(word(page, "primary")), await focused(page));
    }));

  for (const size of [DESK, PHONE]) {
    it(`keeps Build and the main button's menus inside the window at ${String(size.width)}`, () =>
      chrome.walked(size, async (page) => {
        await assigned(page);
        for (const menu of ["build-menu", "primary"]) {
          await word(page, menu).click();
          await page.waitForTimeout(300);
          await openInside(page, menu, size.width);
          await picture(page, `${menu}-${String(size.width)}`);
          await page.keyboard.press("Escape");
        }
      }));
  }
});
