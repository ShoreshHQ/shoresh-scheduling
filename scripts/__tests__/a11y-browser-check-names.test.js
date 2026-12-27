/**
 * The names the real-browser check looks for (scripts/a11y-browser-check.mjs) keep the wording rule
 * (scripts/wording-rule.js). The org check ran after "every heading, button, tab and menu name
 * capitalizes each word" and 20 of its lines looked for the old lower-case names (2026-12-27); no
 * Jest test read the script. A button or heading the script expects by a name that breaks the rule
 * can never match what the screens show, so it fails here, before the next run in the org. A
 * camp's typed word in a name is written `${WORD}` and left alone, as the static check leaves it.
 */
const fs = require("node:fs");
const path = require("node:path");
const { wordingProblems } = require("../wording-rule.js");

const SOURCE = fs.readFileSync(
  path.join(__dirname, "..", "a11y-browser-check.mjs"),
  "utf8"
);

/** The words a pattern's source spells, or null when it is more than words (a choice, a class). */
function phrase(source) {
  const words = source
    .replace(/\$\{[^}]*\}/g, "{x}")
    .replace(/\\w\+day|\\d\+|\.[+*]/g, "{x}")
    .replace(/\\b/g, "")
    .replace(/\\([.?'-])/g, "$1");
  const plain = words.replace(/\{x\}/g, "");
  // More than words, or a sentence or a cell's data that carries a camp's words beside its own
  // ("Mon, rainy day", "Use the file's for all: 1 change"): not under the rule.
  return /[()[\]|*+\\:,?]/.test(plain) || /\S\{x\}|\{x\}\S/.test(words)
    ? null
    : words;
}

// Names the script looks for that the rule would change, and why each stays.
const STAYS = {
  "That's right":
    "choicesImport.js says it so; the static check does not read it (reported, not changed here).",
  "Leave Out Photo club": "Photo club is the made-up camp's own typed name."
};

const LITERAL = String.raw`(?:\/\^([^/\n]+?)\$?\/|new RegExp\(\x60\^([^\x60]+?)\$?\x60\))`;
const FOUND = [
  // named(/^Name$/, { tag: "button" })
  new RegExp(
    String.raw`named\(\s*${LITERAL}\s*,\s*\{[^}]*tag:\s*"button"`,
    "g"
  ),
  // { tag: "button", name: /^Name$/ } and { tag: /^h[1-3]$/, name: /^Name$/ }
  new RegExp(
    String.raw`tag:\s*(?:"button"|\/\^h\[1-3\]\$\/|\/\^h2\$\/),\s*name:\s*${LITERAL}`,
    "g"
  )
];

function expectedNames() {
  const out = [];
  for (const re of FOUND) {
    for (const m of SOURCE.matchAll(re)) {
      const words = phrase(m[1] || m[2]);
      if (words !== null) {
        const line = SOURCE.slice(0, m.index).split("\n").length;
        out.push({ line, words });
      }
    }
  }
  return out;
}

describe("the real-browser check expects the names the wording rule gives", () => {
  const names = expectedNames();

  it("reads the names it should (not an empty list passing)", () => {
    expect(names.length).toBeGreaterThan(40);
  });

  it("no button or heading is looked up by a name that breaks the rule", () => {
    const wrong = names
      .filter(({ words }) => !STAYS[words])
      .map(({ line, words }) => ({ line, words, bad: wordingProblems(words) }))
      .filter(({ bad }) => bad.length)
      .map(
        ({ line, words, bad }) => `line ${line}: "${words}" (${bad.join(", ")})`
      );
    expect(wrong).toEqual([]);
  });

  it("knows a name that breaks it, and one that does not", () => {
    expect(wordingProblems("Bunk 1 details")).toEqual(["details"]);
    expect(wordingProblems("{x} Details")).toEqual([]);
    expect(phrase("^Bunk 1 details$".slice(1, -1))).toBe("Bunk 1 details");
    expect(phrase("(Re-import|Import) Last Year")).toBeNull();
  });
});
