/**
 * Our lightning-* against Salesforce's own reference for the real ones (its bundled component docs,
 * .claude/salesforce/experience-lwc-base-components-integrate): what each takes, says, and does by key.
 */
import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import { BUILT, script, versionIn } from "../build.ts";
import {
  focused,
  picture,
  startChrome,
  type Chrome,
  type Size
} from "./chrome.ts";

const HERE = import.meta.dirname;
const LWC = path.resolve(HERE, "../../../force-app/main/default/lwc");
const OURS = path.join(HERE, "../lwc/lightning");
const SIZE: Size = { width: 1024, height: 768 };

const camel = (name: string): string =>
  name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/** What a stand-in takes: its own `@api`s, and those of the stand-in it is built on. */
function takes(name: string): Set<string> {
  const code = readFileSync(path.join(OURS, name, `${name}.js`), "utf8");
  const own = [...code.matchAll(/@api(?: get)? (\w+)/g)].map(
    ([, one = ""]) => one
  );
  const base = /from "lightning\/(\w+)"/.exec(code)?.[1];
  return new Set([...own, ...(base === undefined ? [] : takes(base))]);
}

/** What any element takes, and what the compiler reads itself. */
const ANYONES =
  /^(class|style|key|slot|title|id|role|tabindex|hidden|data-.*|aria-.*|on.*|lwc:.*|for:.*|iterator:.*)$/;

