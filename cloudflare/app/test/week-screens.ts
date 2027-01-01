/** The two week screens as a person uses them, for the walks: a week's cells, its menus and its drags. */
import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";
import { dragTo } from "./gestures.ts";
import { menuGo } from "./menu-go.ts";

export const go = (page: Page, screen: string): Promise<void> =>
  menuGo(page, screen);

/** The green menu at the end of a week's bar: Publish, and what takes the week out. */
export function publishMenu(within: Locator) {
  const menu = within.locator('[data-id="publish-menu"]');
  const word = menu.locator("button.scheduler-item_primary");
  const row = (id: string): Locator => menu.locator(`[data-id="${id}"]`);
  const open = async (): Promise<void> => {
    if ((await word.getAttribute("aria-expanded")) !== "true") {
      await word.click();
    }
  };
  /** A row's pop-over, opened. */
  const beside = async (id: string): Promise<void> => {
    await open();
    const button = row(id).locator('[data-id="button"]').first();
    if ((await button.getAttribute("aria-expanded")) !== "true") {
      await button.click();
    }
  };
  return {
    word,
    row,
    open,
    beside,
    /** There once the week is published, as it is on the screen. */
    published: word.filter({ hasText: "Published" }),
    async publish(): Promise<void> {
      await open();
      await row("publish").click();
    },
    versions: (): Promise<void> => beside("versions-row")
  };
}

/** One of them, once it is on the page: "generated-schedule" or "manual-build". */
export function weekOn(page: Page, screen: string) {
  const within = page.locator(`[data-id="${screen}"]:visible`).first();
  const cells = within.locator("c-schedule-grid [data-cell]");
  const at = (key: string): Locator =>
    within.locator(`c-schedule-grid [data-cell="${key}"]`);
  /** Every cell of the day shown by its key: its name, and "*" when it is locked. */
  const all = async (): Promise<Readonly<Record<string, string>>> =>
    Object.fromEntries(
      await cells.evaluateAll((every) =>
        every.map((cell) => [
          cell.getAttribute("data-cell") ?? "",
          (cell.querySelector(".cell-name, [class*=name]")?.textContent ?? "") +
            (cell.querySelector(".cell-lock") ? "*" : "")
        ])
      )
    );
  const choose = async (menu: string, row: string): Promise<void> => {
    const item = within.locator(`[data-id="${menu}"] ${row}`);
    // Undo and Redo leave it open.
    if (!(await item.isVisible())) {
      await within
        .locator(`[data-id="${menu}"] [data-id="button"]`)
        .first()
        .click();
    }
    await item.click();
  };
  return {
    within,
    at,
    all,
    choose,
    cells,
    out: publishMenu(within),
    /** Another week, by its place in the list. */
    async week(nth: number): Promise<void> {
      await within.locator('[data-id="week"] [data-id="button"]').click();
      await within
        .locator('[data-id="week"] [role="menuitemradio"]')
        .nth(nth)
        .click();
    },
    tile: (name: string): Locator =>
      within
        .locator("c-build-palette [draggable=true]")
        .filter({ hasText: name })
        .first(),
    /** Waits until the day shows these cells so, the rest being as they were. */
    async shows(
      was: Readonly<Record<string, string>>,
      now: Readonly<Record<string, string>>
    ): Promise<void> {
      const wanted = { ...was, ...now };
      for (let n = 0; n < 50; n++) {
        if (JSON.stringify(await all()) === JSON.stringify(wanted)) {
          break;
        }
        await page.waitForTimeout(100);
      }
      assert.deepEqual(await all(), wanted);
    },
    drag: (from: Locator, to: Locator, byFinger = false): Promise<void> =>
      dragTo(page, from, to, { byFinger }),
    /** A name typed into a cell; its first offer is taken. */
    async type(key: string, name: string): Promise<void> {
      await at(key).focus();
      await page.keyboard.press("Enter");
      await within.locator('[data-id="slot-input"]').fill(name);
      await page.keyboard.press("Enter");
    }
  };
}

/** The first keys of a day that hold two different activities a person may move, both one cell long. */
export function twoOf(cells: Readonly<Record<string, string>>): {
  readonly one: string;
  readonly other: string;
} {
  const free = Object.keys(cells).filter(
    (key) => !/^(Open|Not at camp|Lunch|)$|\*$/.test(cells[key] ?? "")
  );
  const [one = ""] = free;
  const other =
    free.find(
      (key) =>
        cells[key] !== cells[one] && key.split("-")[0] === one.split("-")[0]
    ) ?? "";
  assert.ok(one && other, "no two cells to change");
  return { one, other };
}
