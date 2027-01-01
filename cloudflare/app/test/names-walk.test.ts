/** Names a person reads, in a real browser: whole words, in view, and never one over another. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { picture, useChrome } from "./chrome.ts";
import { go, weekOn } from "./week-screens.ts";

/** Every word drawn over two lines, in the cells of a schedule. */
const brokenWords = (within: Locator): Promise<string[]> =>
  within.locator("c-schedule-grid .cell-name").evaluateAll((names) =>
    names.flatMap((name) => {
      const text = name.firstChild;
      const words = [...(text?.textContent ?? "").matchAll(/\S+/g)];
      return words.flatMap((word) => {
        const range = document.createRange();
        if (text === null) {
          return [];
        }
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const lines = new Set(
          [...range.getClientRects()].map(({ top }) => Math.round(top))
        );
        return lines.size > 1 ? [word[0]] : [];
      });
    })
  );

async function built(page: Page) {
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  const week = weekOn(page, "generated-schedule");
  await week.cells.first().waitFor();
  return week;
}

/** The names cut with "…" in a schedule, each with how many cells it is cut in. */
const cutNames = (within: Locator): Promise<Record<string, number>> =>
  within.locator("c-schedule-grid .cell-name").evaluateAll((names) => {
    const cut: Record<string, number> = {};
    for (const name of names) {
      if (name.scrollWidth > name.clientWidth && name.clientWidth > 1) {
        const text = name.textContent;
        cut[text] = (cut[text] ?? 0) + 1;
      }
    }
    return cut;
  });

