/**
 * The left menu folded to its icons on a schedule screen, full on a setup screen (Greg, 2026-12-30),
 * and the bar above the schedule spread across the width. Pictures at 1440 for Greg.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { focused, picture, resize, useChrome, type Size } from "./chrome.ts";
import { menuGo } from "./menu-go.ts";

const DESK: Size = { width: 1440, height: 900 };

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
const groups = (
  page: Page,
  rail = '[data-id="generated-schedule"]:visible [data-id="rail"]'
): Promise<{ left: number; right: number }[]> =>
  page.locator(rail).evaluate((bar) => {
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
    // Every part in the bar, in order, wherever a page drew it (inside a place of its own too), and
    // not inside another.
    const all = [...bar.querySelectorAll(".bar-part")]
      .filter(
        (part) =>
          !part.hasAttribute("hidden") &&
          part.parentElement?.closest(".bar-part") == null &&
          getComputedStyle(part).display !== "none"
      )
      .map((part) => {
        // The words themselves (and icons), not the room round them.
        const boxes = marks(part)
          .filter(shown)
          .flatMap((one) => {
            // The green button is its fill and the room it keeps for a longer word ("Published",
            // "Finalized"), so nothing moves.
            const green = one.closest(".scheduler-item_primary");
            if (green) {
              // The room round it (Elective Seats' .primary-room, or Publish's menu, across its
              // component's edge).
              for (let at: Element | null = green; at;) {
                if (
                  at.tagName === "C-PUBLISH-MENU" ||
                  at.classList.contains("primary-room")
                ) {
                  return [at.getBoundingClientRect()];
                }
                const root = at.getRootNode();
                at =
                  at.parentElement ??
                  (root instanceof ShadowRoot ? root.host : null);
              }
              return [green.getBoundingClientRect()];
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
          for (const width of [1440, 1280] as const) {
            await resize(page, { width, height: 900 });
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

describe("the folded menu's Update to Match Setup", () => {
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
});

describe("a message in the bar's last gap, two lines (Greg, 2026-12-30: even gaps)", () => {
  const chrome = useChrome();

  it("reads short ones whole, cuts a long one with its whole text a keyboard stop away, and keeps a button whole", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await menuGo(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        const within = page.locator('[data-id="generated-schedule"]:visible');
        const cells = within.locator("c-schedule-grid [data-cell]");
        await cells.first().waitFor();
        await page.waitForTimeout(500);
        const before = await groups(page);
        const place = within.locator('[data-id="messages"]');
        // Short: whole.
        await cells.nth(12).focus();
        await page.keyboard.press("ControlOrMeta+c");
        const short = place
          .locator('[data-id="words"]')
          .filter({ hasText: /^Copied / })
          .first();
        await short.waitFor();
        await page.waitForTimeout(300);
        assert.equal(
          await short.evaluate(
            (one) =>
              one.scrollWidth <= one.clientWidth &&
              one.scrollHeight <= one.clientHeight + 1
          ),
          true,
          "a short one is whole on its two lines"
        );
        assert.deepEqual(await groups(page), before);
        await picture(page, "message-short-1440");
        // The longest the week says: cut, its whole text on keyboard focus.
        // A real sentence of the week's (a length changed past its bunk), with long names: more than
        // two lines in the place.
        const long =
          "Arts & Crafts can only change length within Cardinals, Day 1.";
        await within
          .locator("c-week-editor")
          .evaluate(
            (editor: HTMLElement & { say(words: string): void }, words) => {
              editor.say(words);
            },
            long
          );
        const words = place
          .locator('[data-id="words"]')
          .filter({ hasText: long })
          .first();
        await words.waitFor();
        await page.waitForTimeout(300);
        assert.deepEqual(await groups(page), before);
        const cut = await words.evaluate(
          (one) =>
            one.scrollWidth > one.clientWidth ||
            one.scrollHeight > one.clientHeight + 1
        );
        assert.equal(cut, true, "the long one is cut");
        assert.equal(await words.getAttribute("tabindex"), "0");
        await words.focus();
        const whole = place.locator('[data-id="whole"]');
        await whole.waitFor();
        assert.equal(await whole.textContent(), long);
        // The whole words stay inside the window.
        const tip = await whole.boundingBox();
        assert.ok(
          tip && tip.x >= 0 && tip.x + tip.width <= DESK.width - 8,
          JSON.stringify(tip)
        );
        await picture(page, "message-long-1440");
        // Its two lines never make the bar taller, on a narrower window too.
        const rail = within.locator('[data-id="rail"]');
        for (const width of [1440, 1024] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(400);
          const tall = await rail.evaluate(
            (bar) => bar.getBoundingClientRect().height
          );
          await within
            .locator("c-week-editor")
            .evaluate((editor: HTMLElement & { clearNotice(): void }) => {
              editor.clearNotice();
            });
          await page.waitForTimeout(300);
          const without = await rail.evaluate(
            (bar) => bar.getBoundingClientRect().height
          );
          assert.ok(
            Math.abs(tall - without) < 0.5,
            `${String(width)}: ${String(tall)} ${String(without)}`
          );
          await within
            .locator("c-week-editor")
            .evaluate(
              (editor: HTMLElement & { say(words: string): void }, words) => {
                editor.say(words);
              },
              long
            );
          await words.waitFor();
        }
        await resize(page, DESK);
        await page.waitForTimeout(400);
        await page.keyboard.press("Escape");
        // With a button (a rainy day's Undo): whole in its place on two lines, or else whole at the
        // window's foot with its button (WEEK-6.4; Greg, 2026-12-30); the bar never changes for it.
        for (const width of [1440, 1024] as const) {
          await resize(page, { width, height: 900 });
          await page.waitForTimeout(400);
          const was = await groups(page);
          await within
            .locator('[data-id="build-menu"] [data-id="button"]')
            .first()
            .click();
          await within
            .locator('[data-id="build-menu"] [data-id="rainy-day"]')
            .click();
          await within
            .locator('[data-id="build-menu"] [data-id^="rainy-day-"]')
            .first()
            .click();
          const notice = within.locator('[data-id="tool-notice"]');
          await notice.waitFor();
          await page.waitForTimeout(500);
          assert.deepEqual(await groups(page), was, String(width));
          const said = notice.locator('[data-id="words"]');
          assert.equal(
            await said.evaluate(
              (one) =>
                one.scrollWidth <= one.clientWidth &&
                one.scrollHeight <= one.clientHeight + 1
            ),
            true,
            `${String(width)}: its words are whole`
          );
          const box = await notice.boundingBox();
          const undo = await notice.locator("button").boundingBox();
          assert.ok(
            box &&
              undo &&
              undo.x >= box.x - 1 &&
              undo.x + undo.width <= box.x + box.width + 1,
            `${String(width)}: its button whole`
          );
          assert.ok(
            box.x >= 0 &&
              box.x + box.width <= width &&
              box.y + box.height <= 900
          );
          // Cut on the bar at these widths, so it is at the foot.
          assert.equal(
            await notice.getAttribute("data-foot"),
            "",
            `${String(width)}: at the foot`
          );
          await picture(page, `message-button-${String(width)}`);
          // Its button is next after Edit by key, as it is read.
          await within
            .locator('[data-id="edit-menu"] [data-id="button"]')
            .focus();
          await page.keyboard.press("Tab");
          assert.match(await focused(page), /^BUTTON\s.*Undo$/, String(width));
          // Scrolled to the end, no cell of the last row is under it.
          await page.mouse.wheel(0, 5000);
          await page.waitForTimeout(300);
          const top = (await notice.boundingBox())?.y ?? 0;
          const bottoms = await cells.evaluateAll((all) =>
            all.map((cell) => cell.getBoundingClientRect().bottom)
          );
          assert.ok(
            Math.max(...bottoms) <= top + 1,
            `${String(width)}: ${String(Math.max(...bottoms))} under ${String(top)}`
          );
          await page.mouse.wheel(0, -5000);
          // Undo puts the day back, and the message goes.
          await notice.locator("button").click();
          await notice.waitFor({ state: "detached" });
        }
        await resize(page, DESK);
      },
      { at: "try/medium/" }
    ));
});

describe("Elective Seats' bar, spread as every schedule bar is", () => {
  const chrome = useChrome();

  it("shares the free width evenly between its groups, folded and open", () =>
    chrome.walked(
      DESK,
      async (page) => {
        // Seats need a built week.
        await menuGo(page, "generatedSchedule");
        await page.locator('[data-id="generate"]').click();
        await page.locator('[data-id="publish-menu"]:visible').waitFor();
        await page.waitForTimeout(900);
        await menuGo(page, "electiveSeats");
        await page.locator('[data-id="primary"]:visible').click();
        await page
          .locator('[data-id="status"]:visible')
          .getByText(/^\d+ of \d+ placed\.$/)
          .waitFor();
        const rail = 'c-elective-seats [data-id="rail"]:visible';
        for (const open of [false, true]) {
          if (open) {
            await page.locator('c-menu [data-id="menu-open"]').click();
            await page.locator('c-menu [data-id="menu-fold"]').waitFor();
          }
          for (const width of [1440, 1280] as const) {
            await resize(page, { width, height: 900 });
            await page.waitForTimeout(500);
            await picture(
              page,
              `seats-${open ? "open" : "folded"}-${String(width)}`
            );
            const all = await groups(page, rail);
            const gaps = gapsOf(all);
            const at = `${open ? "open" : "folded"} ${String(width)}: ${JSON.stringify(gaps)} ${JSON.stringify(all)}`;
            // Week, set, views, Build and Edit, Finalize: the last is the main button.
            assert.equal(all.length, 5, at);
            const main = await page
              .locator(`${rail} .scheduler-item_primary`)
              .first()
              .boundingBox();
            assert.ok(
              main && main.x + main.width <= (all.at(-1)?.right ?? 0) + 1,
              at
            );
            assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 6, at);
            if (!open && width === 1440) {
              await picture(page, "seats-spread-1440");
            }
          }
        }
      },
      { at: "try/medium/" }
    ));
});
