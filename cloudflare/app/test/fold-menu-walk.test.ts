/**
 * The left menu folded to its icons on a schedule screen, full on a setup screen (Greg, 2026-12-30),
 * and the bar above the schedule spread across the width. Pictures at 1440 for Greg.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
        // The bar's groups are spread: the widest gap between two parts is under three times the narrowest.
        const gaps = await page
          .locator(
            '[data-id="generated-schedule"]:visible .bar > .bar-part:not([hidden])'
          )
          .evaluateAll((parts) => {
            const kids = parts.map((part) =>
              [...part.children].filter(
                (child) => !child.classList.contains("scheduler-rail-line")
              )
            );
            const boxes = kids.map((list) => {
              const rects = list.map((child) => child.getBoundingClientRect());
              return {
                left: Math.min(...rects.map((r) => r.left)),
                right: Math.max(...rects.map((r) => r.right))
              };
            });
            return boxes
              .slice(1)
              .map((box, i) => box.left - (boxes[i]?.right ?? 0));
          });
        await picture(page, "fold-schedule-folded-1440");
        assert.ok(
          Math.max(...gaps) < 3 * Math.min(...gaps),
          JSON.stringify(gaps)
        );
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