describe("the lightning-* stand-ins", () => {
  let chrome: Chrome;
  let folder: string;
  before(async () => {
    folder = mkdtempSync(path.join(tmpdir(), "stand-ins-"));
    const { code } = await script(path.join(HERE, "stand-ins-page.ts"), [
      path.join(HERE, "lwc")
    ]);
    writeFileSync(path.join(folder, "app.js"), code);
    writeFileSync(
      path.join(folder, "index.html"),
      `<!doctype html><html lang="en"><title>Stand-ins</title><link rel="icon" href="data:,"><script src="app.js" defer></script><body><link rel="stylesheet" href="app.css"></body></html>`
    );
    copyFileSync(path.join(BUILT, "_headers"), path.join(folder, "_headers"));
    copyFileSync(
      path.join(versionIn(), "app.css"),
      path.join(folder, "app.css")
    );
    chrome = await startChrome(
      folder,
      "A page made to show each stand-in with words of its own, not a screen of the app"
    );
  });
  after(async () => {
    await chrome.stop();
    rmSync(folder, { recursive: true, force: true });
  });

  const heard = (page: Page): Promise<string[]> =>
    page.evaluate(() =>
      (window as unknown as { heard: string[] }).heard.splice(0)
    );
  /** A method or property of a part, as a screen's own code asks for it. */
  const ask = (page: Page, id: string, name: string, ...given: string[]) =>
    page.evaluate(
      ([part, what, sent]) => {
        const at = (
          window as unknown as { part: (id: string) => Record<string, unknown> }
        ).part(part);
        const one = at[what];
        const answer: unknown =
          typeof one === "function" ? one.apply(at, sent) : one;
        return JSON.parse(JSON.stringify(answer ?? null)) as unknown;
      },
      [id, name, given] as const
    );
  const part = (page: Page, id: string) => page.locator(`[data-id="${id}"]`);

  it("are there for every one a screen uses, and take all it is given", () => {
    const missing = new Set<string>();
    let uses = 0;
    for (const component of readdirSync(LWC)) {
      const file = path.join(LWC, component, `${component}.html`);
      if (!existsSync(file)) {
        continue;
      }
      const html = readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "");
      for (const [, tag = "", given = ""] of html.matchAll(
        /<lightning-([\w-]+)((?:\s+[\w:-]+(?:=(?:"[^"]*"|\{[^}]*\}))?)*)\s*\/?>/g
      )) {
        uses += 1;
        const name = camel(tag);
        if (!existsSync(path.join(OURS, name))) {
          missing.add(`lightning-${tag} (${component})`);
          continue;
        }
        // maxlength is maxLength to the compiler, as in HTML.
        const has = new Set([...takes(name)].map((one) => one.toLowerCase()));
        const attributes = given.replace(/"[^"]*"|\{[^}]*\}/g, "");
        for (const [one] of attributes.matchAll(/[\w:-]+/g)) {
          if (!ANYONES.test(one) && !has.has(camel(one).toLowerCase())) {
            missing.add(`lightning-${tag} ${one} (${component})`);
          }
        }
      }
    }
    assert.ok(uses > 100, `only ${String(uses)} uses read`);
    assert.deepEqual([...missing], []);
  });

  it("draws every icon a screen names, and makes every kind of field one asks for", () => {
    const missing = new Set<string>();
    const outlines = readFileSync(path.join(OURS, "icon/icon.js"), "utf8");
    const types = /TYPES = new Set\(([^)]*)\)/.exec(
      readFileSync(path.join(OURS, "input/input.js"), "utf8")
    )?.[1];
    let icons = 0;
    let fields = 0;
    for (const component of readdirSync(LWC)) {
      for (const kind of ["html", "js"]) {
        const file = path.join(LWC, component, `${component}.${kind}`);
        if (!existsSync(file)) {
          continue;
        }
        const code = readFileSync(file, "utf8");
        // In a script too: a template may take its icon's name from one.
        for (const [name] of code.matchAll(/utility:\w+/g)) {
          icons += 1;
          if (!outlines.includes(`"${name}":`)) {
            missing.add(`${name} (${component})`);
          }
        }
        for (const [, given = ""] of code.matchAll(
          /<lightning-input\s([^>]*)>/g
        )) {
          fields += 1;
          const type = /\btype=("\w+"|\{\w+\})/.exec(given)?.[1] ?? '"text"';
          if (types?.includes(type) !== true) {
            missing.add(`lightning-input type ${type} (${component})`);
          }
        }
      }
    }
    assert.ok(icons > 10 && fields > 20, `${String(icons)}, ${String(fields)}`);
    assert.deepEqual([...missing], []);
  });

  it("a button is heard, and not at all when it is off", () =>
    chrome.walked(SIZE, async (page) => {
      /** Where it is, as a hand would: a disabled one takes it and says nothing. */
      const press = async (id: string): Promise<void> => {
        const box = await part(page, id).getByRole("button").boundingBox();
        assert.ok(box);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      };
      const both = async (): Promise<string[]> => {
        await press("button");
        await press("iconButton");
        return heard(page);
      };
      assert.deepEqual(await both(), ["button click", "iconButton click"]);
      await page.evaluate(() => {
        (window as unknown as { turnOff: (off: boolean) => void }).turnOff(
          true
        );
      });
      assert.deepEqual(await both(), []);
    }));

  it("a day and a time are handed over when left, and a list's choice when made", () =>
    chrome.walked(SIZE, async (page) => {
      await part(page, "date").locator("input").focus();
      await page.keyboard.type("07082026");
      assert.deepEqual(await heard(page), []);
      await part(page, "before").focus();
      assert.deepEqual(await heard(page), ['date change "2026-07-08"']);
      assert.equal(await ask(page, "date", "value"), "2026-07-08");
      await part(page, "time").locator("input").focus();
      await page.keyboard.type("0130PM");
      await part(page, "before").focus();
      assert.deepEqual(await heard(page), ['time change "13:30:00.000"']);

      await part(page, "choice").getByRole("combobox").focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      const [chosen] = await heard(page);
      assert.match(chosen ?? "", /^choice change "[abc]"$/);
      assert.equal(
        `choice change "${String(await ask(page, "choice", "value"))}"`,
        chosen
      );
      // And by pointer, another.
      await part(page, "choice").getByRole("combobox").click();
      const box = await page
        .getByRole("option", { name: "Another version" })
        .boundingBox();
      assert.ok(box);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      assert.deepEqual(await heard(page), ['choice change "c"']);
    }));

  it("a button's menu opens, is moved in and chosen from by key", () =>
    chrome.walked(SIZE, async (page) => {
      const button = part(page, "menu").getByRole("button");
      await part(page, "before").focus();
      await page.keyboard.press("Tab");
      assert.equal(await focused(page), "BUTTON Start from");
      assert.equal(await button.getAttribute("aria-expanded"), "false");
      await page.keyboard.press("Enter");
      assert.equal(await button.getAttribute("aria-expanded"), "true");
      assert.equal(await focused(page), "DIV Last week");
      await picture(page, "8-stand-ins");
      await page.keyboard.press("ArrowUp");
      assert.equal(await focused(page), "DIV Another version");
      await page.keyboard.press("ArrowDown");
      assert.equal(await focused(page), "DIV Last week");
      await page.keyboard.type("an");
      assert.equal(await focused(page), "DIV Another version");
      await page.keyboard.press("Escape");
      assert.equal(await focused(page), "BUTTON Start from");
      assert.deepEqual(await heard(page), ["menu open", "menu close"]);
      await page.keyboard.press("ArrowUp");
      assert.equal(await focused(page), "DIV Another version");
      await page.keyboard.press("Home");
      await page.keyboard.press("Enter");
      assert.equal(await focused(page), "BUTTON Start from");
      assert.deepEqual(await heard(page), [
        "menu open",
        'menu select "a"',
        "menu close"
      ]);
      // Tab from inside goes on from the button.
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Tab");
      assert.match(await focused(page), /^INPUT/);
      assert.equal(await button.getAttribute("aria-expanded"), "false");
    }));

  it("a button's menu works by pointer, and not at all when it is off", () =>
    chrome.walked(SIZE, async (page) => {
      const button = part(page, "menu").getByRole("button");
      await button.click();
      // By where it is: Playwright's own click is thrown by the imitation shadow DOM here.
      const box = await page
        .getByRole("menuitem", { name: "A version" })
        .boundingBox();
      assert.ok(box);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      assert.deepEqual(await heard(page), [
        "menu open",
        'menu select "b"',
        "menu close"
      ]);
      await button.click();
      await page.mouse.click(1000, 740);
      await button.click();
      await button.click();
      assert.deepEqual(await heard(page), [
        "menu open",
        "menu close",
        "menu open",
        "menu close"
      ]);
      await page.evaluate(() => {
        (window as unknown as { turnOff: (off: boolean) => void }).turnOff(
          true
        );
      });
      assert.ok(await button.isDisabled());
      assert.ok(
        await part(page, "boxes").getByRole("checkbox").first().isDisabled()
      );
      assert.ok(
        await part(page, "buttons").getByRole("radio").first().isDisabled()
      );
      const notes = part(page, "notes").getByRole("textbox");
      assert.equal(await notes.isEditable(), false);
      await notes.focus();
      assert.match(await focused(page), /^TEXTAREA/);
    }));

  it("a set of boxes says all that is picked, in the options' order, and what is missing", () =>
    chrome.walked(SIZE, async (page) => {
      const set = page.getByRole("group", { name: "Days" });
      const box = (name: string) => set.getByRole("checkbox", { name });
      assert.ok(await box("Another version").isChecked());
      assert.ok(!(await box("Last week").isChecked()));
      await ask(page, "boxes", "focus");
      await page.keyboard.press("Space");
      assert.deepEqual(await heard(page), [
        "boxes focus",
        'boxes change ["a","c"]'
      ]);
      assert.deepEqual(await ask(page, "boxes", "value"), ["a", "c"]);
      await box("Another version").click();
      await box("Last week").click();
      assert.deepEqual(await heard(page), [
        'boxes change ["a"]',
        "boxes change []"
      ]);
      assert.equal(await ask(page, "boxes", "checkValidity"), false);
      assert.equal(await set.getByText("Complete this field.").count(), 0);
      await part(page, "before").focus();
      await set.getByText("Complete this field.").waitFor();
      assert.deepEqual(await heard(page), ["boxes blur"]);
      await box("A version").click();
      assert.equal(await set.getByText("Complete this field.").count(), 0);
      await ask(page, "boxes", "setCustomValidity", "Not that day.");
      assert.equal(await ask(page, "boxes", "reportValidity"), false);
      await set.getByText("Not that day.").waitFor();
      await ask(page, "boxes", "setCustomValidity", "");
      assert.equal(await ask(page, "boxes", "reportValidity"), true);
    }));

  it("one of a few is picked by key and pointer, as dots and as buttons", () =>
    chrome.walked(SIZE, async (page) => {
      const dots = page.getByRole("group", { name: "Keep" });
      const buttons = page.getByRole("group", { name: "Together" });
      assert.equal(await dots.getByRole("radio", { checked: true }).count(), 0);
      await ask(page, "dots", "focus");
      await page.keyboard.press("Space");
      await page.keyboard.press("ArrowDown");
      assert.deepEqual(await heard(page), [
        'dots change "a"',
        'dots change "b"'
      ]);
      // The other set, without a name of its own, is its own.
      const picked = buttons.getByRole("radio", { name: "A version" });
      assert.ok(await picked.isChecked());
      await buttons.getByRole("radio", { name: "Last week" }).click();
      assert.ok(!(await picked.isChecked()));
      assert.ok(
        await dots.getByRole("radio", { name: "A version" }).isChecked()
      );
      assert.deepEqual(await heard(page), ['buttons change "a"']);
      assert.equal(await ask(page, "buttons", "value"), "a");
    }));

  it("a list of choices says it must be filled, and what is wrong", () =>
    chrome.walked(SIZE, async (page) => {
      const choice = part(page, "choice").getByRole("combobox");
      const says = async (): Promise<(string | null)[]> => [
        await choice.getAttribute("aria-required"),
        await choice.getAttribute("aria-invalid")
      ];
      assert.deepEqual(await says(), ["true", null]);
      await choice.focus();
      await part(page, "before").focus();
      await part(page, "choice").getByText("Complete this field.").waitFor();
      assert.deepEqual(await says(), ["true", "true"]);
    }));

  it("rings where the keys are in an open list or menu, and dots the one chosen", () =>
    chrome.walked(SIZE, async (page) => {
      /** Our forest, 6 to 1 on the list: a ring, so not told by colour alone. */
      const RING = "solid 2px rgb(31, 102, 81)";
      const line = (el: Element): string => {
        const { outlineStyle, outlineWidth, outlineColor } =
          getComputedStyle(el);
        return `${outlineStyle} ${outlineWidth} ${outlineColor}`;
      };
      await part(page, "before").focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      assert.equal(
        await page.getByRole("menuitem", { name: "Last week" }).evaluate(line),
        RING
      );
      await page.keyboard.press("Escape");

      await part(page, "choice").getByRole("combobox").focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.press("ArrowDown");
      const option = (name: string) => page.getByRole("option", { name });
      const dot = (el: Element): string =>
        getComputedStyle(el, "::after").backgroundColor;
      assert.equal(await option("A version").evaluate(line), RING);
      assert.notEqual(await option("Last week").evaluate(line), RING);
      assert.equal(await option("Last week").evaluate(dot), "rgb(31, 102, 81)");
      assert.notEqual(
        await option("A version").evaluate(dot),
        "rgb(31, 102, 81)"
      );
      await picture(page, "15-open-list");
    }));

  it("many lines of text are told at every key, and a blank is refused when left", () =>
    chrome.walked(SIZE, async (page) => {
      const notes = page.getByRole("textbox", { name: "Notes" });
      assert.equal(await notes.inputValue(), "as saved");
      await ask(page, "notes", "focus");
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("a");
      await page.keyboard.press("Enter");
      await page.keyboard.type("b");
      assert.deepEqual(await heard(page), [
        'notes change "a"',
        'notes change "a\\n"',
        'notes change "a\\nb"'
      ]);
      await notes.fill("");
      assert.equal(await ask(page, "notes", "checkValidity"), false);
      await part(page, "before").focus();
      await part(page, "notes").getByText("Complete this field.").waitFor();
      await notes.fill("back");
      assert.equal(
        await part(page, "notes").getByText("Complete this field.").count(),
        0
      );
    }));

  it("a day and a moment are said in the camp's time", () =>
    chrome.walked(SIZE, async (page) => {
      const says = async (id: string): Promise<string> =>
        (await part(page, id).innerText()).replace(/\s+/g, " ").trim();
      assert.equal(await says("day"), "Mon, Jul 6");
      assert.equal(await says("moment"), "Jul 5, 9:05 PM");
      assert.equal(await says("plain"), "Jul 6, 2026");
      assert.equal(await says("none"), "");
    }));
});
