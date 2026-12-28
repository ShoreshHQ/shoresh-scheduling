/**
 * Placing things from the bar under a week, in a real Chrome: every drag lands, and nothing on the screen
 * moves under the hand (docs/protocol/lock.md, LOCK-4.14 to 4.17 and 6.4). The mouse is `hand`
 * (gestures.ts), not Playwright's, which never loses a drop.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { picture, useChrome } from "./chrome.ts";
import { dragTo, finger, hand, type At } from "./gestures.ts";
import { go, weekOn } from "./week-screens.ts";

/** Low enough that the week and its bar scroll in their zone. */
const LOW = { width: 1024, height: 560 };

type Week = ReturnType<typeof weekOn>;

const generated = async (page: Page): Promise<Week> => {
  await page.locator('c-roots [data-card="weeks"]').waitFor();
  await go(page, "generatedSchedule");
  await page.locator('[data-id="generate"]').click();
  const week = weekOn(page, "generated-schedule");
  await week.cells.first().waitFor();
  await page.waitForTimeout(1200);
  return week;
};

const blank = async (page: Page): Promise<Week> => {
  await page.locator('c-roots [data-card="weeks"]').waitFor();
  await go(page, "manualBuild");
  const week = weekOn(page, "manual-build");
  await week.within.locator('[data-id="start-week"] button').click();
  await week.cells.first().waitFor();
  await page.waitForTimeout(1200);
  return week;
};

const zone = (week: Week): Locator => week.within.locator(".below");
const tiles = (week: Week): Locator =>
  week.within.locator("c-build-palette button.tile");

/** Scrolled to its foot, where the bar is: there has to be something to scroll. */
async function toTheBar(week: Week): Promise<void> {
  await zone(week).evaluate((it) => {
    it.scrollTop = it.scrollHeight;
  });
  assert.ok(
    (await scrolled(week)) > 20,
    "nothing to scroll: a jump can't show"
  );
}
const scrolled = (week: Week): Promise<number> =>
  zone(week).evaluate((it) => it.scrollTop);

/** Everything that must stay where it is: how far it is scrolled, the rows, each tile by its place. */
const places = async (week: Week) => ({
  scrolled: await scrolled(week),
  rows: await week.within
    .locator('c-schedule-grid [role="rowheader"]')
    .evaluateAll((every) =>
      every.map((one) => Math.round(one.getBoundingClientRect().height))
    ),
  tiles: await tiles(week).evaluateAll((every) =>
    every.map((one) => {
      const { x, y } = one.getBoundingClientRect();
      return `${one.querySelector(".tile-name")?.textContent.trim() ?? ""} ${String(Math.round(x))} ${String(Math.round(y))}`;
    })
  )
});

const held = (week: Week): Promise<number> =>
  week.within.locator("c-build-palette .tile_held").count();

async function point(of: Locator, across = 0.5, down = 0.5): Promise<At> {
  const box = await of.boundingBox();
  assert.ok(box);
  return { x: box.x + box.width * across, y: box.y + box.height * down };
}

/** The cells wholly in view between the names and the foot, that hold something a person may replace. */
const inView = (week: Week): Promise<string[]> =>
  zone(week).evaluate((it) => {
    const { top, bottom, right } = it.getBoundingClientRect();
    const grid = [...it.querySelectorAll("c-schedule-grid")].find(
      (one) => one.getClientRects().length > 0
    );
    return [
      ...((grid?.shadowRoot ?? grid)?.querySelectorAll<HTMLElement>(
        "[data-cell]"
      ) ?? [])
    ]
      .filter((cell) => {
        const box = cell.getBoundingClientRect();
        return (
          box.top > top + 45 &&
          box.bottom < bottom &&
          box.right < right - 10 &&
          !/Lunch|Not at camp/.test(cell.textContent)
        );
      })
      .map((cell) => cell.dataset["cell"] ?? "");
  });

const box = (week: Week): Locator =>
  week.within.locator('[data-id="slot-input"]');

