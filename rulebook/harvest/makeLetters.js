/**
 * Writes core/engine/src/letters.rs: the code points JavaScript's /\p{L}/u and /\p{N}/u match,
 * as ranges, from the Node that runs it (its Unicode version is written in the file). The Rust
 * core reads names with them as the screens' c/importEngine foldName and letteredApart do. With
 * them, what each code point past ASCII leaves of a camp word's key (c/patterns wordKey: NFD, its
 * accents U+0300-U+036F dropped, lower case, then only a-z and 0-9 kept). Run by
 * `npm run rulebook:letters`; __tests__/letters.test.js checks every letter and number the
 * running Node knows is in the table, and every code point's fold.
 */
const fs = require("fs");
const path = require("path");

function ranges(re) {
  const out = [];
  let start = -1;
  let last = -2;
  for (let c = 0; c <= 0x10ffff; c += 1) {
    if (c >= 0xd800 && c <= 0xdfff) {
      continue;
    }
    if (re.test(String.fromCodePoint(c))) {
      if (c !== last + 1 && start >= 0) {
        out.push([start, last]);
      }
      if (c !== last + 1) {
        start = c;
      }
      last = c;
    }
  }
  out.push([start, last]);
  return out;
}

const hex = (n) => `0x${n.toString(16).toUpperCase()}`;
const table = (name, doc, list) =>
  `/// ${doc}\npub const ${name}: [(u32, u32); ${list.length}] = [\n${list
    .map(([a, b]) => `    (${hex(a)}, ${hex(b)}),`)
    .join("\n")}\n];\n`;

// What a code point past ASCII leaves of a camp word's key, by itself: nothing (an accent) or
// its a-z and 0-9 with anything else a space. Code points not listed leave a space.
function wordFolds() {
  const out = [];
  for (let c = 0x80; c <= 0x10ffff; c += 1) {
    if (c >= 0xd800 && c <= 0xdfff) {
      continue;
    }
    const fold = String.fromCodePoint(c)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    if (fold.includes("&")) {
      throw new Error(`${hex(c)} folds to "&"`);
    }
    if (fold === "" || /[a-z0-9]/.test(fold)) {
      out.push([c, fold.replace(/[^a-z0-9]/g, " ")]);
    }
  }
  return out;
}
const folds = wordFolds();

const text = `//! The code points JavaScript's \`/\\p{L}/u\` (letters) and \`/\\p{N}/u\` (numbers) match, as
//! inclusive ranges in order, from Unicode ${process.versions.unicode} (Node ${process.versions.node}). Written by
//! \`npm run rulebook:letters\` (\`rulebook/harvest/makeLetters.js\`); never edit by hand.

/// Whether the code point is in one of the ranges.
pub fn within(ranges: &[(u32, u32)], c: char) -> bool {
    let c = u32::from(c);
    ranges
        .binary_search_by(|&(a, b)| {
            if b < c {
                std::cmp::Ordering::Less
            } else if a > c {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        })
        .is_ok()
}

/// \`/\\p{L}/u\`.
pub fn letter(c: char) -> bool {
    within(&LETTERS, c)
}

/// \`/\\p{N}/u\`.
pub fn number(c: char) -> bool {
    within(&NUMBERS, c)
}

/// What a code point past ASCII leaves of a camp word's key by itself (\`WORD_FOLDS\`): nothing
/// for an accent, else its a-z and 0-9 with a space for anything else; none when not listed.
pub fn word_fold(c: char) -> Option<&'static str> {
    let c = u32::from(c);
    WORD_FOLDS
        .binary_search_by_key(&c, |&(at, _)| at)
        .ok()
        .and_then(|i| WORD_FOLDS.get(i))
        .map(|&(_, fold)| fold)
}

${table("LETTERS", "The letters, `\\p{L}`.", ranges(/^\p{L}$/u))}
${table("NUMBERS", "The numbers, `\\p{N}`.", ranges(/^\p{N}$/u))}
/// Each code point past ASCII whose NFD, less U+0300-U+036F, in lower case, is empty or holds
/// a-z or 0-9: that fold, anything but a-z and 0-9 a space.
pub const WORD_FOLDS: [(u32, &str); ${folds.length}] = [
${folds.map(([c, f]) => `    (${hex(c)}, ${JSON.stringify(f)}),`).join("\n")}
];
`;

fs.writeFileSync(
  path.join(__dirname, "../../core/engine/src/letters.rs"),
  text
);
