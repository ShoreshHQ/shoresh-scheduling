/**
 * The left menu folded to its icons on a schedule screen, full on a setup screen (Greg, 2026-12-30),
 * and the bar above the schedule spread across the width. Pictures at 1440 for Greg.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, useChrome } from "./chrome.ts";
import { menuGo } from "./menu-go.ts";

const DESK = { width: 1440, height: 900 };

describe("the left menu, folded on a schedule screen", () => {
  const chrome = useChrome();

  it("opens folded on Generated Schedule, opens full from its arrow, and is full on a setup screen", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await menuGo(page, "generatedSchedule");
        const folded = page.locator('c-menu [data-id="folded"]');
        await folded.waitFor();
        await page.locator('[data-id="generate"]').click();
        await page
          .locator(
            '[data-id="generated-schedule"]:visible c-schedule-grid [data-cell]'
          )
          .first()
          .waitFor();
        await page.waitForTimeout(500);
        // Narrow: no wider than an icon and its inset.
        const width = await folded.evaluate(
          (nav) => nav.getBoundingClientRect().width
        );
        assert.ok(width < 80, String(width));
        // The screen shown is raised; Manual Build names itself on hover.
        assert.equal(
          await folded
            .locator('[data-screen="generatedSchedule"]')
            .getAttribute("aria-current"),
          "page"
        );
        await folded.locator('[data-screen="manualBuild"]').hover();
        await page.waitForTimeout(200);
        assert.equal(
          await folded
            .locator('[data-screen="manualBuild"] .fold-tip')
            .isVisible(),
          true
        );
        await picture(page, "fold-schedule-folded-1440");
        // By keyboard: the arrow opens the full menu, the cursor on its arrow that folds it again.
        await page.locator('c-menu [data-id="menu-open"]').focus();
        await page.keyboard.press("Enter");
        await page.locator('c-menu [data-id="menu-fold"]').waitFor();
        assert.equal(
          await page.evaluate(() => {
            let at: Element | null = document.activeElement;
            while (at?.shadowRoot?.activeElement) {
              at = at.shadowRoot.activeElement;
            }
            return at?.getAttribute("data-id");
          }),
          "menu-fold"
        );
        await page.waitForTimeout(300);
        await picture(page, "fold-schedule-open-1440");
        await page.keyboard.press("Enter");
        await folded.waitFor();
        // A setup screen: the full menu, as before.
        await menuGo(page, "activities");
        await page.locator('c-menu [data-id="menu-fold"]').waitFor();
        await page.waitForTimeout(300);
        await picture(page, "fold-setup-1440");
        assert.equal(await folded.count(), 0);
      },
      { at: "try/medium/" }
    ));
});

/**
 * Each group on the bar, as drawn: the union of what shows inside each of the bar's parts (looking
 * inside components), Edit counted with Build. The message's place is not a group.
 */
const groups = (page: Page): Promise<{ left: number; right: number }[]> =>
  page
    .locator('[data-id="generated-schedule"]:visible [data-id="rail"]')
    .evaluate((bar) => {
      const shown = (one: Element): boolean => {
        let at: Element | null = one;
        while (at !== null && at !== bar) {
          const style = getComputedStyle(at);
          // Visibility is inherited, and a child may show inside a hidden one (a kept widest word).
          if (
            style.display === "none" ||
            (at === one && style.visibility === "hidden")
          ) {
            return false;
          }
          const root = at.getRootNode();
          at =
            at.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
        }
        const box = one.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      };
      /** What is drawn: words and icons, inside components too. */
      const marks = (root: Element | ShadowRoot): Element[] =>
        [...root.querySelectorAll("*")].flatMap((one) => [
          ...(one.shadowRoot ? marks(one.shadowRoot) : []),
          // What the page puts in the bar through a slot (the week and Publish).
          ...(one instanceof HTMLSlotElement
            ? one
                .assignedElements({ flatten: true })
                .flatMap((put) => [
                  ...(put.shadowRoot ? marks(put.shadowRoot) : []),
                  ...marks(put)
                ])
            : []),
          ...((one instanceof SVGSVGElement ||
            [...one.childNodes].some(
              (node) => node.nodeType === 3 && node.textContent?.trim()
            )) &&
          !one.closest(".scheduler-rail-line")
            ? [one]
            : [])
        ]);
      const all = [...bar.children]
        .filter(
          (part) =>
            part.classList.contains("bar-part") && !part.hasAttribute("hidden")
        )
        .map((part) => {
          // The words themselves (and icons), not the room round them.
          const boxes = marks(part)
            .filter(shown)
            .flatMap((one) => {
              // The green button is its fill and the room it keeps for "Published" (nothing moves).
              const green = one.closest(".scheduler-item_primary");
              if (green) {
                // The menu round it, across its component's edge.
                let kept: Element = green;
                for (let at: Element | null = green; at;) {
                  if (at.tagName === "C-PUBLISH-MENU") {
                    kept = at;
                    break;
                  }
                  const root = at.getRootNode();
                  at =
                    at.parentElement ??
                    (root instanceof ShadowRoot ? root.host : null);
                }
                return [kept.getBoundingClientRect()];
              }
              return one instanceof SVGSVGElement
                ? [one.getBoundingClientRect()]
                : [...one.childNodes]
                    .filter(
                      (node) => node.nodeType === 3 && node.textContent?.trim()
                    )
                    .map((node) => {
                      const range = document.createRange();
                      range.selectNodeContents(node);
                      return range.getBoundingClientRect();
                    });
            })
            .filter((box) => box.width > 0);
          return {
            edit: !!part.querySelector(':scope > [data-id="edit-menu"]'),
            left: Math.round(Math.min(...boxes.map((box) => box.left))),
            right: Math.round(Math.max(...boxes.map((box) => box.right)))
          };
        })
        .filter((one) => Number.isFinite(one.left));
      const joined: { left: number; right: number }[] = [];
      for (const one of all) {
        const last = joined.at(-1);
        if (one.edit && last) {
          last.right = one.right;
        } else {
          joined.push({ left: one.left, right: one.right });
        }
      }
      return joined;
    });

