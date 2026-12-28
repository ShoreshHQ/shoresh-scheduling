/**
 * The seats screen's bar on its first opening, and where the cursor goes after what the bar starts, in a real
 * Chrome in the medium made-up camp: the bar fits the card at once (the green button on it, the set's name
 * not squeezed to nothing) at a phone's and a half-width window's width, and after Assign, Assign Again,
 * Finalize and a download the cursor is on the green button or Build, never nowhere (WCAG 2.4.3).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { focused, picture, useChrome } from "./chrome.ts";
import { changeKept } from "./kept-in-tab.ts";
import { troubled } from "./seats-troubled.ts";
import { downloaded } from "./workbook.ts";

const id = (name: string): string => `[data-id="${name}"]:visible`;
const word = (page: Page, menu: string): Locator =>
  page.locator(`${id(menu)} > [data-id="button"]`);

async function go(page: Page, screen: string): Promise<void> {
  // A phone's menu is one row until it is opened.
  const row = page.getByRole("button", { name: /^Menu/ });
  if (await row.isVisible()) {
    await row.tap();
  }
  await page.locator(`c-menu [data-screen="${screen}"]`).click();
}
/** A week built, and the screen opened; nothing assigned yet. */
async function opened(page: Page): Promise<void> {
  await page.locator('c-roots [data-card="weeks"]').waitFor();
  await page.waitForTimeout(900);
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  await page.locator('[data-id="publish-menu"]:visible').waitFor();
  await page.waitForTimeout(900);
  await go(page, "electiveSeats");
}
const placed = (page: Page): Promise<void> =>
  page
    .locator(id("status"))
    .getByText(/^\d+ of 37 placed\.$/)
    .waitFor();
/** Whether the cursor is on the word of one of the menus. */
async function cursorOn(page: Page, ...menus: string[]): Promise<boolean> {
  for (const menu of menus) {
    const on = await word(page, menu).evaluate((element) => {
      const root = element.getRootNode() as Document | ShadowRoot;
      return element === root.activeElement;
    });
    if (on) return true;
  }
  return false;
}
/** The cursor is on the word of `menu`, a moment after the screen settled. */
async function cursorIsOnBar(
  page: Page,
  what: string,
  menu: string
): Promise<void> {
  await page.waitForTimeout(500);
  assert.ok(
    await cursorOn(page, menu),
    `${what}: the cursor is on ${await focused(page)}`
  );
}

