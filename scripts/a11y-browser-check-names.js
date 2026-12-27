/**
 * What the real-browser check (a11y-browser-check.mjs) looks things up by, read from its source and
 * held against the screens: a name written whole must be a name a screen holds (scripts/wording.js
 * lists them), a heading or button's name must keep the wording rule, and a name with a camp's word
 * in it (`${DAY}`) is judged on the words around it. The org run is by hand, in the shared test
 * org; this is the same look in seconds, in Jest (2026-12-27: 20 of its lines looked for names a
 * rule had changed the day before).
 *
 * Read: names given to named(), isMenuLink(), chooseOption(), arrowTo(), openRailMenu(), openFromMenu()
 * and `name:`, a `const X = /^Name$/`, and a plain `startsWith("...")` of a menu entry; a name that has
 * a camp's word in it is read for each run of plain words around it. Not read: names held in a
 * variable made elsewhere (BUILD, PUBLISH) or a pattern that is more than words.
 *
 * Limit: a rename of a very common word (Cancel, Notes) can survive, because the old word is still
 * elsewhere in the code (a name no screen holds is judged by the screens' whole text).
 *
 * Not seen: a name built while the screen runs from a camp's words (`Add ${t.s("FixedActivity")}`:
 * listed in ELSEWHERE with where it comes from, so a rename of it in the screen is not caught here),
 * and a pattern that is more than words (a choice of two names, a class of letters).
 */
const fs = require("node:fs");
const path = require("node:path");
const { wordingProblems } = require("./wording-rule.js");

const ROOT = path.resolve(__dirname, "..");

// \x60 is a back quote. A pattern as written: /^Name$/ or new RegExp(`^Name$`), "i" flag too.
const LITERAL = String.raw`(?:\/\^([^/\n]+?)(?:\$|\\b)?\/|new RegExp\(\s*\x60\^([^\x60]+?)\$?\x60(?:,\s*"i")?\s*\))`;
const LOOKUPS = [
  // named(/^Name$/, { tag: "button" }), isMenuLink(/^Roots/), chooseOption(/^Name$/)
  {
    re: new RegExp(
      String.raw`(?:named|isMenuLink|chooseOption)\(\s*${LITERAL}([^;]{0,80})`,
      "g"
    ),
    look: (m) => m[3],
    // named(/^Name$/) with no tag looks for any element: a button's name is held to the rule too.
    anyTag: true
  },
  // A menu entry compared as plain text: label.startsWith(`${word} Seats`)
  {
    re: /\.startsWith\(\s*(?:\x60([^\x60]+)\x60|"([^"]+)")/g,
    look: () => 'tag: "button"'
  },
  // A row of a menu, by the arrow keys or from the rail: arrowTo(/^Name$/), openRailMenu(/^Name/),
  // and openFromMenu(label, /^Menu entry/, /^Heading$/): menu items keep the wording rule too.
  {
    re: new RegExp(String.raw`(?:arrowTo|openRailMenu)\(\s*${LITERAL}`, "g"),
    look: () => 'tag: "button"'
  },
  {
    re: new RegExp(
      String.raw`openFromMenu\(\s*[^,]+,\s*${LITERAL}(?:\s*,\s*${LITERAL})?`,
      "g"
    ),
    look: () => 'tag: "button"',
    second: true
  },
  // { tag: "button", name: /^Name$/ }, { name: new RegExp(...) }
  {
    re: new RegExp(String.raw`(.{0,60})\bname:\s*${LITERAL}`, "g"),
    look: (m) => m[1],
    flip: true
  },
  // const chevron = new RegExp(`^${X} Details$`)
  { re: new RegExp(String.raw`const \w+ = ${LITERAL}`, "g"), look: () => "" }
];

/** `${...}` of a template, braces inside it (a pattern's `[${}]`) counted, each made "{x}". */
function withoutInterpolations(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "$" && text[i + 1] === "{") {
      let depth = 0;
      let j = i + 1;
      for (; j < text.length; j++) {
        if (text[j] === "{") depth++;
        if (text[j] === "}" && --depth === 0) break;
      }
      out += "{x}";
      i = j;
    } else out += text[i];
  }
  return out;
}

/**
 * The names a pattern's source spells: one, or one for each side of a plain choice
 * ("(Re-import|Import) Last Year"); none when it is more than words (a class of letters, a count).
 */
