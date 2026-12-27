/**
 * The wording rule, once (Greg, 2026-12-24 and 12-26; the design guide's "Headings and buttons
 * capitalize each word"): a heading, button, tab or menu item capitalizes every word, but the small
 * ones in the middle (a, an, the, and, or, of, to, for, in, on, by), which stay lower case. The first
 * and the last word are always capitalized. Sentences, messages, check lines, counts, hints and
 * the camp's own names are not under it.
 *
 * Plain on purpose: `scripts/wording.js` (the static check) and the browser walks both read it, so
 * changing a word of the rule is one edit here. It knows nothing of screens.
 */

/** Stay lower case in the middle of a heading, button, tab or menu item. */
const SMALL_WORDS = new Set("a an the and or of to for in on by".split(" "));

/** The letter a word starts with, past opening punctuation; "" when it starts with a digit or symbol. */
function firstLetter(word) {
  const lead = word.replace(/^[^\p{L}\p{N}]+/u, "");
  return /^\p{L}/u.test(lead) ? lead[0] : "";
}

/**
 * What is wrong with `words` as a name, or "" when nothing is: each offending word, so the person
 * who fixes it sees which. Words are split on spaces; a word that starts with a digit or a symbol, or
 * stands for something filled in later (`{...}`), is left alone.
 */
function wordingProblems(words) {
  // A lone arrow or ampersand is not a word: "Time Blocks →" ends on Blocks.
  const all = words
    .trim()
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}{]/u.test(word));
  const wrong = [];
  all.forEach((word, i) => {
    if (word.includes("{") || word.includes("}")) return;
    const first = firstLetter(word);
    if (first === "") return;
    const bare = word.replace(/[^\p{L}]+$/u, "");
    const small = SMALL_WORDS.has(bare.toLowerCase());
    const middle = i > 0 && i < all.length - 1;
    const lower =
      first === first.toLowerCase() && first !== first.toUpperCase();
    if (small && middle) {
      if (bare !== bare.toLowerCase()) wrong.push(word);
    } else if (lower) {
      wrong.push(word);
    }
  });
  return wrong;
}

/** `words` as the rule would write them: each offending word capitalized, a small one in the middle lowered. */
function wordingSuggestion(words) {
  const wrong = new Set(wordingProblems(words));
  const all = words.trim().split(/\s+/);
  return all
    .map((word) =>
      wrong.has(word)
        ? word.replace(/\p{L}/u, (c) =>
            SMALL_WORDS.has(word.replace(/[^\p{L}]+$/u, "").toLowerCase()) &&
            word !== all[0] &&
            word !== all[all.length - 1]
              ? c.toLowerCase()
              : c.toUpperCase()
          )
        : word
    )
    .join(" ");
}

/** True when `words` follow the rule. */
function isEachWordCapitalized(words) {
  return wordingProblems(words).length === 0;
}

module.exports = {
  SMALL_WORDS,
  wordingProblems,
  wordingSuggestion,
  isEachWordCapitalized
};