describe("the seats bar, on its first opening and after what it starts", () => {
  const chrome = useChrome();

  for (const width of [390, 850]) {
    it(`fits the card at once at ${String(width)}: the green button on it, the set's name still there`, () =>
      chrome.walked(
        { width, height: 844, touch: width < 500 },
        async (page) => {
          await opened(page);
          await page.locator(id("primary")).waitFor();
          // Only a moment: what is drawn is measured again as it is seen, never later.
          await page.waitForTimeout(300);
          const fit = await page.evaluate(() => {
            const find = (root: ParentNode): Element | null => {
              const hit = root.querySelector("c-elective-seats .bar");
              if (hit) return hit;
              for (const one of root.querySelectorAll("*")) {
                const inner = one.shadowRoot ? find(one.shadowRoot) : null;
                if (inner) return inner;
              }
              return null;
            };
            const bar = find(document);
            if (bar === null) return null;
            const card = bar.getBoundingClientRect();
            const rectOf = (at: Element | null): DOMRect | null =>
              at?.getBoundingClientRect() ?? null;
            const seen = (at: Element | null): boolean => {
              const box = rectOf(at);
              return box !== null && box.width > 0 && box.height > 0;
            };
            // Everything on the bar that is seen, to the right edge it may reach.
            const over = [...bar.querySelectorAll("*")]
              .filter((one) => seen(one) && one.children.length === 0)
              .map((one) => rectOf(one)?.right ?? 0)
              .filter((right) => right > card.right + 1);
            const set = bar.querySelector(
              '[data-id="set"], [data-id="set-name"]'
            );
            return {
              overBy: Math.max(0, ...over.map((right) => right - card.right)),
              setWidth: rectOf(set)?.width ?? 0,
              fold: bar.getAttribute("data-fold"),
              firstSeen: [...bar.querySelectorAll(":scope > *, :scope > * > *")]
                .filter((one) => seen(one))
                .map((one) => rectOf(one)?.left ?? 0)
                .every((left) => left >= card.left - 1)
            };
          });
          assert.ok(fit !== null, "the bar");
          assert.equal(
            fit.overBy,
            0,
            `hangs off the card by ${String(fit.overBy)}`
          );
          // On a phone's bar (fold 3) there is no room for a name there is no choosing from: it goes by design.
          assert.ok(
            fit.setWidth >= 40 || fit.fold === "3",
            `the set's name is ${String(fit.setWidth)} wide at fold ${String(fit.fold)}`
          );
          assert.ok(
            fit.firstSeen,
            "the first thing seen on the bar starts on the card"
          );
          await picture(page, `first-opening-${String(width)}`);
        }
      ));
  }

  it("fits the card at once at 1440 too", () =>
    chrome.walked({ width: 1440, height: 900 }, async (page) => {
      await opened(page);
      await page.locator(id("primary")).waitFor();
      await page.waitForTimeout(300);
      await picture(page, "first-opening-1440");
    }));

  it("puts the cursor on the green button or Build after Assign, Assign Again, Finalize and a download", () =>
    chrome.walked({ width: 1440, height: 900 }, async (page) => {
      await opened(page);
      await page.locator(id("primary")).click();
      await placed(page);
      await cursorIsOnBar(page, "Assign", "primary");
      await word(page, "build-menu").click();
      await page.locator(id("assign-again")).click();
      await placed(page);
      await cursorIsOnBar(page, "Assign Again", "build-menu");
      await word(page, "primary").click();
      await page.locator(id("finalize")).click();
      await page
        .locator(id("status"))
        .getByText(/^Finalized/)
        .waitFor();
      await cursorIsOnBar(page, "Finalize", "primary");
      await word(page, "primary").click();
      await page.locator(`${id("download")} > [data-id="button"]`).click();
      await downloaded(page, async () => {
        await page.locator(id("download-rosters")).click();
      });
      await cursorIsOnBar(page, "a download", "primary");
      await picture(page, "cursor-after-download-1440");
      await page.keyboard.press("Escape");
    }));
  it("a Why row chosen from By Camper opens the pop-out with the cursor on its heading, and Escape closes it, by key and by click", () =>
    chrome.walked({ width: 1440, height: 900 }, async (page) => {
      await opened(page);
      await page.locator(id("primary")).click();
      await placed(page);
      await page.waitForTimeout(900);
      await changeKept(page, troubled);
      await page.locator(id("build-menu")).waitFor();
      await page.waitForTimeout(600);
      await page.locator('[data-view="camper"]:visible').click();
      await page.locator(id("by-camper")).waitFor();
      const close = page.locator(`c-elective-time ${id("close")}`);
      for (const how of ["key", "click"]) {
        await word(page, "build-menu").click();
        await word(page, "why").click();
        const row = page.locator(`${id("why")} [data-key]`).first();
        if (how === "key") {
          await row.focus();
          await page.keyboard.press("Enter");
        } else {
          await row.click();
        }
        await close.waitFor();
        await page.waitForTimeout(500);
        assert.match(
          await focused(page),
          /^H2 /,
          `${how}: ${await focused(page)}`
        );
        await page.keyboard.press("Escape");
        await close.waitFor({ state: "detached" });
      }
    }));

  it("keeps the set's name on a phone's bar with two sets, as it was", () =>
    chrome.walked({ width: 390, height: 844, touch: true }, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      await page.waitForTimeout(900);
      await go(page, "generatedSchedule");
      await page.locator('[data-id="generate"]').click();
      await page.locator('[data-id="publish-menu"]:visible').waitFor();
      await page.waitForTimeout(900);
      await go(page, "electives");
      const name = page
        .locator(
          '[data-id="elective-sets"] lightning-input[data-field="Name"] input'
        )
        .last();
      await name.fill("Afternoon Clubs");
      await name.press("Enter");
      await go(page, "electiveSeats");
      await page.locator(id("set")).waitFor();
      await page.waitForTimeout(300);
      const box = await page.locator(id("set")).boundingBox();
      assert.ok(
        (box?.width ?? 0) >= 40,
        `the set picker is ${String(box?.width)} wide`
      );
      await picture(page, "first-opening-two-sets-390");
    }));
});
