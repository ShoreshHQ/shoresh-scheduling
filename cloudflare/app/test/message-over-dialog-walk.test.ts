/**
 * A passing message while a question is open over the page: it never covers the question's title,
 * its Close or its buttons, one message or several, and the question never moves when one comes or
 * goes, so nothing shifts under the pointer. A tall question still scrolls, its buttons in reach,
 * in a short window. Every question over the page shares the one rule (page.css,
 * .slds-modal); Update to match is the one walked, a long list.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Page } from "playwright-core";
import { picture, useChrome, type Size } from "./chrome.ts";
import { generate, generated, to } from "./fit-walk.ts";
import { DESK, opened } from "./walk-steps.ts";
import { twoOf } from "./week-screens.ts";

/** Shoresh is for a computer's screen: 1440 and 1024 wide. */
const LAPTOP: Size = { width: 1024, height: 768 };
/** A short window, where a long question has to scroll. */
const SHORT: Size = { width: 1024, height: 600 };

const ONE_LINE = { title: "Saved." };
const TWO_LINES = {
  title: "Couldn't save.",
  message:
    "Someone else changed this week while you were working on it. Read it again before you go on."
};

/** A message, as a screen says one; it stays until closed. */
async function say(
  page: Page,
  said: { title: string; message?: string }
): Promise<void> {
  await page.evaluate((detail) => {
    document.dispatchEvent(
      new CustomEvent("lightning__showtoast", {
        detail: { ...detail, mode: "sticky" }
      })
    );
  }, said);
}

async function closeAll(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const close of document.querySelectorAll<HTMLElement>(
      ".toast .slds-button"
    )) {
      close.click();
    }
  });
}

interface Looked {
  readonly box: number[];
  readonly covered: string[];
  readonly parts: number;
  readonly lines: number[];
  /** The newest message and its Close are drawn whole, nothing of them scrolled out of sight. */
  readonly newestWhole: boolean;
}

/** The open question's box, and each of its title, Close and buttons that a message is over. */
function look(page: Page): Promise<Looked> {
  return page.evaluate(() => {
    // Each component's parts are reached through its shadowRoot (the imitation hides them).
    const deep = (selector: string, from: ParentNode = document): Element[] => {
      const found: Element[] = [];
      const visit = (at: ParentNode): void => {
        for (const el of at.querySelectorAll("*")) {
          if (el.matches(selector)) found.push(el);
          if (el.shadowRoot) visit(el.shadowRoot);
        }
      };
      visit(from);
      return found;
    };
    const r = (b: DOMRect): number[] =>
      [b.left, b.top, b.right, b.bottom].map(Math.round);
    const open = deep(".slds-modal").filter(
      (m) => m.getBoundingClientRect().height > 0
    );
    const dialog = open.at(-1);
    if (dialog === undefined) {
      return {
        box: [],
        covered: ["no question open"],
        parts: 0,
        lines: [],
        newestWhole: false
      };
    }
    const [container = null] = deep(".slds-modal__container", dialog);
    const parts = deep(
      ".slds-modal__title, .slds-modal__close, .slds-modal__footer button",
      dialog
    ).filter((p) => p.getBoundingClientRect().height > 0);
    const messages = [...document.querySelectorAll(".toast")];
    const covered: string[] = [];
    for (const part of parts) {
      const p = part.getBoundingClientRect();
      for (const m of messages) {
        const b = m.getBoundingClientRect();
        // A message scrolled out of its room is not drawn there.
        const room = m.parentElement?.getBoundingClientRect() ?? b;
        const top = Math.max(b.top, room.top);
        const bottom = Math.min(b.bottom, room.bottom);
        if (
          bottom > top &&
          b.left < p.right &&
          b.right > p.left &&
          top < p.bottom &&
          bottom > p.top
        ) {
          covered.push(
            `"${part.textContent.trim()}" ${r(p).join(",")} under "${m.textContent.trim()}" ${r(b).join(",")}`
          );
        }
      }
    }
    const lines = messages.map((m) => {
      const words = m.querySelector("p");
      return words === null
        ? 0
        : Math.round(
            words.getBoundingClientRect().height /
              parseFloat(getComputedStyle(words).lineHeight)
          );
    });
    const newest = messages.at(-1);
    const whole = (el: Element | null | undefined): boolean => {
      if (el === null || el === undefined) return false;
      const b = el.getBoundingClientRect();
      const room = newest?.parentElement?.getBoundingClientRect() ?? b;
      return (
        b.height > 0 &&
        b.top >= room.top - 1 &&
        b.bottom <= room.bottom + 1 &&
        b.bottom <= window.innerHeight
      );
    };
    return {
      box: container === null ? [] : r(container.getBoundingClientRect()),
      covered,
      parts: parts.length,
      lines,
      newestWhole:
        newest === undefined ||
        (whole(newest) && whole(newest.querySelector(".slds-button")))
    };
  });
}