describe("placing things from the bar, walked", () => {
  const chrome = useChrome();

  // LOCK-4.15, LOCK-4.14
  it("a click or a short grab on a tile holds it and scrolls nothing; a drag lets go of it", () =>
    chrome.walked(
      LOW,
      async (page) => {
        const week = await generated(page);
        const mouse = await hand(page);
        await toTheBar(week);
        // From the keyboard a pick goes to the week's first cell, and brings it into view.
        await tiles(week).nth(0).focus();
        await page.keyboard.press("Enter");
        await page.waitForTimeout(300);
        assert.equal(await held(week), 1);
        assert.ok(
          (await scrolled(week)) < 20,
          "the cell the keys are on shows"
        );
        await page.keyboard.press("Escape");
        await toTheBar(week);
        await page.waitForTimeout(200);
        assert.equal(await held(week), 0);
        const was = await places(week);
        const [first, second] = [tiles(week).nth(0), tiles(week).nth(1)];
        for (const slid of [0, 2]) {
          await mouse.click(await point(first), slid);
          await page.waitForTimeout(300);
          assert.equal(await held(week), 1, "the click holds it");
          assert.deepEqual(
            await places(week),
            was,
            "the click moved something"
          );
          await mouse.click(await point(first));
          await page.waitForTimeout(300);
          assert.equal(await held(week), 0, "a second click lets go");
        }
        // The keys are on the tile, not on a cell out of sight: none of them changes the week.
        const before = await week.all();
        for (const key of ["Delete", "k"]) {
          await mouse.click(await point(first));
          await page.keyboard.press(key);
          await page.waitForTimeout(300);
          assert.deepEqual(await week.all(), before, `${key} changed a cell`);
          assert.equal(await box(week).count(), 0, `${key} opened the box`);
          await page.keyboard.press("Escape");
          await page.waitForTimeout(200);
          assert.equal(await held(week), 0, "Escape lets go");
          assert.deepEqual(await places(week), was);
        }
        await mouse.click(await point(first));
        const [target = "", next = ""] = await inView(week);
        assert.ok(next);
        const name = (await second.locator(".tile-name").innerText()).trim();
        await mouse.drag(await point(second), await point(week.at(target)));
        await page.waitForTimeout(500);
        assert.equal(await held(week), 0, "nothing is held after a drag");
        const now = await week.all();
        assert.equal(now[target]?.replace("*", ""), name);
        await mouse.click(await point(week.at(next)));
        await page.waitForTimeout(500);
        assert.deepEqual(
          await week.all(),
          now,
          "a plain click placed something"
        );
      },
      { at: "try/small/" }
    ));

  // LOCK-4.14, LOCK-4.15, LOCK-4.17, LOCK-6.4
  for (const [screen, camp, open] of [
    ["generated", "small", generated],
    // Its columns are narrow: some names take two lines, and its first tile is an elective set's.
    ["generated", "medium", generated],
    ["manual", "small", blank],
    // Nothing on it is two lines tall until something is placed.
    ["manual", "medium", blank]
  ] as const) {
    it(`drag after drag lands and nothing moves, on the ${camp} camp's ${screen} week`, () =>
      chrome.walked(
        LOW,
        async (page) => {
          const week = await open(page);
          const mouse = await hand(page);
          await toTheBar(week);
          const was = await places(week);
          await picture(page, `bar-drag-${camp}-${screen}-before`);
          const cells = await inView(week);
          assert.ok(cells.length >= 6, "too few cells to drop on");
          const names = (await tiles(week).allInnerTexts()).map(
            (text) => text.split("\n")[0]?.trim() ?? ""
          );
          // Let go just as the pointer comes onto the name in the cell, at its edge, and in its middle.
          const ends = [
            [0.5, 0.5],
            [0.5, 0.36],
            [0.06, 0.5],
            [0.35, 0.6],
            [0.9, 0.15],
            [0.5, 0.9]
          ] as const;
          for (const [n, key] of cells.slice(0, 12).entries()) {
            const which = n % Math.min(5, names.length);
            const [across, down] = ends[n % ends.length] ?? [0.5, 0.5];
            await mouse.drag(
              await point(tiles(week).nth(which)),
              await point(week.at(key), across, down),
              // Every other one quick: its last move is the one that comes onto the cell.
              n % 2 === 0 ? 14 : 3
            );
            await page.waitForTimeout(400);
            const now = (await week.all())[key] ?? "";
            assert.ok(
              names[which] && now.startsWith(names[which]),
              `drag ${String(n + 1)}, onto ${key}, didn't land: ${now}`
            );
            assert.equal(await held(week), 0);
            assert.deepEqual(await places(week), was, `drag ${String(n + 1)}`);
          }
          await picture(page, `bar-drag-${camp}-${screen}-after`);
        },
        { at: `try/${camp}/` }
      ));
  }

  // LOCK-4.17
  it("a tile stays where it is once its activity has all it needs", () =>
    chrome.walked(
      { width: 1024, height: 768 },
      async (page) => {
        const week = await blank(page);
        const mouse = await hand(page);
        // One bunk: a few placements are all it needs.
        await week.within.locator('button[data-view="group"]').click();
        await page.waitForTimeout(500);
        const short = async (): Promise<number> => {
          await week.within.locator('[data-id="palette-filter"]').click();
          const row = week.within.locator('[data-id="short-only"]');
          await page.waitForTimeout(200);
          const count = (await row.isVisible())
            ? Number(/\d+/.exec(await row.innerText())?.[0])
            : 0;
          await page.keyboard.press("Escape");
          return count;
        };
        const [was, wasShort] = [await places(week), await short()];
        assert.ok(wasShort > 1);
        const open = Object.entries(await week.all()).filter(
          ([, name]) => name === "Open"
        );
        for (const [key] of open.slice(0, 8)) {
          // An activity two blocks long is over the next one already.
          if ((await week.all())[key] !== "Open") {
            continue;
          }
          await mouse.drag(
            await point(tiles(week).nth(0)),
            await point(week.at(key))
          );
          await page.waitForTimeout(400);
          assert.deepEqual(await places(week), was);
        }
        assert.ok(
          (await short()) < wasShort,
          "it still needs more: nothing shown"
        );
      },
      { at: "try/small/" }
    ));

  // LOCK-4.14
  it("let go between two cells it goes in the nearer, by mouse, by finger and from cell to cell", () =>
    chrome.walked(
      { width: 1024, height: 768, touch: true },
      async (page) => {
        const week = await blank(page);
        const mouse = await hand(page);
        const open = Object.entries(await week.all())
          .filter(([, name]) => name === "Open")
          .map(([key]) => key);
        // The cells with another beside them on the right, one of each row.
        const [one = "", two = "", three = ""] = [
          ...new Map(
            open
              .filter((key) => {
                const [column, row] = key.split("-").map(Number);
                return open.includes(
                  `${String((column ?? 0) + 1)}-${String(row)}`
                );
              })
              .reverse()
              .map((key) => [key.split("-")[1], key])
          ).values()
        ];
        assert.ok(three);
        const tile = tiles(week).nth(0);
        const name = (await tile.innerText()).split("\n")[0]?.trim();
        const beside = async (key: string): Promise<At> => {
          const at = await point(week.at(key), 1);
          return { x: at.x + 1.5, y: at.y };
        };
        await mouse.drag(await point(tile), await beside(one));
        await page.waitForTimeout(500);
        assert.equal((await week.all())[one], name, "by mouse");

        await mouse.drag(await point(week.at(one)), await beside(two));
        await page.waitForTimeout(500);
        const moved = await week.all();
        assert.deepEqual([moved[one], moved[two]], ["Open", name], "a cell");

        const touch = await finger(page);
        const [from, to] = [await point(tile), await beside(three)];
        await touch.down(from);
        await page.waitForTimeout(600);
        for (let n = 1; n <= 12; n++) {
          await touch.move({
            x: from.x + ((to.x - from.x) * n) / 12,
            y: from.y + ((to.y - from.y) * n) / 12
          });
          await page.waitForTimeout(25);
        }
        await touch.up();
        await page.waitForTimeout(500);
        assert.equal((await week.all())[three], name, "by finger");
      },
      { at: "try/small/" }
    ));

  // LOCK-4.14
  it("let go just under a cell scrolled away behind the names, the one that shows takes it", () =>
    chrome.walked(
      { width: 1024, height: 460 },
      async (page) => {
        const week = await blank(page);
        const mouse = await hand(page);
        const [hidden, shows, from] = ["0-0", "0-1", "1-1"] as const;
        await week.type(from, "Swim");
        await page.waitForTimeout(500);
        const was = await week.all();
        assert.deepEqual(
          [was[hidden], was[shows], was[from]],
          ["Open", "Open", "Swim"]
        );
        const names = week.within.locator("c-schedule-grid .grid_header");
        /** How far its foot is above that of the names. */
        const gone = async (): Promise<number> =>
          (await point(names, 0.5, 1)).y -
          (await point(week.at(hidden), 0.5, 1)).y;
        const by = async (far: number): Promise<void> => {
          await zone(week).evaluate((it, more) => {
            it.scrollTop += more;
          }, far);
          await page.waitForTimeout(150);
        };
        // All the way first, so the names are where they stay; then its foot a pixel behind theirs.
        await by(1000);
        await by(1 - (await gone()));
        const past = await gone();
        assert.ok(past >= 0 && past < 2, `scrolled ${String(past)} past it`);
        const to = await point(week.at(shows));
        await mouse.drag(await point(week.at(from)), {
          x: to.x,
          y: (await point(names, 0.5, 1)).y + 1.5
        });
        await page.waitForTimeout(500);
        await week.shows(was, { [shows]: "Swim", [from]: "Open" });
      },
      { at: "try/small/" }
    ));

  // LOCK-4.14, LOCK-4.15, LOCK-4.17
  it("a finger's tap and drags move nothing on the screen either", () =>
    chrome.walked(
      { ...LOW, touch: true },
      async (page) => {
        const week = await generated(page);
        await toTheBar(week);
        const was = await places(week);
        const touch = await finger(page);
        const tile = tiles(week).nth(0);
        // A tap, and a hold let go without having moved: both hold it.
        for (const wait of [30, 600]) {
          await touch.down(await point(tile));
          await page.waitForTimeout(wait);
          await touch.up();
          await page.waitForTimeout(400);
          assert.equal(await held(week), 1, `held after ${String(wait)} ms`);
          assert.deepEqual(await places(week), was);
          await touch.down(await point(tile));
          await touch.up();
          await page.waitForTimeout(400);
          assert.equal(await held(week), 0);
        }
        for (const [n, key] of (await inView(week)).slice(0, 4).entries()) {
          const from = tiles(week).nth(n % 3);
          const name = (await from.locator(".tile-name").innerText()).trim();
          await dragTo(page, from, week.at(key), { byFinger: true });
          await page.waitForTimeout(400);
          assert.equal((await week.all())[key]?.replace("*", ""), name);
          assert.equal(await held(week), 0);
          assert.deepEqual(await places(week), was, `drag ${String(n + 1)}`);
        }
      },
      { at: "try/small/" }
    ));

  // LOCK-4.14
  it("a finger's slow press is a tap: it takes the tile it is on, and puts it in the cell it is on", () =>
    chrome.walked(
      { ...LOW, touch: true },
      async (page) => {
        const week = await generated(page);
        await toTheBar(week);
        const touch = await finger(page);
        const press = async (at: Locator, ms: number): Promise<void> => {
          await touch.down(await point(at));
          await page.waitForTimeout(ms);
          await touch.up();
          await page.waitForTimeout(400);
        };
        const holds = (): Promise<string[]> =>
          week.within
            .locator("c-build-palette .tile_held .tile-name")
            .allInnerTexts();
        const [a, b] = [tiles(week).nth(0), tiles(week).nth(1)];
        const [nameA, nameB] = [
          await a.locator(".tile-name").innerText(),
          await b.locator(".tile-name").innerText()
        ];
        const cells = await inView(week);
        for (const [n, ms] of [30, 600].entries()) {
          await press(a, ms);
          assert.deepEqual(await holds(), [nameA]);
          await press(b, 600);
          assert.deepEqual(await holds(), [nameB], "not the tile pressed");
          // Onto a filled cell, as a quick tap does.
          const key = cells[n] ?? "";
          await press(week.at(key), 600);
          assert.equal((await week.all())[key]?.replace("*", ""), nameB.trim());
          assert.deepEqual(await holds(), []);
          await press(a, ms);
          await press(a, 600);
          assert.deepEqual(await holds(), [], "a second press lets go");
        }
      },
      { at: "try/small/" }
    ));

  // LOCK-4.15
  it("a cell out of sight is shown by the first key and changed by the next; one partly in sight is changed at once", () =>
    chrome.walked(
      { width: 1024, height: 460 },
      async (page) => {
        const week = await blank(page);
        const mouse = await hand(page);
        const [key, copied] = ["0-0", "1-0"] as const;
        await week.type(key, "Swim");
        await week.type(copied, "Dance");
        await page.waitForTimeout(500);
        const was = await week.all();
        assert.deepEqual([was[key], was[copied]], ["Swim", "Dance"]);
        const names = week.within.locator("c-schedule-grid .grid_header");
        /** How far one of its edges is below the names over the week. */
        const under = async (edge: 0 | 1): Promise<number> =>
          (await point(week.at(key), 0.5, edge)).y -
          (await point(names, 0.5, 1)).y;
        const by = async (far: number): Promise<void> => {
          await zone(week).evaluate((it, top) => {
            it.scrollTop = top;
          }, far);
          await page.waitForTimeout(150);
        };
        await mouse.click(await point(week.at(copied)));
        await page.keyboard.press("ControlOrMeta+c");
        await by(0);
        // How far it goes until only a sliver of it shows.
        const sliver = Math.floor(await under(1)) - 4;
        const changes = [
          ["Delete", "Open"],
          ["ControlOrMeta+v", "Dance"]
        ] as const;
        for (const [pressed, now] of changes) {
          for (const far of [1000, sliver]) {
            const why = `${pressed}, scrolled ${String(far)}`;
            await by(0);
            await mouse.click(await point(week.at(key)));
            await by(far);
            assert.equal((await under(1)) > 0, far === sliver, why);
            await page.keyboard.press(pressed);
            await page.waitForTimeout(400);
            assert.ok((await under(0)) >= 0, `${why}: not brought into view`);
            if (far !== sliver) {
              assert.deepEqual(await week.all(), was, `${why}: unseen`);
              await page.keyboard.press(pressed);
            }
            await week.shows(was, { [key]: now });
            await page.keyboard.press("ControlOrMeta+z");
            await week.shows(was, {});
          }
        }
        // A name typed there loses no letter.
        await by(0);
        await mouse.click(await point(week.at(key)));
        await by(1000);
        await page.keyboard.type("Swim", { delay: 20 });
        assert.equal(await box(week).inputValue(), "Swim");
        assert.ok((await under(0)) >= 0, "typed: not brought into view");
        assert.deepEqual(await week.all(), was);
        const [at, line] = [
          await week.at(key).boundingBox(),
          await box(week).boundingBox()
        ];
        assert.ok(at && line);
        assert.ok(Math.abs(line.x - at.x) < 40 && line.y > at.y, "box astray");
      },
      { at: "try/small/" }
    ));

  // LOCK-4.15
  it("choosing from the typing box, and choosing cells with Shift held, scroll nothing", () =>
    chrome.walked(
      LOW,
      async (page) => {
        const week = await blank(page);
        const mouse = await hand(page);
        // A little of the first row is left under the names: focus going to it would scroll.
        const [key = ""] = Object.entries(await week.all())
          .filter(([, name]) => name === "Open")
          .map(([one]) => one);
        await week.at(key).dblclick();
        await box(week).waitFor();
        const top = await point(week.at(key), 0.5, 0);
        const zoneAt = await zone(week).boundingBox();
        assert.ok(zoneAt);
        await zone(week).evaluate((it) => {
          it.scrollTop += 30;
        });
        await page.waitForTimeout(300);
        assert.ok((await point(week.at(key), 0.5, 0)).y < top.y);
        const was = await scrolled(week);
        await mouse.click(
          await point(
            week.within.locator('[data-id="slot-editor"] .option').nth(1)
          )
        );
        await page.waitForTimeout(500);
        assert.notEqual((await week.all())[key], "Open", "nothing was chosen");
        assert.equal(await scrolled(week), was, "choosing scrolled the week");

        const [one = "", two = ""] = await inView(week);
        await toTheBar(week);
        const foot = await scrolled(week);
        const seen = await inView(week);
        const [from = one, to = two] = [seen[0], seen.at(-1)];
        const [a, z] = [await point(week.at(from)), await point(week.at(to))];
        await page.keyboard.down("Shift");
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        for (let n = 1; n <= 8; n++) {
          // Held, the key says so again and again.
          await page.keyboard.down("Shift");
          await page.mouse.move(
            a.x + ((z.x - a.x) * n) / 8,
            a.y + ((z.y - a.y) * n) / 8
          );
        }
        await page.mouse.up();
        await page.keyboard.up("Shift");
        await page.waitForTimeout(300);
        assert.equal(await scrolled(week), foot, "choosing cells scrolled");
      },
      { at: "try/small/" }
    ));

  // LOCK-6.4
  for (const width of [1024, 1440]) {
    it(`a lock leaves its row as tall, and its padlock off the name, at ${String(width)}`, () =>
      chrome.walked(
        { width, height: 900 },
        async (page) => {
          const week = await generated(page);
          const now = await week.all();
          const lines = (key: string): Promise<number> =>
            week
              .at(key)
              .locator(".cell-name")
              .first()
              .evaluate((name) => {
                const range = document.createRange();
                range.selectNodeContents(name);
                return new Set(
                  [...range.getClientRects()].map((box) => Math.round(box.top))
                ).size;
              });
          const free = Object.keys(now).filter(
            (key) => !/^(Open|Not at camp|Lunch|)$|\*$/.test(now[key] ?? "")
          );
          const counts = await Promise.all(free.map(lines));
          const chosen = [1, 2]
            .map((wanted) => free[counts.indexOf(wanted)])
            .filter((key) => key !== undefined);
          // A name wraps where the columns are narrow; a wide window shows each on one line.
          assert.equal(
            chosen.length,
            width === 1024 ? 2 : Math.max(1, chosen.length)
          );
          for (const key of chosen) {
            const before = await places(week);
            await week.at(key).focus();
            await week.choose("edit-menu", '[data-id^="lock-"] >> nth=0');
            await week.at(key).locator(".cell-lock").waitFor();
            await page.keyboard.press("Escape");
            const after = await places(week);
            assert.deepEqual(after.rows, before.rows, `${now[key] ?? ""} grew`);
            assert.deepEqual(after.tiles, before.tiles);
            const [lock, name] = [
              await week.at(key).locator(".cell-lock svg").boundingBox(),
              await week.at(key).locator(".cell-name").first().boundingBox()
            ];
            assert.ok(lock && name);
            assert.ok(
              lock.y >= name.y + name.height - 0.1 ||
                lock.x >= name.x + name.width,
              "the padlock is on the name"
            );
          }
          await picture(page, `bar-drag-locked-${String(width)}`);
        },
        { at: "try/medium/" }
      ));
  }

  // LOCK-4.16
  it("a name typed straight onto a cell goes in it, on both screens", () =>
    chrome.walked(
      { width: 1440, height: 900 },
      async (page) => {
        const week = await blank(page);
        const was = await week.all();
        const [one = "", two = ""] = Object.keys(was).filter(
          (key) => was[key] === "Open"
        );
        await week.at(one).click();
        await page.keyboard.type("Swim", { delay: 20 });
        assert.equal(await box(week).inputValue(), "Swim");
        await picture(page, "typed-onto-a-cell");
        await page.keyboard.press("Enter");
        await week.shows(was, { [one]: "Swim" });
        // The keys that did something still do it.
        await week.at(one).focus();
        await page.keyboard.press("Space");
        await week.at(two).focus();
        await page.keyboard.press("Space");
        await week.shows(was, { [two]: "Swim" });
        await week.at(two).focus();
        await page.keyboard.press("ControlOrMeta+c");
        assert.equal(await box(week).count(), 0);
        await page.keyboard.press("Delete");
        await week.shows(was, {});
      },
      { at: "try/small/" }
    ));
});