function phrases(source) {
  const words = withoutInterpolations(source)
    // A template literal writes a backslash twice.
    .replace(/\\\\/g, "\\")
    .replace(/\\w\+day|\\d\+|\.[+*]/g, "{x}")
    .replace(/\\b/g, "")
    .replace(/\\([.?'-])/g, "$1");
  let all = [words];
  const choice = /\(([^()|]+(?:\|[^()|]+)+)\)/;
  for (let i = 0; i < 4; i++) {
    all = all.flatMap((w) => {
      const m = choice.exec(w);
      return m ? m[1].split("|").map((side) => w.replace(m[0], side)) : [w];
    });
  }
  return all.some((w) => /[()[\]|*+\\]/.test(w.replace(/\{x\}/g, "")))
    ? []
    : all;
}

/** The one name a pattern spells, or null. */
function phrase(source) {
  const all = phrases(source);
  return all.length === 1 ? all[0] : null;
}

/** Every name the source looks for: { line, words, ofRule } (ofRule: a button's or a heading's). */
function expectedNames(source) {
  const out = [];
  const seen = new Set();
  for (const { re, look, flip, second, anyTag } of LOOKUPS) {
    for (const m of source.matchAll(re)) {
      const at = flip ? m.index + m[0].length : m.index;
      const raws = [m[flip ? 2 : 1] ?? m[flip ? 3 : 2]];
      // openFromMenu's second pattern is the screen's heading: the same rule.
      if (second) raws.push(m[3] ?? m[4]);
      for (const words of raws.flatMap((raw) => phrases(raw || ""))) {
        const near = look(m) || "";
        // For name: the object's other keys sit before it (tag: "button", name: ...) or after.
        const around = flip ? near + source.slice(at, at + 60) : near;
        const ofRule =
          /tag:\s*(?:"button"|\/\^h\[1-3\]\$\/|\/\^h2\$\/)/.test(around) ||
          (anyTag && !/\btag:/.test(around));
        const line = source.slice(0, m.index).split("\n").length;
        const key = `${line}|${words}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ line, words, ofRule });
      }
    }
  }
  return out;
}

const stripComments = (text) =>
  text
    .replace(/\/\*[^]*?\*\//g, "")
    .replace(/<!--[^]*?-->/g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/** The screens' own words: every name wording.js finds, and the text of every screen file, no comments. */
function screens(root = ROOT) {
  const { scanAll } = require("./wording.js");
  const names = new Set(
    scanAll(root).found.map((f) => f.text.replace(/\s+/g, " ").trim())
  );
  const dir = path.join(root, "force-app/main/default/lwc");
  let corpus = "";
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === "__tests__" || e.name === "node_modules") continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|html)$/.test(e.name))
        corpus += `\n${stripComments(fs.readFileSync(p, "utf8"))}`;
    }
  };
  walk(dir);
  return { names, corpus: corpus.replace(/\s+/g, " ") };
}

/** What is wrong with the names `source` looks for, as lines to read. */
function problemsIn(source, { names, corpus }, stays = {}, elsewhere = {}) {
  const wrong = [];
  for (const { line, words, ofRule } of expectedNames(source)) {
    const text = words.trim();
    if (stays[text]) continue;
    const whole = !text.includes("{x}");
    if (ofRule) {
      const bad = wordingProblems(words);
      if (bad.length)
        wrong.push(
          `line ${line}: "${words}" breaks the wording rule (${bad.join(", ")})`
        );
    }
    if (
      whole &&
      text &&
      !elsewhere[text] &&
      !names.has(text) &&
      !corpus.includes(text)
    )
      wrong.push(`line ${line}: "${words}" is no name any screen holds`);
    // A name with a camp's word in it: each run of plain words in it is still a run a screen holds.
    if (!whole && !stays[text] && !elsewhere[text]) {
      for (const run of text
        .split("{x}")
        .map((r) => r.replace(/^[\s:,.]+|[\s:,]+$/g, ""))) {
        if (run.length >= 8 && !corpus.includes(run) && !names.has(run))
          wrong.push(
            `line ${line}: "${run}" in "${words}" is no wording any screen holds`
          );
      }
    }
  }
  return wrong;
}

module.exports = {
  expectedNames,
  phrase,
  phrases,
  problemsIn,
  screens,
  stripComments
};
