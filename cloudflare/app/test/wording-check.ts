/**
 * After a walk: every heading, button, tab and menu item the page shows follows the one wording rule
 * (scripts/wording-rule.js), the rule `npm run check:wording` holds for the screens' files. This is the
 * second half of that check: it sees what a file scan cannot, the words built while the app runs.
 *
 * Camp words and a camp's own names stay outside: a name made of the camp's words (Assign Seats, Time
 * blocks), a sentence, a name with a number or a comma in it, and the exceptions scripts/wording.js
 * names with their reasons. Everything else that is shown as a name must keep the rule.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Page } from "playwright-core";
import { wordingProblems } from "../../../scripts/wording-rule.js";
import { TERMS } from "../door/words.ts";

/** One thing on the page that is named: what it is, and its name as a reader hears it. */
export interface Named {
  readonly kind: string;
  readonly name: string;
  /** The separate pieces of text inside it, when it is made of several (a name and a mark beside it). */
  readonly pieces?: readonly string[];
}

/** Every visible heading, button, tab and menu item, looking inside components. */
export const namesOnPage = (page: Page): Promise<Named[]> =>
  page.evaluate(() => {
    const found: { kind: string; name: string; pieces: string[] }[] = [];
    // A document the camp reads (the terms, the open-source notices), whose own headings are its text.
    const DOCUMENTS = new Set(["C-ABOUT", "C-TERMS-PAGE", "C-TERMS-TEXT"]);
    const ROLES = new Set([
      "button",
      "tab",
      "menuitem",
      "menuitemradio",
      "menuitemcheckbox",
      "heading"
    ]);
    const visible = (el: Element): boolean => {
      for (let at: Element | null = el; at; at = at.parentElement) {
        if (
          at.hasAttribute("hidden") ||
          at.getAttribute("aria-hidden") === "true" ||
          at.hasAttribute("inert")
        ) {
          return false;
        }
      }
      const style = getComputedStyle(el);
      return (
        style.visibility !== "hidden" &&
        style.display !== "none" &&
        el.getClientRects().length > 0
      );
    };
    const kindOf = (el: Element): string | null => {
      const role = el.getAttribute("role");
      if (role !== null) {
        return ROLES.has(role) ? role : null;
      }
      if (/^H[1-6]$/.test(el.tagName)) {
        return "heading";
      }
      return el.tagName === "BUTTON" || el.tagName === "SUMMARY"
        ? "button"
        : null;
    };
    const piecesOf = (el: Element): string[] => {
      const out: string[] = [];
      const read = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
          if (text !== "") {
            out.push(text);
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          node.childNodes.forEach(read);
        }
      };
      el.childNodes.forEach(read);
      return out;
    };
    const walk = (root: ParentNode, inDocument: boolean): void => {
      for (const el of root.querySelectorAll("*")) {
        const kind = kindOf(el);
        if (
          kind !== null &&
          !(inDocument && kind === "heading") &&
          visible(el)
        ) {
          const label = el.getAttribute("aria-label");
          const named = label !== null && label.trim() !== "";
          const pieces = named ? [] : piecesOf(el);
          const name = (named ? label : pieces.join(" "))
            .replace(/\s+/g, " ")
            .trim();
          if (name !== "") {
            found.push({ kind, name, pieces });
          }
        }
        if (el.shadowRoot !== null) {
          walk(el.shadowRoot, inDocument || DOCUMENTS.has(el.tagName));
        }
      }
    };
    walk(document, false);
    return found;
  });

const ROOT = path.resolve(import.meta.dirname, "../../..");
const escape = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** What the screens' check lets off, each with its reason (scripts/wording-exceptions.json). */
const LET_OFF = new Set<string>(
  (
    JSON.parse(
      readFileSync(path.join(ROOT, "scripts/wording-exceptions.json"), "utf8")
    ) as { text: string }[]
  ).map((one) => one.text)
);

/**
 * The words of a status mark (a dot beside an entry: "Changed since"): said to a reader beside the entry's
 * own name, never a button's, so they stay as the marks have them. Read from the templates that draw them.
 */
function marks(): ReadonlySet<string> {
  const found = new Set<string>();
  const lwc = path.join(ROOT, "force-app/main/default/lwc");
  for (const folder of readdirSync(lwc)) {
    const file = path.join(lwc, folder, `${folder}.html`);
    if (existsSync(file)) {
      for (const m of readFileSync(file, "utf8").matchAll(
        /<c-dot[^>]*?\slabel="([^"{]+)"/g
      )) {
        found.add(m[1] ?? "");
      }
    }
  }
  return found;
}