describe("names, walked", () => {
  const chrome = useChrome();

  it("are never broken inside a word, from a small window to a large one", () =>
    chrome.walked({ width: 1440, height: 900 }, async (page) => {
      const { within } = await built(page);
      for (const width of [900, 1440, 1920, 2560]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(300);
        assert.deepEqual(await brokenWords(within), [], String(width));
      }
    }));

  it("of an all-camp row stay in the middle of what is in view, however far it is scrolled", () =>
    chrome.walked(
      { width: 900, height: 900 },
      async (page) => {
        const { out } = await built(page);
        await out.publish();
        const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]');
        await yes.or(out.published).first().waitFor();
        if (await yes.isVisible()) {
          await yes.click();
        }
        await out.published.waitFor();
        await go(page, "schedules");
        const name = page.locator(".cell_slim .cell-said:visible").first();
        await name.waitFor();
        // A phone's width, where even a small camp's bunks need scrolling.
        await page.setViewportSize({ width: 390, height: 844 });
        for (const [at, scrolled] of [
          ["start", 0],
          ["middle", 200],
          ["end", 9999]
        ] as const) {
          const { word, view, moved } = await name.evaluate((said, left) => {
            const scroller = said.closest(".below");
            if (scroller !== null) {
              scroller.scrollLeft = left;
            }
            const [one, all] = [said, scroller ?? said].map((each) =>
              each.getBoundingClientRect()
            );
            return {
              word: [one?.left ?? 0, one?.right ?? 0] as const,
              view: [all?.left ?? 0, all?.right ?? 0] as const,
              moved: scroller?.scrollLeft ?? 0
            };
          }, scrolled);
          assert.equal(moved > 0, scrolled > 0, "it scrolls");
          await picture(page, `all-camp-row-${at}`);
          const off = (word[0] + word[1]) / 2 - (view[0] + view[1]) / 2;
          assert.ok(
            Math.abs(off) < 120,
            `${at}: ${String(off)} off the middle`
          );
          assert.ok(word[0] >= view[0] && word[1] <= view[1], at);
        }
      },
      { at: "try/small/" }
    ));

  it("too long for their cell show whole once it is pressed, for a finger has no hover", () =>
    chrome.walked({ width: 900, height: 844, touch: true }, async (page) => {
      const { within } = await built(page);
      const cell = within
        .locator(".cell_activity")
        .filter({ hasText: "Basketball" })
        .first();
      const cut = (): Promise<boolean> =>
        cell.locator(".cell-name").evaluate((name) => {
          const { overflow } = getComputedStyle(name);
          return name.scrollWidth > name.clientWidth && overflow === "hidden";
        });
      // Columns narrower than the grid ever draws them, so an everyday word is too long.
      for (const sheet of [".work", ".frame"]) {
        await within.locator(sheet).evaluate((each) => {
          each.style.minWidth = "0";
        });
      }
      assert.equal(await cut(), true);
      await cell.tap();
      await page.waitForTimeout(300);
      await picture(page, "cut-name-pressed");
      assert.equal(await cut(), false);
    }));

  it("of a real camp's week are none of them cut, and the times stay in view as it scrolls", () =>
    chrome.walked(
      { width: 1440, height: 900 },
      async (page) => {
        const { within } = await built(page);
        for (const width of [1920, 1440, 900]) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(300);
          assert.deepEqual(await cutNames(within), {}, String(width));
          const zone = within.locator(".below");
          const moved = await zone.evaluate((each) => {
            each.scrollLeft = 9999;
            return each.scrollLeft;
          });
          const edge = await zone.evaluate(
            (each) => each.getBoundingClientRect().left
          );
          const { left, over } = await within
            .locator(".row-head")
            .first()
            .evaluate((time) => {
              const box = time.getBoundingClientRect();
              const root = time.getRootNode() as ShadowRoot;
              const top = root.elementFromPoint(box.left + 20, box.top + 10);
              return { left: box.left, over: time.contains(top) };
            });
          const off = left - edge;
          await picture(page, `times-in-view-${String(width)}`);
          assert.ok(moved > 0 || width > 900, "it scrolls");
          assert.ok(
            moved === 0 || Math.abs(off) <= 1,
            `${String(off)} from the edge`
          );
          assert.ok(over, "nothing lies over a time");
          const lines = await zone.evaluate((each) => {
            const line = each.querySelector(".scheduler-hairline");
            return (line?.clientWidth ?? 0) >= each.scrollWidth;
          });
          assert.ok(lines, "the line over the drawer runs the whole width");
        }
      },
      { at: "try/medium/" }
    ));

  it("of the bunks stay in view as a tall week scrolls down, on every schedule", () =>
    chrome.walked(
      { width: 1100, height: 560 },
      async (page) => {
        const inView = async (within: Locator, at: string): Promise<void> => {
          const seen = await within.locator(".below").evaluate((zone) => {
            zone.scrollTop = 200;
            const top = zone.getBoundingClientRect().top;
            const grid = zone.querySelector("c-schedule-grid");
            const root = grid?.shadowRoot ?? grid;
            const names = [
              ...(root?.querySelectorAll(".grid_header .head") ?? [])
            ];
            const name = names[2];
            const box = name?.getBoundingClientRect() ?? new DOMRect();
            const over = name?.getRootNode() as ShadowRoot;
            return {
              moved: zone.scrollTop,
              off: box.top - top,
              over: name?.contains(
                over.elementFromPoint(
                  box.left + box.width / 2,
                  box.top + box.height / 2
                )
              ),
              page: document.scrollingElement?.scrollTop
            };
          });
          await picture(page, `bunks-in-view-${at}`);
          assert.ok(seen.moved > 20, `${at}: it scrolls`);
          assert.ok(
            seen.off >= 0 && seen.off <= 4,
            `${at}: ${String(seen.off)}`
          );
          assert.ok(seen.over, `${at}: nothing lies over a name`);
        };
        const { within, out } = await built(page);
        // At rest they lie clear of the first row's edge and focus ring.
        const above = await within
          .locator("c-schedule-grid [data-cell]")
          .first()
          .evaluate((cell) => {
            const head = (cell.getRootNode() as ShadowRoot).querySelector(
              ".grid_header"
            );
            return (
              cell.getBoundingClientRect().top -
              (head?.getBoundingClientRect().bottom ?? 0)
            );
          });
        assert.ok(above >= 2, `${String(above)} above the first row`);
        await inView(within, "generated");
        await page.setViewportSize({ width: 390, height: 560 });
        await page.waitForTimeout(400);
        await inView(within, "generated-390");
        await page.setViewportSize({ width: 1100, height: 560 });
        // The keys bring a cell out from under the names, however tall those are.
        const zone = within.locator(".below");
        const clearOfNames = async (at: string): Promise<number> => {
          const cell = within.locator("c-schedule-grid [data-cell]").nth(25);
          await cell.blur();
          await zone.evaluate((each) => {
            each.scrollTop = 9999;
          });
          await page.waitForTimeout(200);
          await cell.focus();
          const { clear, tall } = await cell.evaluate((each) => {
            const head = (each.getRootNode() as ShadowRoot)
              .querySelector(".grid_header")
              ?.getBoundingClientRect();
            return {
              clear: each.getBoundingClientRect().top - (head?.bottom ?? 0),
              tall: head?.height ?? 0
            };
          });
          await picture(page, `names-over-focus-${at}`);
          assert.ok(clear >= 0, `${at}: ${String(clear)} under the names`);
          return tall;
        };
        const oneLine = await clearOfNames("one-line");
        // Two bunks of one name are two lines each, the division under the name (DIV-1.4).
        await within.locator(".grid_header .head-name").evaluateAll((names) => {
          for (const name of names) {
            const line = name.cloneNode(false) as Element;
            line.className = "head-line";
            line.textContent = name.textContent;
            name.classList.add("head-name_two");
            name.replaceChildren(line, line.cloneNode(true));
          }
        });
        const frame = within.locator("c-schedule-grid .frame-scroll");
        await clearOfNames("two-lines");
        await frame.evaluate((each) => {
          each.style.fontSize = "26px";
        });
        const largest = await clearOfNames("two-lines-200");
        assert.ok(largest > oneLine + 20, "the names are taller");
        await page.reload();
        await within.locator("c-schedule-grid [data-cell]").first().waitFor();
        await page.waitForTimeout(1200);
        await out.publish();
        const yes = page.locator('[data-id="publish-ask"] [data-id="yes"]');
        await yes.or(out.published).first().waitFor();
        if (await yes.isVisible()) {
          await yes.click();
        }
        await out.published.waitFor();
        await go(page, "schedules");
        const saved = page.locator("c-schedules");
        await saved.locator("c-schedule-grid").first().waitFor();
        // No drawer of tiles there: only a shorter window leaves it something to scroll.
        await page.setViewportSize({ width: 1100, height: 440 });
        await page.waitForTimeout(400);
        await inView(saved, "saved");
      },
      { at: "try/medium/" }
    ));

  it("of the activities pass by Filter, which stays in the times' column as they do", () =>
    chrome.walked(
      { width: 900, height: 900 },
      async (page) => {
        const { within } = await built(page);
        const filter = within.locator('[data-id="palette-filter"]');
        const lefts = async () => ({
          zone: (await within.locator(".below").boundingBox())?.x ?? 0,
          filter: (await filter.boundingBox())?.x ?? 0,
          time: (await within.locator(".row-head").nth(1).boundingBox())?.x ?? 0
        });
        const before = await lefts();
        const moved = await within.locator(".below").evaluate((below) => {
          below.scrollLeft = 300;
          return below.scrollLeft;
        });
        await picture(page, "filter-scrolled");
        assert.ok(moved > 100, "it scrolls");
        const { zone, filter: at, time } = await lefts();
        assert.equal(at - time, before.filter - before.time);
        // As the times: to the edge of what shows (its inset scrolls by), and no further.
        assert.ok(at >= zone && before.filter - at <= 20, String(at));
        await filter.click();
        await filter.fill("swim");
        await within.locator(".drawer .tile").first().waitFor();
      },
      { at: "try/medium/" }
    ));

  it("of the season has the room there is, and is whole once pressed", () =>
    chrome.walked(
      { width: 1440, height: 900 },
      async (page) => {
        await built(page);
        // A schedule screen's menu is folded: the season is in the full menu.
        await page.locator('c-menu [data-id="menu-open"]').click();
        const season = page.locator('[data-id="season-picker"]');
        const face = season.locator(".face");
        await picture(page, "season-1440");
        assert.ok(
          await face.evaluate((name) => name.scrollWidth <= name.clientWidth),
          "whole beside its pencil"
        );
        await page.setViewportSize({ width: 900, height: 900 });
        await page.waitForTimeout(300);
        await season.locator("button").click();
        const said = season.locator('[role="option"][aria-selected="true"]');
        await said.waitFor();
        await picture(page, "season-900-pressed");
        assert.equal(await said.innerText(), await face.textContent());
        assert.ok(
          await said.evaluate((name) => name.scrollWidth <= name.clientWidth),
          "whole in its list"
        );
      },
      { at: "try/medium/" }
    ));

  it("of the side menu's notice never lie over its button", () =>
    chrome.walked({ width: 900, height: 900 }, async (page) => {
      const week = await built(page);
      // A fixed activity taken out by hand: the week no longer matches setup.
      await week.cells.filter({ hasText: "Lunch" }).first().focus();
      await page.keyboard.press("Delete");
      // The folded menu says so with its Update to Match Setup; the notice is in the full menu.
      await page.locator('c-menu [data-id="menu-update-to-match"]').waitFor();
      await page.locator('c-menu [data-id="menu-open"]').click();
      const notice = page.locator('c-menu [data-id="setup-notice"]');
      await notice.waitFor();
      for (const width of [900, 1100, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(300);
        await picture(page, `setup-notice-${String(width)}`);
        const spills = await notice.evaluate((foot) => {
          const [what, button] = [".notice-what", ".notice-go"].map((each) =>
            foot.querySelector(each)
          );
          return [what, button]
            .filter((one) => one && one.scrollHeight > one.clientHeight + 1)
            .map((one) => one?.textContent.trim());
        });
        assert.deepEqual(spills, [], String(width));
      }
    }));
});
