/**
 * After a walk: every heading, button, tab and menu item the page shows follows the one wording rule
 * (scripts/wording-rule.js), the rule `npm run check:wording` holds for the screens' files. This is the
 * second half of that check: it sees what a file scan cannot, the words built while the app runs.
 *
 * Camp words and a camp's own names stay outside: a name made of the camp's words (Assign Seats, Time
 * blocks), a sentence, a name with a number or a comma in it, and the exceptions scripts/wording.js
 * names with their reasons. Everything else that is shown as a name must keep the rule.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Page } from "playwright-core";
import { wordingProblems } from "../../../scripts/wording-rule.js";
import { TERMS } from "../door/words.ts";

/** One thing on the page that is named: what it is, and its name as a reader hears it. */
export interface Named {
  readonly kind: string;
  readonly name: string;
}

/** Every visible heading, button, tab and menu item, looking inside components. */
export const namesOnPage = (page: Page): Promise<Named[]> =>
  page.evaluate(() => {
    const found: { kind: string; name: string }[] = [];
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
    const walk = (root: ParentNode): void => {
      for (const el of root.querySelectorAll("*")) {
        const kind = kindOf(el);
        if (kind !== null && visible(el)) {
          const label = el.getAttribute("aria-label");
          const name = (
            label !== null && label.trim() !== "" ? label : el.textContent
          )
            .replace(/\s+/g, " ")
            .trim();
          if (name !== "") {
            found.push({ kind, name });
          }
        }
        if (el.shadowRoot !== null) {
          walk(el.shadowRoot);
        }
      }
    };
    walk(document);
    return found;
  });

const ROOT = path.resolve(import.meta.dirname, "../../..");
/** What the screens' check lets off, each with its reason (scripts/wording-exceptions.json). */
const LET_OFF = new Set<string>(
  (
    JSON.parse(
      readFileSync(path.join(ROOT, "scripts/wording-exceptions.json"), "utf8")
    ) as { text: string }[]
  ).map((one) => one.text)
);

/**
 * Each name the screens' files give a button, tab, heading or menu item and that keeps the rule, by its
 * lowercase: a name shown with other capitals than its screen gives it is a stale or mistyped one.
 */
let known: ReadonlyMap<string, string> | undefined;
function screenNames(): ReadonlyMap<string, string> {
  if (known === undefined) {
    const { scanAll } = createRequire(import.meta.url)(
      path.join(ROOT, "scripts/wording.js")
    ) as {
      scanAll: () => { found: { text: string; problems: string[] }[] };
    };
    known = new Map(
      scanAll()
        .found.filter(
          ({ text, problems }) => problems.length === 0 && !/[{}$]/.test(text)
        )
        .map(({ text }) => [text.replace(/…$/, "").toLowerCase(), text])
    );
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
/** Shoresh's own terms in their standard words, as a pattern: the camp's own words may replace them. */
const escape = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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

/** Each name shown that breaks the rule, as `kind "name": the words` (empty when all keep it). */
export function wordingBreaks(
  names: readonly Named[],
  campWords: readonly string[] = []
): string[] {
  const broken = new Set<string>();
  for (const { kind, name } of names) {
    // The screens' own name for it, in other capitals.
    const screens = screenNames().get(name.replace(/…$/, "").toLowerCase());
    if (screens !== undefined && screens !== name.replace(/…$/, "")) {
      broken.add(`${kind} "${name}": the screens say "${screens}"`);
      continue;
    }
    if (outside(name)) {
      continue;
    }
    const problems = wordingProblems(withoutCampWords(name, campWords));
    if (problems.length > 0) {
      broken.add(`${kind} "${name}": ${problems.join(" ")}`);
    }
  }
  return [...broken];
}

/** After a walk: nothing shown as a heading, button, tab or menu item breaks the rule. */
export async function keepsTheWordingRule(
  page: Page,
  campWords: readonly string[] = []
): Promise<string[]> {
  return wordingBreaks(await namesOnPage(page), campWords);
}
