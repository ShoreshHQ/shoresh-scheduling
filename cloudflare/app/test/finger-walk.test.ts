/** A finger on the week in a real Chrome: it drags as a mouse does, scrolls, taps, and lets go. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { picture, useChrome, type Size } from "./chrome.ts";
import { dragTo, finger } from "./gestures.ts";
import { keptIn } from "./kept-in-tab.ts";
import {
  BUILT_CELL,
  goByTouch,
  opened,
  built,
  TABLET,
  GENERATE,
  middle
} from "./walk-steps.ts";
import { weekOn } from "./week-screens.ts";
import { menuGo } from "./menu-go.ts";

describe("a finger on the week, walked", () => {
  const chrome = useChrome();

  it("drags by finger exactly what it drags by mouse", async () => {
    /** Each drag's request, as the door was asked it: a tile onto a cell, then a cell onto a cell. */
    const asked = async (size: Size): Promise<string[]> => {
      const all: string[] = [];
      await chrome.walked(size, async (page) => {
        await opened(page);
        await page.addInitScript(() => {
          const write = JSON.stringify;
          const sent: string[] = [];
          Object.assign(window, { sent });
          JSON.stringify = ((value: unknown, ...how: []) => {
            const text = write(value, ...how);
            if (
              typeof value === "object" &&
              value !== null &&
              "request" in value
            ) {
              sent.push(text);
            }
            return text;
          }) as typeof JSON.stringify;
        });
        await menuGo(page, "generatedSchedule");
        await page.locator(GENERATE).click();
        await built(page);
        const cells = page.locator(`${BUILT_CELL}[draggable=true]`);
        const tile = page.locator("c-build-palette [draggable=true]").nth(1);
        for (const from of [tile, cells.nth(0)]) {
          await page.reload();
          await cells.first().waitFor();
          await page.waitForTimeout(1200);
          await dragTo(page, from, cells.nth(from === tile ? 0 : 1), {
            byFinger: size.touch === true,
            nearlyThere: () =>
              picture(page, `9-dragged-by-finger-${String(all.length)}`)
          });
          await page.waitForFunction(
            () => (window as unknown as { sent: string[] }).sent.length > 0
          );
          all.push(
            ...(await page.evaluate(
              () => (window as unknown as { sent: string[] }).sent
            ))
          );
        }
      });
      return all;
    };
    const { width, height } = TABLET;
    const byMouse = await asked({ width, height });
    assert.equal(byMouse.length, 2);
    assert.notEqual(byMouse[0], byMouse[1]);
    assert.deepEqual(await asked(TABLET), byMouse);
  });

  it("takes a finger that scrolls, stretches, taps slowly or is cut off for what it is", () =>
    chrome.walked(TABLET, async (page) => {
      await opened(page);
      await goByTouch(page, "generatedSchedule");
      await page.locator(GENERATE).tap();
      await built(page);
      await page.evaluate(() => {
        const heard: string[] = [];
        Object.assign(window, { heard });
        for (const kind of [
          "dragstart",
          "drop",
          "dragend",
          "click",
          "contextmenu"
        ]) {
          document.addEventListener(kind, () => heard.push(kind));
        }
      });
      /**
       * What the page has heard since last asked. Chrome may answer a finger's event before the page
       * has run its listeners, so when something is expected, it waits (to a limit) until that many
       * events are there, and what is then wrong shows in the comparison, not as a wait that ran out.
       */
      const heard = async (...expected: string[]): Promise<string[]> => {
        if (expected.length > 0) {
          await page
            .waitForFunction(
              (count) =>
                (window as unknown as { heard: string[] }).heard.length >=
                count,
              expected.length,
              { timeout: 5000, polling: 25 }
            )
            .catch(() => undefined);
        }
        return page.evaluate(() =>
          (window as unknown as { heard: string[] }).heard.splice(0)
        );
      };
      const touch = await finger(page);
      const cells = page.locator(`${BUILT_CELL}[draggable=true]`);
      const from = await middle(cells.nth(0));
      const to = await middle(cells.nth(1));

      // Moved at once: a scroll, however long it stays.
      await touch.down(from);
      await touch.move({ x: from.x, y: from.y + 30 });
      await page.waitForTimeout(600);
      await touch.up();
      assert.deepEqual(await heard(), []);

      // Cut off by the system, over a cell that would take it: nothing is dropped.
      await touch.down(from);
      await page.waitForTimeout(400);
      await touch.move(to);
      // Meanwhile the browser's own long press waits.
      await touch.pressLong(to);
      await touch.cancel();
      assert.deepEqual(await heard("dragstart", "dragend"), [
        "dragstart",
        "dragend"
      ]);
      await touch.pressLong({ x: 5, y: 5 });
      assert.deepEqual(await heard("contextmenu"), ["contextmenu"]);

      // A second finger ends the drag, over a cell that would take it: nothing is dropped.
      await touch.down(from);
      await page.waitForTimeout(400);
      await touch.move(to);
      await touch.second(to, from);
      assert.deepEqual(await heard("dragstart", "dragend"), [
        "dragstart",
        "dragend"
      ]);
      // Nor does it pick anything up, however long both are held.
      await page.waitForTimeout(600);
      assert.deepEqual(await heard(), []);
      await touch.up();
      assert.deepEqual(await heard(), []);

      // Let go off the page, after a cell that would take it: nothing is dropped.
      await touch.down(from);
      await page.waitForTimeout(400);
      await touch.move(to);
      await touch.move({ x: -20, y: to.y });
      await touch.up();
      assert.deepEqual(await heard("dragstart", "dragend"), [
        "dragstart",
        "dragend"
      ]);

      // The handle that stretches a cell has the finger to itself.
      const handle = await page.evaluate(() => {
        const all = (root: ParentNode): Element[] =>
          [...root.querySelectorAll("*")].flatMap((el) => [
            el,
            ...(el.shadowRoot ? all(el.shadowRoot) : [])
          ]);
        const found = all(document).find((el) => {
          const box = el.getBoundingClientRect();
          return (
            getComputedStyle(el).touchAction === "none" &&
            box.width > 0 &&
            el.closest("[draggable=true]") !== null
          );
        });
        const box = found?.getBoundingClientRect();
        return box === undefined
          ? null
          : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      });
      assert.ok(handle, "no cell has a handle");
      await touch.down(handle);
      await page.waitForTimeout(600);
      await touch.up();
      assert.ok(!(await heard()).includes("dragstart"));

      // Held a little long without moving, a tap is still a tap.
      await page.keyboard.press("Escape");
      await heard();
      await touch.down(from);
      await page.waitForTimeout(400);
      await touch.up();
      assert.deepEqual(await heard("click"), ["click"]);
    }));

  it("lets go of a finger's drag, dropping nothing, when what it carries is drawn away", () =>
    chrome.walked(TABLET, async (page) => {
      await opened(page);
      await goByTouch(page, "generatedSchedule");
      await page.locator(GENERATE).tap();
      await built(page);
      await page.evaluate(() => {
        const heard: string[] = [];
        Object.assign(window, { heard });
        for (const kind of ["dragstart", "drop", "dragend"]) {
          document.addEventListener(kind, () => heard.push(kind));
        }
        // What listens on the dragged cell itself (as a screen may), drawn away or not.
        Object.assign(window, { own: 0 });
        document.addEventListener("dragstart", (event) => {
          event.composedPath()[0]?.addEventListener("dragend", () => {
            (window as unknown as { own: number }).own++;
          });
        });
      });
      const touch = await finger(page);
      const week = weekOn(page, "generated-schedule");
      const cells = page.locator(`${BUILT_CELL}[draggable=true]`);
      const daily = page.getByRole("button", { name: "Daily", exact: true });
      const ghosts = (): Promise<number> =>
        page.evaluate(
          () => document.querySelectorAll("body > .dragged").length
        );
      /** What the screen shows and keeps: the week's cells, what Undo would undo, what the tab saved. */
      const result = async () => {
        await daily.click();
        await cells.first().waitFor();
        await page.waitForTimeout(800);
        const menu = week.within.locator(
          '[data-id="edit-menu"] [data-id="button"]'
        );
        await menu.first().click();
        const undo = await week.within
          .locator('[data-id="edit-menu"] [data-id="undo"]')
          .getAttribute("title");
        await menu.first().click();
        return {
          week: await week.all(),
          undo,
          kept: (await keptIn(page)).rows
        };
      };
      const before = await result();
      // Where a drop would take the cell out of the week, and where the redraw leaves the finger.
      const palette = await middle(page.locator("c-build-palette").first());
      for (const [how, end] of [
        ["lifted", () => touch.up()],
        ["cut off", () => touch.cancel()]
      ] as const) {
        for (const drawn of ["cell", "touched part of it"] as const) {
          const why = `${how}, ${drawn} drawn away`;
          await touch.down(await middle(cells.nth(0)));
          await page.waitForTimeout(400);
          await touch.move(palette);
          assert.equal(await ghosts(), 1, `${why}: nothing was picked up`);
          if (drawn === "cell") {
            // The week is drawn again by the mouse (another way of looking), and the cell is gone.
            await page
              .getByRole("button", { name: "Bunk", exact: true })
              .click();
          } else {
            // Only what the finger is on goes: the cell's own element stays.
            const gone = await page.evaluate(() => {
              const all = (root: ParentNode): Element[] =>
                [...root.querySelectorAll("*")].flatMap((el) => [
                  el,
                  ...(el.shadowRoot ? all(el.shadowRoot) : [])
                ]);
              const part = all(document).find(
                (el) =>
                  el.classList.contains("cell-inner") &&
                  el.parentElement?.getAttribute("draggable") === "true" &&
                  el.getClientRects().length > 0
              );
              part?.remove();
              return part !== undefined;
            });
            assert.ok(gone, `${why}: nothing to draw away`);
          }
          // The drag does not outlast it, though the finger is still down.
          await page.waitForFunction(
            () => document.querySelectorAll("body > .dragged").length === 0,
            undefined,
            { timeout: 5000, polling: 25 }
          );
          await end();
          const heard = await page.evaluate(() =>
            (window as unknown as { heard: string[] }).heard.splice(0)
          );
          assert.deepEqual(heard, ["dragstart", "dragend"], why);
          assert.equal(
            await page.evaluate(
              () => (window as unknown as { own: number }).own--
            ),
            1,
            `${why}: the dragged cell itself was not told`
          );
          if (drawn === "touched part of it") {
            // The week drawn anew gives the cell its part back.
            await page
              .getByRole("button", { name: "Bunk", exact: true })
              .click();
          }
          assert.deepEqual(await result(), before, `${why}: the week changed`);
        }
      }
      // And the next finger picks up as ever.
      await touch.down(await middle(cells.nth(0)));
      await page.waitForTimeout(400);
      assert.equal(await ghosts(), 1);
      await touch.up();
    }));
});