/** One message, two lines, then three at once: nothing covered, and the question never moved. */
async function checked(page: Page, name: string): Promise<void> {
  const still = await look(page);
  assert.ok(still.parts >= 2, `${name}: its title and buttons weren't found`);
  for (const [said, what] of [
    [[ONE_LINE], "one"],
    [[TWO_LINES], "two-lines"],
    [[ONE_LINE, TWO_LINES, ONE_LINE], "three"]
  ] as const) {
    for (const one of said) {
      await say(page, one);
    }
    await page.waitForTimeout(300);
    await picture(page, `${name}-${what}`);
    const now = await look(page);
    console.log(name, what, JSON.stringify(now));
    assert.equal(
      now.lines.length,
      said.length,
      `${name}, ${what}: not every message came`
    );
    if (what === "two-lines") {
      assert.ok(
        now.lines.some((n) => n >= 2),
        `${name}: the long message took one line ${JSON.stringify(now)}`
      );
    }
    assert.deepEqual(now.covered, [], `${name}, ${what}: covered`);
    assert.ok(
      now.newestWhole,
      `${name}, ${what}: the newest message is cut off ${JSON.stringify(now)}`
    );
    assert.deepEqual(
      now.box,
      still.box,
      `${name}, ${what}: the question moved`
    );
    await closeAll(page);
    await page.waitForTimeout(300);
    assert.deepEqual(
      (await look(page)).box,
      still.box,
      `${name}, ${what}: the question moved when it went`
    );
  }
}

/** A week built, Swim put in it, and Swim deleted from setup: Update to match has a long list. */
async function swimDeleted(page: Page): Promise<void> {
  await opened(page);
  const week = await generated(page).then(() => generate(page));
  const built = await week.all();
  const { one } = twoOf(built);
  await week.type(one, "Swim");
  await week.shows(built, { [one]: "Swim" });
  await to(page, "activities");
  await page
    .getByRole("button", { name: "Delete Swim" })
    .first()
    .click({ force: true });
  const confirm = page.locator("[role=dialog], [role=alertdialog]", {
    has: page.getByRole("button", { name: "Delete Swim" })
  });
  await confirm.waitFor();
  await confirm.getByRole("button", { name: "Delete Swim" }).click();
  await page.locator(".toast", { hasText: "Deleted" }).waitFor();
  await closeAll(page);
}

async function updateToMatch(page: Page): Promise<void> {
  for (const control of [
    'c-menu [data-screen="generatedSchedule"]',
    '[data-id="menu-update-to-match"]'
  ]) {
    await page.locator(control).evaluate((el: HTMLElement) => {
      el.click();
    });
  }
  await page
    .locator('[data-id="setup-match"] [data-id="change"]')
    .first()
    .waitFor();
}

describe("a message while a question is open", () => {
  const chrome = useChrome();

  for (const size of [DESK, LAPTOP]) {
    const w = String(size.width);
    it(`covers no title, Close or button, and moves nothing, ${w}`, () =>
      chrome.walked(size, async (page) => {
        await swimDeleted(page);
        await updateToMatch(page);
        await checked(page, `update-to-match-${w}`);
      }));
  }

  it("a tall question in a short window: its list scrolls and its buttons stay in reach", () =>
    chrome.walked(SHORT, async (page) => {
      await swimDeleted(page);
      await updateToMatch(page);
      await say(page, TWO_LINES);
      await page.waitForTimeout(300);
      assert.equal(
        (await look(page)).lines.length,
        1,
        "the message didn't come"
      );
      await picture(page, "update-to-match-short");
      const reach = await page.evaluate(() => {
        // Each component's parts are reached through its shadowRoot (the imitation hides them).
        const deep = (selector: string, from: ParentNode): Element[] => {
          const found: Element[] = [];
          const visit = (at: ParentNode): void => {
            for (const el of at.querySelectorAll("*")) {
              if (el.matches(selector)) found.push(el);
              if (el.shadowRoot) visit(el.shadowRoot);
            }
          };
          visit(from);
          return found;
        };
        const dialog = deep(".slds-modal", document).find(
          (m) => m.getBoundingClientRect().height > 0
        );
        const [content = null] =
          dialog === undefined ? [] : deep(".slds-modal__content", dialog);
        const buttons =
          dialog === undefined
            ? []
            : deep(".slds-modal__footer button", dialog);
        return {
          scrolls:
            content !== null && content.scrollHeight > content.clientHeight,
          buttons: buttons.map((b) => {
            const r = b.getBoundingClientRect();
            const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
            // The page answers with a component; its own shadowRoot, with what is inside it.
            let hit = document.elementFromPoint(x, y);
            while (hit?.shadowRoot) {
              const inner = hit.shadowRoot.elementFromPoint(x, y);
              if (inner === null || inner === hit) break;
              hit = inner;
            }
            return {
              says: b.textContent.trim(),
              inWindow: r.top >= 0 && r.bottom <= window.innerHeight,
              reached: hit !== null && b.contains(hit)
            };
          })
        };
      });
      console.log("short", JSON.stringify(reach));
      assert.ok(reach.scrolls, "the list doesn't scroll");
      assert.ok(reach.buttons.length > 0, "no buttons found");
      for (const b of reach.buttons) {
        assert.ok(b.inWindow && b.reached, `out of reach ${JSON.stringify(b)}`);
      }
      assert.deepEqual((await look(page)).covered, [], "covered");
    }));
});
