/*
 * What one spreadsheet cell means, the same for both file readers: Import last year's schedule
 * reader (sheets.js, text.js) and the campers' choices reader (c/shoreshChoicesReader). A camp's
 * two files come from the same spreadsheet habits, so a time or a period label reads the same in
 * either (INGEST-2.35, INGEST-2.36). Examples for both readers: __tests__/cellMeaning.test.js.
 *
 * Parts adapted from Shoresh desktop (https://github.com/gfeitel1-maker/Scheduling-Project-,
 * Apache-2.0): src/ingest/workbookToSource.js (Excel fractions of a day). See the NOTICE file at
 * the repository root.
 */

const MINUTES_A_DAY = 24 * 60;
// Excel stores a time as a fraction of a day; a cell in General format, or a CSV saved from it,
// shows it as a decimal: 9:15 is 0.3854166666666667, 9:00 is 0.375, noon is 0.5.
const FRACTION_OF_A_DAY = /^0?\.(\d+)$/;
// Fewer decimals than Excel writes for a time it had to round: 0.375 is 9:00 exactly.
const ROUNDED_FROM = 6;
// A short decimal is a time only on a five-minute mark: "0.1" (2:24) is a number.
const TIME_MARK = 5;

function tidy(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * INGEST-2.35: one cell as text, a bare Excel time (a fraction of a day) as "9:15". A fraction
 * written with six decimals or more is Excel's rounding of a time, read to the nearest minute; a
 * shorter one ("0.375", "0.5", ".75") is a time when it falls exactly on a five-minute mark, and
 * otherwise stays the number it is.
 */
export function cellText(value) {
  const text = tidy(value);
  const fraction = FRACTION_OF_A_DAY.exec(text);
  if (!fraction) {
    return text;
  }
  const exact = Number(text) * MINUTES_A_DAY;
  const minutes = Math.round(exact);
  const isTime =
    minutes > 0 &&
    minutes < MINUTES_A_DAY &&
    (fraction[1].length >= ROUNDED_FROM ||
      (Math.abs(exact - minutes) < 1e-6 && minutes % TIME_MARK === 0));
  return isTime
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`
    : text;
}

// The words a camp numbers its time blocks with: "Period 2", "Per. 2", "P2", "Block 2",
// "Session 2", "Activity 2", "Perek 2", "Chug 2"; "1st Period" and "2nd Block" with the number
// first.
const BLOCK_WORD = "period|per|p|block|session|activity|perek|chug";
const NUMBER_AFTER = new RegExp(
  `^(${BLOCK_WORD})\\.?\\s*#?\\s*(\\d{1,2})([a-z]?)(?![\\d\\p{L}])`,
  "iu"
);
const NUMBER_BEFORE = new RegExp(
  `^(\\d{1,2})(?:st|nd|rd|th)\\s+(${BLOCK_WORD})\\b`,
  "i"
);

/**
 * INGEST-2.36: the time block a label starts by naming with its number ("Period 2 (9:00-9:45)",
 * "P2", "Per. 2", "1st Period", "Block 3a"): { word, number, written, short } (word lower case,
 * "per" and "p" as "period"; written: the words that name it, as the cell has them; short: the
 * number written first or the word cut short, "1st Session", "P2", forms a title line also takes),
 * or null.
 */
export function numberedBlock(text) {
  const label = tidy(text);
  let found = NUMBER_AFTER.exec(label);
  if (found) {
    return {
      word: wordOf(found[1]),
      number: Number(found[2]),
      written: found[0],
      short: wordOf(found[1]) !== found[1].toLowerCase()
    };
  }
  found = NUMBER_BEFORE.exec(label);
  return found
    ? {
        word: wordOf(found[2]),
        number: Number(found[1]),
        written: found[0],
        short: true
      }
    : null;
}

function wordOf(word) {
  const lower = word.toLowerCase();
  return lower === "per" || lower === "p" ? "period" : lower;
}
