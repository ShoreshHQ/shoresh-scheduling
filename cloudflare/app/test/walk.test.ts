/**
 * The app's one whole path in a real Chrome: Roots, rename a group, generate the week, reload, by
 * mouse, by keyboard alone and by touch, under the page's own policy. It stops at the first thing
 * that isn't so, and at anything the browser complains about (chrome.ts).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Locator, Page } from "playwright-core";
import { BUILT } from "../build.ts";
import {
  focused,
  picture,
  startChrome,
  type Chrome,
  type Size
} from "./chrome.ts";

const FIRST_GROUP = '[data-screen="groups"] lightning-input input';
const BUILT_CELL = "c-schedule-grid [data-cell]";

/** Tab until the cursor is on this, as a person would. */
async function tabTo(page: Page, what: RegExp, most = 80): Promise<number> {
  for (let n = 1; n <= most; n++) {
    await page.keyboard.press("Tab");
    if (what.test(await focused(page))) {
      return n;
    }
  }
  throw new Error(`${String(most)} Tabs never reached ${String(what)}`);
}

/** A narrow page's one row over the app. */
const row = (page: Page) => page.getByRole("button", { name: /^Menu/ });

const menu = (page: Page, screen: string) =>
  page.locator(`c-menu [data-screen="${screen}"]`);

/** By finger to a screen, through the closed menu where the page is narrow. */
async function goByTouch(page: Page, screen: string): Promise<void> {
  if (await row(page).isVisible()) {
    await row(page).tap();
  }
  await menu(page, screen).tap();
}

const saved = (page: Page) =>
  page.locator('[data-id="saved"]:visible', { hasText: "Saved" }).first();

/** Roots drawn, so the camp is there. */
const opened = (page: Page): Promise<void> =>
  page.locator('c-roots [data-card="weeks"]').waitFor();

const cellsOf = async (page: Page): Promise<string[]> =>
  (await page.locator(BUILT_CELL).allInnerTexts()).map((text) => text.trim());

/** Generated, saved in this tab, and settled. */
async function built(page: Page): Promise<string[]> {
  await page.locator(BUILT_CELL).first().waitFor();
  await page.waitForFunction(() => sessionStorage.getItem("app-week") !== null);
  await page.waitForTimeout(1200);
  const cells = await cellsOf(page);
  assert.ok(cells.filter((text) => text !== "").length > 30);
  return cells;
}

/** After a reload the same week is there, with the group's new name. */
async function keptAfterReload(page: Page, cells: string[]): Promise<void> {
  await page.reload();
  await page.locator(BUILT_CELL).first().waitFor();
  await page
    .locator("c-schedule-grid")
    .getByText("Acorn Owls")
    .first()
    .waitFor();
  await page.waitForTimeout(800);
  assert.deepEqual(await cellsOf(page), cells);
}

const DESK: Size = { width: 1440, height: 900 };
const TABLET: Size = { width: 1024, height: 768, touch: true };
const PHONE: Size = { width: 390, height: 844, touch: true };
const GENERATE = '[data-id="generate"] button';

/** What a drag asks to save, until the hand edits' own calls are answered (door/hand-edits.ts). */
const NOT_YET = "Not answered here yet: GeneratedScheduleController.saveSlots";
/** Settings' learned answers, until door/learned.ts answers them. */
const NOT_LEARNED = ["getLearned", "getLearnedHistory"].map(
  (call) => `Not answered here yet: LearnedController.${call}`
);