/** What the screens' files say, read once: their names, the patterns of made names, the answers. */
interface Screens {
  /** Each name that keeps the rule, by its lowercase, as the screens spell it (without a trailing …). */
  readonly spelled: ReadonlyMap<string, string>;
  /** Made names that keep the rule (`Restore {x}`), as patterns: what stands for {x} is not judged. */
  readonly made: readonly RegExp[];
  /** The answers to a question (a button each), which the questions' own words keep. */
  readonly answers: ReadonlySet<string>;
}
let known: Screens | undefined;
function screens(): Screens {
  if (known === undefined) {
    const { scanAll } = createRequire(import.meta.url)(
      path.join(ROOT, "scripts/wording.js")
    ) as {
      scanAll: () => {
        found: { text: string; problems: string[] }[];
        options: { text: string }[];
      };
    };
    const { found, options } = scanAll();
    const kept = found
      .filter(({ problems }) => problems.length === 0)
      .map(({ text }) => text.replace(/…$/, ""));
    known = {
      spelled: new Map(
        kept
          .filter((text) => !/[{}$]/.test(text))
          .map((text) => [text.toLowerCase(), text])
      ),
      made: kept
        // A made name says something of its own (not only {x}{x}), or it would match anything.
        .filter(
          (text) =>
            text.includes("{x}") &&
            /[A-Za-z]{3,}/.test(text.replace(/\{x\}/g, ""))
        )
        .map(
          (text) =>
            new RegExp(`^${text.split("{x}").map(escape).join("[\\s\\S]+?")}$`)
        ),
      answers: new Set([
        ...options.map(({ text }) => text.replace(/…$/, "")),
        ...marks()
      ])
    };
  }
  return known;
}

const pluralsOf = (word: string): string[] => {
  const lower = word.toLowerCase();
  return [
    lower,
    /[^aeiou]y$/.test(lower) ? `${lower.slice(0, -1)}ies` : `${lower}s`,
    `${lower}es`
  ];
};

/**
 * `name` with each camp word (the standard ones, and `campWords` the camp has chosen) turned into a
 * placeholder: what is left is Shoresh's own wording, and that must keep the rule.
 */
export function withoutCampWords(
  name: string,
  campWords: readonly string[] = []
): string {
  const words = [
    ...TERMS.flatMap(([, word]) => pluralsOf(word)),
    ...campWords.flatMap(pluralsOf)
  ]
    .filter((word, index, all) => all.indexOf(word) === index)
    .sort((a, b) => b.length - a.length);
  return name.replace(
    new RegExp(
      `(?<![\\w'’])(?:${words.map(escape).join("|")})(?![\\w'’])`,
      "gi"
    ),
    "{x}"
  );
}

/** Whether `name` is a camp's own, a sentence or a made name: outside the rule, as the screens' check has it. */
const outside = (name: string): boolean =>
  LET_OFF.has(name) ||
  /[0-9{}"“”():;,/?!@#%&=+]/.test(name) ||
  /\.(?!\.\.|$)/.test(name) ||
  /[.]$/.test(name.replace(/(\.\.\.|…)$/, "")) ||
  name.split(/\s+/).length > 8 ||
  !/[A-Za-z]/.test(name);

/** A saved version's own name when the app made it ("Before Try another"): data, in a button's name. */
const MADE_VERSION = /^(Restore|Rename|Delete|Open) Before [A-Z]/;

/** Whether one name keeps the rule, or is outside it (a camp's own, a sentence, an answer, a made name). */
function keeps(name: string, campWords: readonly string[]): string | null {
  const bare = name.replace(/…$/, "");
  if (LET_OFF.has(bare) || LET_OFF.has(name) || MADE_VERSION.test(name)) {
    return null;
  }
  // The screens' own name for it, in other capitals.
  const spelled = screens().spelled.get(bare.toLowerCase());
  if (spelled !== undefined && spelled !== bare) {
    return `the screens say "${spelled}"`;
  }
  if (
    spelled !== undefined ||
    outside(name) ||
    screens().answers.has(bare) ||
    screens().made.some((pattern) => pattern.test(name))
  ) {
    return null;
  }
  const problems = wordingProblems(withoutCampWords(name, campWords));
  return problems.length > 0 ? problems.join(" ") : null;
}

/** Each name shown that breaks the rule, as `kind "name": the words` (empty when all keep it). */
export function wordingBreaks(
  names: readonly Named[],
  campWords: readonly string[] = [],
  typed: readonly string[] = []
): string[] {
  const broken = new Set<string>();
  // What a person typed in is the camp's own (a version's name): it stands as {x}, as a camp word does.
  const data = [...typed]
    .filter((text) => text.length >= 3)
    .sort((a, b) => b.length - a.length);
  const masked = (text: string): string =>
    data.reduce((so, one) => so.split(one).join("{x}"), text);
  for (const one of names) {
    const { kind, pieces = [] } = one;
    const name = masked(one.name);
    const wrong = keeps(name, campWords);
    if (wrong === null) {
      continue;
    }
    // A name made of several pieces of text (a name and a mark beside it): each piece on its own.
    const each = pieces.map((piece) => keeps(masked(piece), campWords));
    if (pieces.length > 1 && each.every((one) => one === null)) {
      continue;
    }
    broken.add(`${kind} "${one.name}": ${wrong}`);
  }
  return [...broken];
}

/** What was typed into a field during the walk (see chrome.ts): the camp's own names. */
export const typedOnPage = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const seen = (window as unknown as { __typed?: Set<string> }).__typed;
    return seen === undefined ? [] : [...seen];
  });

/** After a walk: nothing shown as a heading, button, tab or menu item breaks the rule. */
export async function keepsTheWordingRule(
  page: Page,
  campWords: readonly string[] = []
): Promise<string[]> {
  return wordingBreaks(
    await namesOnPage(page),
    campWords,
    await typedOnPage(page)
  );
}
