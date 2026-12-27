/**
 * After a walk: every heading, button, tab and menu item the page shows follows the one wording rule
 * (scripts/wording-rule.js), the rule `npm run check:wording` holds for the screens' files. This is the
 * second half of that check: it sees what a file scan cannot, the words built while the app runs.
 *
 * Outside the rule, and only these: a camp's own typed words (the camp words a walk is told of) and names
 * (what was typed in), a line of more than eight words, a heading that is a sentence, and the exceptions
 * scripts/wording.js names with their reasons. Shoresh's own standard words ("Time Blocks") keep the rule,
 * and so does a button that ends in a stop, or holds a comma, a colon, a number or an &: those split a name
 * into parts, and each part is judged.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Page } from "playwright-core";
import { wordingProblems } from "../../../scripts/wording-rule.js";

/** One thing on the page that is named: what it is, and its name as a reader hears it. */
export interface Named {
  readonly kind: string;
  readonly name: string;
  /** The separate pieces of text inside it, when it is made of several (a name and a mark beside it). */
  readonly pieces?: readonly string[];
  /** Whether its name is a label a reader hears (an aria-label or a tooltip), not words shown. */
  readonly labelled?: boolean;
}

/** Every visible heading, button, tab and menu item, looking inside components. */
export const namesOnPage = (page: Page): Promise<Named[]> =>
  page.evaluate(() => {
    const found: {
      kind: string;
      name: string;
      pieces: string[];
      labelled: boolean;
    }[] = [];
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
      // A link made to look and act as a button is one for a reader (an <a> styled as slds-button).
      if (
        el.tagName === "A" &&
        (el.getAttribute("class") ?? "").includes("button")
      ) {
        return "button";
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
          // A control that says it is read aloud (a hand card: its words shown are hidden from a reader and
          // said in its label) has a spoken line, not a name.
          if (el.hasAttribute("data-spoken")) {
            continue;
          }
          // A line of a list that is pressed to open it (the Why list's and the ask's problem lines: "Archery ·
          // Acorns: 1 still needed by Tuesday"), and the counter of that list ("3 short · 10 to look at"), are
          // sentences, marked by where they come from: data-sentence on the line itself, or on the host whose own shadow holds the counter's row (never what is slotted in).
          const home = el.getRootNode();
          if (
            el.hasAttribute("data-sentence") ||
            (home instanceof ShadowRoot &&
              home.host.hasAttribute("data-sentence"))
          ) {
            continue;
          }
          const label = el.getAttribute("aria-label");
          const seen = piecesOf(el);
          // A label that goes on from the words on the screen ("Swim" shown, "Swim, 3 placed" said) is a
          // spoken line about it: the words shown are the name, the rest is said and not a name's.
          const flat = (label ?? "").replace(/\s+/g, " ").trim();
          const first = seen[0] ?? "";
          const goesOn =
            first !== "" &&
            flat.startsWith(first) &&
            (/^(,|:| ·)/.test(flat.slice(first.length)) ||
              (flat.endsWith(".") && flat.charAt(first.length) === " ")) &&
            flat.length > first.length;
          const named = label !== null && flat !== "" && !goesOn;
          const pieces = named ? [] : seen;
          const name = (named ? flat : pieces.join(" "))
            .replace(/\s+/g, " ")
            .trim();
          if (name !== "") {
            found.push({ kind, name, pieces, labelled: named });
          }
          // An icon button (no words of its own) says what it is in its tooltip as well.
          const tip = el.getAttribute("title");
          if (tip !== null && tip.trim() !== "" && pieces.length === 0) {
            found.push({
              kind: "tooltip",
              name: tip.replace(/\s+/g, " ").trim(),
              pieces: [],
              labelled: true
            });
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
 * The pieces of a spoken line (scripts/wording-spoken.json): said aloud for a control with no words on
 * screen, and not its name. Each names the text it comes from, which a test finds in the screens' files.
 */
export const SPOKEN = JSON.parse(
  readFileSync(path.join(ROOT, "scripts/wording-spoken.json"), "utf8")
) as { part: string; source: string; why: string; pattern?: string }[];
/** A part that is a spoken line, alone or after a name that keeps the rule ("Music" then "has no location"). */
const spoken = (part: string): boolean =>
  SPOKEN.some((one) => {
    if (part === one.part) {
      return true;
    }
    if (one.pattern !== undefined && new RegExp(one.pattern).test(part)) {
      return true;
    }
    if (!part.endsWith(` ${one.part}`)) {
      return false;
    }
    return wordingProblems(part.slice(0, -one.part.length - 1)).length === 0;
  });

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
  /**
   * The answers with a value in them (`Change it to {x}`), as patterns: only one with three or more words
   * of its own, so that none (`Keep {x}`) can let any button off.
   */
  readonly madeAnswers: readonly RegExp[];
}
/** A made name (`Restore {x}`) as a pattern: anything may stand for {x}. */
const patternOf = (text: string): RegExp =>
  new RegExp(`^${text.split("{x}").map(escape).join("([\\s\\S]+?)")}$`);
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
        .map(patternOf),
      answers: new Set([
        ...options.map(({ text }) => text.replace(/…$/, "")),
        ...marks()
      ]),
      madeAnswers: options
        .map(({ text }) => text)
        .filter(
          (text) =>
            text.includes("{x}") &&
            (text.replace(/\{x\}/g, " ").match(/[A-Za-z]{2,}/g) ?? []).length >=
              3
        )
        .map(patternOf)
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
 * `name` with each of the camp's own words (`campWords`, the ones a camp typed over Shoresh's) turned into
 * a placeholder. Shoresh's own standard words ("Time Blocks") are not masked: they keep the rule.
 */
export function withoutCampWords(
  name: string,
  campWords: readonly string[] = []
): string {
  const words = campWords
    .flatMap(pluralsOf)
    .filter((word, index, all) => all.indexOf(word) === index)
    .sort((a, b) => b.length - a.length);
  if (words.length === 0) {
    return name;
  }
  return name.replace(
    new RegExp(
      `(?<![\\w'’])(?:${words.map(escape).join("|")})(?![\\w'’])`,
      "gi"
    ),
    "{x}"
  );
}

/**
 * Whether `name` is a line of words rather than a name, outside the rule: nothing in it to read, more
 * than eight words, or (a heading only) a sentence ending in a stop. A button, tab or menu item is judged
 * whatever it ends with: "save the thing." is a button that breaks the rule.
 */
const sentence = (name: string, kind: string): boolean =>
  !/[A-Za-z]/.test(name) ||
  name.split(/\s+/).length > 8 ||
  (kind === "heading" &&
    (/[.?!:]$/.test(name.replace(/(\.\.\.|…)$/, "")) ||
      /\.(?!\.\.|$)/.test(name)));

/**
 * Whether a made name's pattern (`Restore {x}`) has this name, with what stands for {x} keeping the rule
 * too: the camp's typed words and names were already stood for, so what is left is Shoresh's to judge.
 */
const madeBy = (pattern: RegExp, name: string): boolean => {
  const found = pattern.exec(name);
  return (
    found?.slice(1).every((part) => wordingProblems(part).length === 0) ?? false
  );
};

/** A saved version's own name when the app made it ("Before Try another"): data, in a button's name. */
const MADE_VERSION =
  /^(Restore|Rename|Delete|Open|Undo) (Before|Started) [A-Z]|^Published schedule(, Versions)?$/;
/** A file the app offers (Sample camp (made up).xlsx): a file's name is data a person can rename. */
const FILE_NAME = /\.(xlsx|csv|pdf)$/;

/**
 * The parts of a name that are the words of Shoresh: a number, a quoted name and a mark of punctuation
 * (a comma, a colon, &, /) stand for something else and split the name, each part judged on its own,
 * so none of them lets a whole name off.
 */
function parts(name: string): string[] {
  return name
    .replace(/[“"][^”"]*[”"]/g, " {x} ")
    .replace(/\S*\d\S*/g, " {x} ")
    .split(/[():;,&/?!@#%=+·]+|\.(?!\.\.)/)
    .map((part) => part.replace(/…$/, "").trim())
    .filter((part) => part !== "");
}

/** Where a name stands: its kind, whether it is one piece of several, whether it is a label said aloud. */
interface Where {
  readonly kind: string;
  readonly piece: boolean;
  readonly labelled: boolean;
}

/**
 * Whether an exception may let a name off: the screens' own spelling is looked at first, and a button, tab
 * or menu item is let off by one only as a piece beside its name (a mark), never as the whole of its name.
 */
const lets = (at: Where): boolean => at.piece || at.kind === "heading";

/** One part: the screens' own spelling, an answer, a made name, else the rule with camp words stood for. */
function keepsPart(
  part: string,
  campWords: readonly string[],
  at: Where
): string | null {
  const bare = withoutCampWords(part, campWords)
    .replace(/\{x\}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // A mark's words beside a name are let off first; any other name has the screens' spelling looked at first.
  if (at.piece && LET_OFF.has(part)) {
    return null;
  }
  const spelled = screens().spelled.get(part.toLowerCase());
  if (spelled !== undefined && spelled !== part) {
    return `the screens say "${spelled}"`;
  }
  if (
    (lets(at) && LET_OFF.has(part)) ||
    (at.labelled && (spoken(part) || spoken(bare))) ||
    MADE_VERSION.test(part)
  ) {
    return null;
  }
  if (
    spelled !== undefined ||
    screens().answers.has(part) ||
    screens().made.some((pattern) => madeBy(pattern, part))
  ) {
    return null;
  }
  const problems = wordingProblems(withoutCampWords(part, campWords));
  return problems.length > 0 ? problems.join(" ") : null;
}

/** Whether one name keeps the rule, or is outside it (a camp's own, a sentence, an answer, a made name). */
function keeps(
  name: string,
  campWords: readonly string[],
  at: Where
): string | null {
  const bare = name.replace(/…$/, "");
  // A mark's words beside a name are let off first; any other name has the screens' spelling looked at first.
  if (at.piece && (LET_OFF.has(bare) || LET_OFF.has(name))) {
    return null;
  }
  const spelled = screens().spelled.get(bare.toLowerCase());
  if (spelled !== undefined && spelled !== bare) {
    return `the screens say "${spelled}"`;
  }
  if (
    (lets(at) && (LET_OFF.has(bare) || LET_OFF.has(name))) ||
    MADE_VERSION.test(name) ||
    FILE_NAME.test(name)
  ) {
    return null;
  }
  if (
    spelled !== undefined ||
    sentence(name, at.kind) ||
    screens().answers.has(bare) ||
    screens().madeAnswers.some((pattern) => pattern.test(bare)) ||
    screens().made.some((pattern) => madeBy(pattern, name))
  ) {
    return null;
  }
  const wrong = parts(name)
    .map((part) => keepsPart(part, campWords, at))
    .filter((one): one is string => one !== null);
  return wrong.length > 0 ? wrong.join(" ") : null;
}

/**
 * A count beside a name is a note, not a name: a number on its own and the words after it ("5" "activities"),
 * or a piece that starts with a number ("3 electives"). Only a text made of several pieces has them
 * (a name and a count beside it); "Add 1 activity" in one piece is a button's name and is judged.
 */
function withoutCountNotes(pieces: readonly string[]): string[] {
  const out: string[] = [];
  let after = false;
  for (const piece of pieces) {
    const number = /^\W*\d+\W*$/.test(piece);
    if (!number && !after && !/^\W*\d+\s+\D/.test(piece)) {
      out.push(piece);
    }
    after = number;
  }
  return out;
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
    const labelled = one.labelled ?? false;
    const wrong = keeps(name, campWords, { kind, piece: false, labelled });
    if (wrong === null) {
      continue;
    }
    // A name made of several pieces of text (a name and a mark beside it): each piece on its own.
    const each = withoutCountNotes(pieces).map((piece) =>
      keeps(masked(piece), campWords, { kind, piece: true, labelled: false })
    );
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

/**
 * Now, in the middle of a walk: what is open at this moment (a menu a walk then closes) keeps the rule,
 * as keepsTheWordingRule holds for what is shown at the end.
 */
export async function mustKeepTheWordingRule(
  page: Page,
  campWords: readonly string[] = []
): Promise<void> {
  assert.deepEqual(
    await keepsTheWordingRule(page, campWords),
    [],
    "a heading, button, tab or menu item breaks the wording rule (scripts/wording-rule.js)"
  );
}
