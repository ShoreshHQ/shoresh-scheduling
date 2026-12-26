/**
 * The first page, /try/, in a real Chrome: a choice of Small Camp, Medium Camp and Start From Blank
 * in the app's own look, with nothing else on it but "This is a preview". Each is chosen by mouse,
 * by finger on a phone and by keyboard alone, and opens its own camp.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import {
  focused,
  picture,
  startChrome,
  type Chrome,
  type Size
} from "./chrome.ts";
import { BUILT } from "../build.ts";

const DESK: Size = { width: 1440, height: 900 };
const PHONE: Size = { width: 390, height: 844, touch: true };
const CHOICES = [
  ["Small Camp", "small"],
  ["Medium Camp", "medium"],
  ["Start From Blank", "blank"]
] as const;
const SMALL_WORDS = new Set("a an the and or of to for in on by".split(" "));

/** Headings and buttons capitalize each word, but the small ones in the middle (the design guide). */
function isEachWordCapitalized(words: string): boolean {
  const all = words.split(" ");
  return all.every(
    (word, i) =>
      /^[A-Z]/.test(word) ||
      (SMALL_WORDS.has(word) && i > 0 && i < all.length - 1)
  );
}

/** What is on the page that says something, and nothing it hides from a reader. */
const said = (page: Page): Promise<string> =>
  page.evaluate(() => document.body.innerText.trim());

/** The camp has opened: its own first screen is there. */
async function arrivedAt(page: Page, key: string): Promise<void> {
  await page.waitForURL(new RegExp(`/try/${key}/$`));
  if (key === "blank") {
    await page.locator('[data-id="camp-name"] input').waitFor();
  } else {
    await page.locator('c-roots [data-card="weeks"]').waitFor();
  }
}

const tabs = async (page: Page, times: number): Promise<void> => {
  for (let n = 0; n < times; n++) {
    await page.keyboard.press("Tab");
  }
};

const back = async (page: Page): Promise<void> => {
  await page.getByRole("link", { name: "All Camps" }).click();
  await page.getByRole("heading", { name: "Choose a Camp" }).waitFor();
  await page.locator("a.choice").first().waitFor();
};