describe("the app, walked", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  it("by mouse", (t) =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      const cards = await page.evaluate(() => Math.round(performance.now()));
      t.diagnostic(`Roots' cards by ${String(cards)} ms`);
      await page.waitForTimeout(2500);
      await picture(page, "1-roots");
      // The dot field is alive: under a moving pointer its picture changes.
      const dots = page.locator("c-dot-field canvas").first();
      const drawn = (): Promise<string> =>
        dots.evaluate((el) => (el as HTMLCanvasElement).toDataURL());
      const still = await drawn();
      const box = await page.locator("c-dot-field").first().boundingBox();
      assert.ok(box);
      await page.mouse.move(box.x + 330, box.y + 520);
      await page.mouse.move(box.x + 380, box.y + 540, { steps: 8 });
      await page.waitForTimeout(150);
      assert.notEqual(await drawn(), still);

      const field = page.locator(FIRST_GROUP).first();
      await menu(page, "groups").click();
      await field.waitFor();
      assert.equal(await field.inputValue(), "Acorns");
      await field.fill("Acorn Owls");
      await field.press("Enter");
      await saved(page).waitFor();
      await picture(page, "2-groups");

      await menu(page, "generatedSchedule").click();
      const from = Date.now();
      await page.locator(GENERATE).click();
      await page.locator(BUILT_CELL).first().waitFor();
      t.diagnostic(`generated in ${String(Date.now() - from)} ms`);
      const cells = await built(page);
      await keptAfterReload(page, cells);
      await picture(page, "3-week-after-reload");
      await menu(page, "roots").click();
      await page.waitForTimeout(1500);
      await picture(page, "4-roots-built");
    }));

  it("by keyboard alone", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await tabTo(page, /^A Bunks/);
      await page.keyboard.press("Enter");
      await page.locator(FIRST_GROUP).first().waitFor();
      await page.waitForTimeout(900);
      assert.match(await focused(page), /^H2 Bunks/);
      await tabTo(page, /^INPUT .*Acorns$/);
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Acorn Owls");
      // The next field is a choice: opened, moved in and left by key, choosing nothing.
      await page.keyboard.press("Tab");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await picture(page, "5-keyboard-choice");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      await tabTo(page, /Badgers$/);
      await saved(page).waitFor();
      await page.keyboard.press("Home");
      for (
        let n = 0;
        !(await focused(page)).startsWith("A Generated Schedule");
        n++
      ) {
        assert.ok(n < 60, "Shift+Tab never came back to the menu");
        await page.keyboard.press("Shift+Tab");
      }
      await page.keyboard.press("Enter");
      await page.locator(GENERATE).waitFor();
      await tabTo(page, /^BUTTON .*Generate a schedule/);
      await page.keyboard.press("Enter");
      const cells = await built(page);
      assert.notEqual(await focused(page), "", "the cursor was lost");
      await keptAfterReload(page, cells);
    }));

  for (const [name, size] of [
    ["1024", TABLET],
    ["390", PHONE]
  ] as const) {
    it(`by touch, ${name} wide`, () =>
      chrome.walked(size, async (page) => {
        await opened(page);
        await page.waitForTimeout(2500);
        await picture(page, `6-roots-${name}`);
        await goByTouch(page, "groups");
        const field = page.locator(FIRST_GROUP).first();
        await field.tap();
        await field.fill("Acorn Owls");
        await field.press("Enter");
        await saved(page).waitFor();
        await picture(page, `7-groups-${name}`);
        await goByTouch(page, "generatedSchedule");
        await page.locator(GENERATE).tap();
        const cells = await built(page);
        await keptAfterReload(page, cells);
      }));
  }

  it("stops a build when told to, and changes nothing", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      await menu(page, "generatedSchedule").click();
      // Clicked from inside the page, as soon as it is there: the core is quick.
      await page.evaluate(() => {
        const look = (): void => {
          const all = (root: ParentNode): HTMLElement[] =>
            [...root.querySelectorAll<HTMLElement>("*")].flatMap((el) => [
              el,
              ...(el.shadowRoot ? all(el.shadowRoot) : [])
            ]);
          const stop = all(document).find(
            (el) => el.dataset["id"] === "stop-build"
          );
          if (stop === undefined) {
            requestAnimationFrame(look);
          } else {
            stop.click();
            stop.querySelector("button")?.click();
          }
        };
        requestAnimationFrame(look);
      });
      await page.locator(GENERATE).click();
      await page.waitForTimeout(2500);
      assert.equal(await page.locator('[data-id="busy"]').count(), 0);
      assert.equal(
        await page.evaluate(() => sessionStorage.getItem("app-week")),
        null
      );
      // And the next build is whole.
      await page.locator(GENERATE).click();
      await built(page);
    }));

  it("drags by finger exactly what it drags by mouse", async () => {
    /** Each drag's request, as the door was asked it: a tile onto a cell, then a cell onto a cell. */
    const asked = async (size: Size): Promise<string[]> => {
      const all: string[] = [];
      await chrome.walked(
        size,
        async (page) => {
          await opened(page);
          const session = await page.context().newCDPSession(page);
          const touch = (type: string, at?: { x: number; y: number }) =>
            session.send("Input.dispatchTouchEvent", {
              type: type as "touchStart",
              touchPoints: at === undefined ? [] : [at]
            });
          const drag = async (from: Locator, to: Locator): Promise<void> => {
            await from.scrollIntoViewIfNeeded();
            const [a, z] = [await from.boundingBox(), await to.boundingBox()];
            assert.ok(a && z);
            const at = (part: number): { x: number; y: number } => {
              const [x, y] = [a.x + a.width / 3, a.y + a.height / 3];
              return {
                x: x + (z.x + z.width / 2 - x) * part,
                y: y + (z.y + z.height / 2 - y) * part
              };
            };
            if (size.touch) {
              await touch("touchStart", at(0));
              await page.waitForTimeout(600);
              for (let n = 1; n <= 12; n++) {
                await touch("touchMove", at(n / 12));
                await page.waitForTimeout(25);
                if (n === 9) {
                  await picture(
                    page,
                    `9-dragged-by-finger-${String(all.length)}`
                  );
                }
              }
              await touch("touchEnd");
            } else {
              await page.mouse.move(at(0).x, at(0).y);
              await page.mouse.down();
              await page.mouse.move(at(0).x + 9, at(0).y + 9, { steps: 3 });
              await page.mouse.move(at(1).x, at(1).y, { steps: 12 });
              await page.mouse.up();
            }
          };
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
          await menu(page, "generatedSchedule").click();
          await page.locator(GENERATE).click();
          await built(page);
          const cells = page.locator(`${BUILT_CELL}[draggable=true]`);
          const tile = page.locator("c-build-palette [draggable=true]").nth(1);
          for (const from of [tile, cells.nth(0)]) {
            await page.reload();
            await cells.first().waitFor();
            await page.waitForTimeout(1200);
            await drag(from, from === tile ? cells.nth(0) : cells.nth(1));
            await page.waitForFunction(
              () => (window as unknown as { sent: string[] }).sent.length > 0
            );
            all.push(
              ...(await page.evaluate(
                () => (window as unknown as { sent: string[] }).sent
              ))
            );
          }
        },
        { allowed: [NOT_YET, NOT_YET] }
      );
      return all;
    };
    const { width, height } = TABLET;
    const byMouse = await asked({ width, height });
    assert.equal(byMouse.length, 2);
    assert.notEqual(byMouse[0], byMouse[1]);
    assert.deepEqual(await asked(TABLET), byMouse);
  });

  it("shows a screen's word in passing, and keeps a problem until it is closed", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      const say = (detail: object): Promise<boolean> =>
        page.locator("c-roots").evaluate(
          (el, sent) =>
            el.dispatchEvent(
              new CustomEvent("lightning__showtoast", {
                detail: sent,
                bubbles: true,
                composed: true
              })
            ),
          detail
        );
      await say({ title: "Renamed.", variant: "success" });
      await say({
        title: "The list could not be downloaded",
        message: "Try again.",
        variant: "error"
      });
      await picture(page, "10-pop-ups");
      const problem = page.getByRole("alert").filter({ hasText: "Try again." });
      await problem.waitFor();
      await page.getByText("Renamed.").waitFor({ state: "detached" });
      await problem.getByRole("button", { name: "Close" }).click();
      // Closed, by pointer or by key, the cursor is back where it was.
      const place = menu(page, "groups");
      for (const close of [
        () => problem.getByRole("button", { name: "Close" }).click(),
        () => problem.getByRole("button", { name: "Close" }).press("Enter")
      ]) {
        await say({
          title: "Not renamed",
          message: "Try again.",
          variant: "error"
        });
        await place.focus();
        await close();
        assert.equal(await problem.count(), 0);
        assert.match(await focused(page), /^A Bunks/);
      }
    }));

  it("shows the screen first on a phone, its menu closed to one row", () =>
    chrome.walked(PHONE, async (page) => {
      await opened(page);
      const says = () => row(page).getAttribute("aria-expanded");
      const roots = page.locator("c-roots");
      assert.equal(await says(), "false");
      assert.equal(await page.locator("c-menu").isVisible(), false);
      assert.ok(((await roots.boundingBox())?.y ?? 999) < 100);
      await row(page).tap();
      assert.equal(await says(), "true");
      assert.ok(await menu(page, "roots").isVisible());
      await picture(page, "13-menu-open-390");
      await row(page).tap();
      assert.equal(await says(), "false");

      // Choosing a screen, here by key, closes it, and the cursor is on that screen.
      await row(page).focus();
      await page.keyboard.press("Enter");
      await tabTo(page, /^A Bunks/);
      await page.keyboard.press("Enter");
      await page.locator(FIRST_GROUP).first().waitFor();
      assert.equal(await says(), "false");
      assert.equal(await page.locator("c-menu").isVisible(), false);
      await page.waitForTimeout(900);
      assert.match(await focused(page), /^H2 Bunks/);

      // Wide, the menu is beside the screen as ever, with no row.
      await page.setViewportSize(DESK);
      assert.ok(await page.locator("c-menu").isVisible());
      assert.equal(await row(page).isVisible(), false);
    }));

  it("says on the closed menu that something in it needs a look", () =>
    chrome.walked(
      PHONE,
      async (page) => {
        await opened(page);
        await page
          .getByRole("button", { name: "Menu Needs a look", exact: true })
          .waitFor();
      },
      {
        start: (page) =>
          page.route("**/camp.json", async (route) => {
            const camp = (await (await route.fetch()).json()) as {
              program: object;
            };
            await route.fulfill({
              json: { ...camp, program: { ...camp.program, days: [] } }
            });
          })
      }
    ));

  it("keeps the terms out of Settings until they are this page's, with no blank left", async () => {
    const file = (name: string): string =>
      readFileSync(path.join(BUILT, name), "utf8");
    const [whole, html] = [file("app.js"), file("index.html")];
    const BLANKS = [
      "[WEBSITE]",
      "[EFFECTIVE DATE]",
      "[GOVERNING LAW]",
      "[SECURITY CONTACT]"
    ];
    /** Settings, with only these left blank, on a page that says the terms are its own, or doesn't. */
    const settings = (left: readonly string[], own: boolean, shown: boolean) =>
      chrome.walked(
        DESK,
        async (page) => {
          await opened(page);
          await menu(page, "learned").click();
          await page.locator('c-about [data-id="copyright"]').waitFor();
          const ways = page.getByRole("button", {
            name: /Terms of Use|AI Use Policy/
          });
          const about = page.locator("c-about");
          const says = await about.innerText();
          assert.equal(await ways.count(), shown ? 2 : 0, left.join());
          assert.equal(says.includes("The short version"), shown, left.join());
          assert.doesNotMatch(says, /\[[A-Z]/);
          if (shown) {
            await ways.first().click();
            await about.getByText("Effective filled.").waitFor();
          }
        },
        {
          allowed: NOT_LEARNED,
          start: async (page) => {
            await page.route("**/app.js", (route) =>
              route.fulfill({
                contentType: "text/javascript",
                body: BLANKS.filter((one) => !left.includes(one)).reduce(
                  (now, one) => now.replaceAll(one, "filled"),
                  whole
                )
              })
            );
            await page.route("http://127.0.0.1:*/", (route) =>
              route.fulfill({
                contentType: "text/html",
                body: own
                  ? html.replace(/data-terms="[^"]*"/, 'data-terms="shown"')
                  : html
              })
            );
          }
        }
      );
    await settings([], true, true);
    await settings([], false, false);
    for (const one of BLANKS) {
      await settings([one], true, false);
    }
  });

  it("says in Settings only what is so on this page", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await menu(page, "learned").click();
        const all = page.locator('[data-screen="learned"]:visible').last();
        await page.getByRole("button", { name: "Getting started" }).click();
        await picture(page, "11-settings");
        const says = await all.innerText();
        for (const untrue of [
          /Salesforce/,
          /AppExchange/,
          /\badmin/i,
          /connect/i,
          /\bAI\b|artificial/,
          /export/i,
          /uninstall/i,
          /has learned/,
          /isn't here yet/
        ]) {
          assert.doesNotMatch(says, untrue);
        }
        // The one step that works here: the walk by mouse is its clicks.
        assert.deepEqual(
          await page.locator("c-guide [data-click]").allInnerTexts(),
          ["Generated Schedule", "Generate a schedule"]
        );
        assert.equal(
          await page.locator("c-about .notes-rule").isVisible(),
          false
        );
        // Its parts are the ones whose licences the page gives, all of them.
        const parts = await page
          .locator('c-about [data-id="parts"] li')
          .allInnerTexts();
        const licences = await page.evaluate(async () =>
          (await fetch("licences.txt")).text()
        );
        assert.deepEqual(
          parts.map((part) => part.replace(/ \([^(]*\)$/, "")),
          `\n${licences}`
            .split(`\n${"-".repeat(72)}\n`)
            .map((one) => /^\s*(.*), in /.exec(one)?.[1])
        );
        assert.equal(
          await page.locator('[data-id="licence-text"]').getAttribute("href"),
          "licences.txt"
        );
      },
      { allowed: NOT_LEARNED }
    ));

  it("offers no support code when something fails that it can't explain", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await opened(page);
        await menu(page, "generatedSchedule").click();
        await page.locator(GENERATE).click();
        const refusal = page.locator(".scheduler-refusal:visible").first();
        await refusal.waitFor();
        await picture(page, "16-not-explained");
        assert.doesNotMatch(
          await refusal.innerText(),
          /support|\w{3}-\w{3}\./i
        );
      },
      {
        start: async (page) => {
          await page.route("**/engine.wasm", (route) =>
            route.fulfill({ contentType: "application/wasm", body: "broken" })
          );
          await page.addInitScript(() => {
            // Its code and what went wrong are said there: new each time.
            console.error = () => undefined;
          });
        }
      }
    ));

  it("shows where the cursor is in high contrast, which takes shadows away", () =>
    chrome.walked(DESK, async (page) => {
      await page.emulateMedia({ forcedColors: "active" });
      await opened(page);
      await menu(page, "groups").click();
      await page.locator(FIRST_GROUP).first().waitFor();
      await page.waitForTimeout(900);
      const seen = new Set<string>();
      for (let n = 0; n < 40; n++) {
        await page.keyboard.press("Tab");
        const [what, line] = await page.evaluate(() => {
          let at = document.activeElement;
          while (at?.shadowRoot?.activeElement) {
            at = at.shadowRoot.activeElement;
          }
          if (at === null || at === document.body) {
            return ["", ""];
          }
          const { outlineStyle, outlineWidth } = getComputedStyle(at);
          return [at.tagName, `${outlineStyle} ${outlineWidth}`];
        });
        if (what !== "") {
          seen.add(what);
          assert.equal(line, "solid 2px", what);
        }
      }
      assert.ok(seen.has("INPUT") && seen.has("BUTTON"));
      await picture(page, "14-high-contrast");
    }));

  it("is sent squeezed, with every licence", () =>
    chrome.walked(DESK, async (page) => {
      await opened(page);
      for (const file of ["app.js", "engine.wasm", "app.css"]) {
        const headers = await page.evaluate(
          async (name) => Object.fromEntries((await fetch(name)).headers),
          file
        );
        assert.match(headers["content-encoding"] ?? "", /^(br|gzip)$/, file);
        assert.match(headers["cache-control"] ?? "", /no-transform/, file);
      }
      const sample = await page.evaluate(async () => {
        const reply = await fetch("sample-camp/sample-camp.xlsx");
        return `${String(reply.status)} ${reply.headers.get("content-type") ?? ""}`;
      });
      assert.match(sample, /^200 .*spreadsheetml/);
      const licences = await page.evaluate(async () => {
        const link = document.querySelector<HTMLLinkElement>("[rel=license]");
        return (await fetch(link?.href ?? "")).text();
      });
      for (const whose of [
        "@lwc/engine-dom",
        "@lwc/synthetic-shadow",
        "serde_json",
        "Inter,",
        "Copyright (c) 2016 The Polymer Project Authors",
        "Copyright (c) 2014 The Polymer Authors",
        "hashbrown 0",
        "dlmalloc 0"
      ]) {
        assert.ok(licences.includes(whose), whose);
      }
      assert.match(licences, /Copyright .*Salesforce/i);
    }));
});
