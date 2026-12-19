// The Rust core's letters and numbers (core/engine/src/letters.rs, written by
// rulebook/harvest/makeLetters.js) hold every code point this Node's /\p{L}/u and /\p{N}/u match,
// so the core never reads a name's letter as something else. A newer Unicode only adds letters:
// remake the file (npm run rulebook:letters) when this fails.
const fs = require("fs");
const path = require("path");

const rust = fs.readFileSync(
  path.join(__dirname, "../../core/engine/src/letters.rs"),
  "utf8"
);
const table = (name) => {
  const start = rust.indexOf(`pub const ${name}`);
  return [
    ...rust
      .slice(start, rust.indexOf("];", start))
      .matchAll(/\((0x[0-9A-F]+), (0x[0-9A-F]+)\)/g)
  ].map((m) => [Number(m[1]), Number(m[2])]);
};
const within = (ranges, c) => ranges.some(([a, b]) => c >= a && c <= b);

it.each([
  ["LETTERS", /^\p{L}$/u],
  ["NUMBERS", /^\p{N}$/u]
])("%s holds every code point this Node matches", (name, re) => {
  const ranges = table(name);
  expect(ranges.length).toBeGreaterThan(100);
  const missing = [];
  for (let c = 0; c <= 0x10ffff; c += 1) {
    if (
      (c < 0xd800 || c > 0xdfff) &&
      re.test(String.fromCodePoint(c)) &&
      !within(ranges, c)
    ) {
      missing.push(c.toString(16));
    }
  }
  expect(missing).toEqual([]);
});

// The other way: every code point in the table is one this Node matches, or one its Unicode
// hasn't given a meaning yet (\p{Cn}) when the table is from a newer Unicode. From the same
// Unicode as the table's header, the table is exactly this Node's.
const tableUnicode = /from Unicode ([0-9.]+)/.exec(rust)[1];
it.each([
  ["LETTERS", /^\p{L}$/u],
  ["NUMBERS", /^\p{N}$/u]
])(
  "every code point of %s is one this Node matches, or unassigned",
  (name, re) => {
    const same = tableUnicode === process.versions.unicode;
    const wrong = [];
    for (const [a, b] of table(name)) {
      for (let c = a; c <= b; c += 1) {
        const ch = String.fromCodePoint(c);
        if (!re.test(ch) && (same || !/^\p{Cn}$/u.test(ch))) {
          wrong.push(c.toString(16));
        }
      }
    }
    expect(wrong).toEqual([]);
  }
);

// A camp word's key (c/patterns wordKey) past ASCII: what each code point leaves by itself, as
// this Node folds it (NFD, U+0300-U+036F dropped, lower case; a-z and 0-9 kept, else a space).
it("WORD_FOLDS is this Node's fold of every code point past ASCII", () => {
  const start = rust.indexOf("pub const WORD_FOLDS");
  const folds = new Map(
    [
      ...rust
        .slice(start, rust.indexOf("];", start))
        .matchAll(/\((0x[0-9A-F]+), "([a-z0-9 ]*)"\)/g)
    ].map((m) => [Number(m[1]), m[2]])
  );
  expect(folds.size).toBeGreaterThan(500);
  const wrong = [];
  for (let c = 0x80; c <= 0x10ffff; c += 1) {
    if (c >= 0xd800 && c <= 0xdfff) {
      continue;
    }
    const fold = String.fromCodePoint(c)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase();
    const want =
      /[a-z0-9]/.test(fold) || fold === ""
        ? fold.replace(/[^a-z0-9]/g, " ")
        : " ";
    if ((folds.has(c) ? folds.get(c) : " ") !== want) {
      wrong.push(c.toString(16));
    }
  }
  expect(wrong).toEqual([]);
});