describe("the first page", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome(BUILT);
  });
  after(() => chrome.stop());

  for (const [where, size] of [
    ["desk", DESK],
    ["phone", PHONE]
  ] as const) {
    it(`offers the three choices and the day line and a preview note, and no other words: ${where}`, () =>
      chrome.walked(
        size,
        async (page) => {
          await page.getByRole("heading", { name: "Choose a Camp" }).waitFor();
          await page.locator("a.choice").first().waitFor();
          assert.equal(await page.locator("h1").count(), 1);
          assert.deepEqual(
            await page.locator("a.choice .choice-name").allInnerTexts(),
            CHOICES.map(([name]) => name)
          );
          // A heading, each choice (a made-up camp says how big it is), and the one note.
          const lines = (await said(page))
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line !== "");
          assert.deepEqual(
            lines.filter((line) => !/^\d+ Groups · \d+ Activities$/.test(line)),
            [
              "Choose a Camp",
              ...CHOICES.map(([name]) => name),
              "The preview starts over after a day.",
              "This is a preview"
            ]
          );
          assert.equal(lines.at(-1), "This is a preview");
          // One quiet line, near the choices, in the muted text; not twice.
          const line = page.locator("#starts-over");
          assert.equal(await line.count(), 1);
          const [after, first] = await Promise.all([
            line.boundingBox(),
            page.locator("a.choice").last().boundingBox()
          ]);
          assert.ok(after && first && after.y >= first.y + first.height);
          assert.equal(
            await line.evaluate((one) => getComputedStyle(one).color),
            await page
              .locator("footer.preview p")
              .evaluate((one) => getComputedStyle(one).color)
          );
          for (const words of [
            "Choose a Camp",
            ...CHOICES.map(([name]) => name)
          ]) {
            assert.ok(isEachWordCapitalized(words), words);
          }
          // Nothing is wider than the screen, and each choice is big enough for a finger.
          assert.ok(
            await page.evaluate(
              () =>
                document.documentElement.scrollWidth <=
                document.documentElement.clientWidth
            )
          );
          for (const box of await page.locator("a.choice").evaluateAll((all) =>
            all.map((one) => {
              const { height, width, left, right } =
                one.getBoundingClientRect();
              return { height, width, left, right };
            })
          )) {
            assert.ok(box.height >= 44 && box.width >= 44);
            assert.ok(box.left >= 0 && box.right <= size.width);
          }
          // The note is last on the page and reached by scrolling, never covering a choice.
          const note = page.getByText("This is a preview", { exact: true });
          await note.scrollIntoViewIfNeeded();
          const [last, box] = await Promise.all([
            page.locator("a.choice").last().boundingBox(),
            note.boundingBox()
          ]);
          assert.ok(last && box && box.y >= last.y + last.height);
          await picture(page, `40-first-page-${where}`);
        },
        { at: "try/" }
      ));
  }

  for (const [where, size] of [
    ["desk", DESK],
    ["phone", PHONE]
  ] as const) {
    it(`opens each choice's own camp by ${size.touch ? "finger" : "mouse"}, and back: ${where}`, () =>
      chrome.walked(
        size,
        async (page) => {
          for (const [name, key] of CHOICES) {
            await page.locator("a.choice").first().waitFor();
            const link = page.getByRole("link", { name });
            if (size.touch) {
              await link.tap();
            } else {
              await link.click();
            }
            await arrivedAt(page, key);
            await back(page);
          }
        },
        { at: "try/" }
      ));
  }

  it("opens each choice's own camp by keyboard alone, and shows where the cursor is", () =>
    chrome.walked(
      DESK,
      async (page) => {
        await page.locator("a.choice").first().waitFor();
        for (const [at, [name, key]] of CHOICES.entries()) {
          // The way to it: the choices in order from the top, and each is seen when it is reached.
          await tabs(page, at + 1);
          assert.match(await focused(page), new RegExp(`^A ${name}`));
          const ring = await page
            .locator("a.choice:focus-visible")
            .evaluate((el) => {
              const { boxShadow, outlineStyle } = getComputedStyle(el);
              return `${boxShadow} ${outlineStyle}`;
            });
          assert.doesNotMatch(ring, /^none none$/);
          await picture(page, `41-first-page-keyboard-${key}`);
          await page.keyboard.press("Enter");
          await arrivedAt(page, key);
          // The way back is on every camp's page, by the keyboard (before the menu, from Roots' heading): from nowhere (a blank
          // camp) forwards, and from Roots' heading, where the keyboard is put once the camp has opened, back.
          if (key !== "blank") {
            // It is put there a moment after the camp shows, so it is waited for, not raced.
            await page.waitForFunction(() => {
              let at = document.activeElement;
              while (at?.shadowRoot?.activeElement) {
                at = at.shadowRoot.activeElement;
              }
              return at?.hasAttribute("data-heading") === true;
            });
          }
          const step = key === "blank" ? "Tab" : "Shift+Tab";
          for (
            let n = 0;
            n < 40 && !(await focused(page)).includes("All Camps");
            n++
          ) {
            await page.keyboard.press(step);
          }
          assert.match(await focused(page), /All Camps/);
          await page.keyboard.press("Enter");
          await page.getByRole("heading", { name: "Choose a Camp" }).waitFor();
          await page.locator("a.choice").first().waitFor();
        }
        // And back up the choices with Shift and Tab.
        await tabs(page, CHOICES.length);
        await page.keyboard.press("Shift+Tab");
        assert.match(await focused(page), /^A Medium Camp/);
      },
      { at: "try/" }
    ));

  for (const [where, size] of [
    ["1440", DESK],
    ["390", PHONE]
  ] as const) {
    for (const [name, key] of CHOICES) {
      it(`shows each camp's first screen: ${name} at ${where}`, () =>
        chrome.walked(
          size,
          async (page) => {
            await page.locator("a.choice").first().waitFor();
            await page
              .getByRole("link", { name: new RegExp(`^${name}`) })
              .click();
            await arrivedAt(page, key);
            await page.waitForTimeout(600);
            await picture(page, `50-first-screen-${key}-${where}`);
          },
          { at: "try/" }
        ));
    }
  }
});
