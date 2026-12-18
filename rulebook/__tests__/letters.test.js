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