const gapsOf = (all: readonly { left: number; right: number }[]): number[] =>
  all.slice(1).map((one, at) => one.left - (all[at]?.right ?? 0));

describe("the bar above a schedule, spread (Greg, 2026-12-30)", () => {
  const chrome = useChrome();

  it("shares the free width evenly between its groups, folded and open, and a message moves nothing", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await menuGo(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        const cells = page.locator(
          '[data-id="generated-schedule"]:visible c-schedule-grid [data-cell]'
        );
        await cells.first().waitFor();
        for (const open of [false, true]) {
          if (open) {
            await page.locator('c-menu [data-id="menu-open"]').click();
            await page.locator('c-menu [data-id="menu-fold"]').waitFor();
          }
          for (const width of [1440, 1280]) {
            await page.setViewportSize({ width, height: 900 });
            await page.waitForTimeout(500);
            const before = await groups(page);
            const gaps = gapsOf(before);
            const at = `${open ? "open" : "folded"} ${String(width)}: ${JSON.stringify(gaps)} ${JSON.stringify(before)}`;
            // Week, days, views, Build and Edit, Publish.
            assert.equal(before.length, 5, at);
            assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 6, at);
            if (!open && width === 1440) {
              await picture(page, "spread-folded-1440");
            }
            // A message: in the last gap, whole, and nothing moves.
            await cells.nth(12).focus();
            await page.keyboard.press("ControlOrMeta+c");
            // The note's own words, inside it: cut, they would end in "…".
            const said = page
              .locator(
                '[data-id="generated-schedule"]:visible [data-id="messages"] [data-id="words"]'
              )
              .filter({ hasText: /^Copied / })
              .first();
            await said.waitFor();
            assert.deepEqual(await groups(page), before, at);
            assert.ok(
              await said.evaluate(
                (words) => words.scrollWidth <= words.clientWidth + 1
              ),
              at
            );
            if (!open && width === 1440) {
              await picture(page, "spread-folded-1440-message");
            }
            await page.keyboard.press("Escape");
          }
        }
      },
      { at: "try/medium/" }
    ));
});

describe("the folded menu's Update to Match Setup, and a phone", () => {
  const chrome = useChrome();

  it("shows Update to Match Setup folded once the week no longer matches setup, and keeps the bar's groups where they were", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await menuGo(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        const cells = page.locator(
          '[data-id="generated-schedule"]:visible c-schedule-grid [data-cell]'
        );
        await cells.first().waitFor();
        await page.waitForTimeout(500);
        const before = await groups(page);
        // A fixed activity taken out by hand: the week no longer matches setup.
        await cells.filter({ hasText: "Lunch" }).first().focus();
        await page.keyboard.press("Delete");
        await page.locator('c-menu [data-id="menu-update-to-match"]').waitFor();
        assert.equal(
          await page.locator('c-menu [data-id="folded"]').count(),
          1
        );
        await page.waitForTimeout(500);
        assert.deepEqual(await groups(page), before);
        await picture(page, "spread-folded-1440-update");
      },
      { at: "try/medium/" }
    ));

  it("never folds on a phone", () =>
    chrome.walked(
      { width: 390, height: 844 },
      async (page) => {
        await page.locator('c-roots [data-card="weeks"]').waitFor();
        await page.getByRole("button", { name: /^Menu/ }).click();
        await menuGo(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        await page
          .locator(
            '[data-id="generated-schedule"]:visible c-schedule-grid [data-cell]'
          )
          .first()
          .waitFor();
        await page.waitForTimeout(500);
        assert.equal(
          await page.locator('c-menu [data-id="folded"]').count(),
          0
        );
        await picture(page, "spread-390");
      },
      { at: "try/medium/" }
    ));
});
