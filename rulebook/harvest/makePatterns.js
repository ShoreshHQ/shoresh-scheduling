/**
 * Makes the rulebook's pattern cases (rulebook/cases/patterns/cases.json; rulebook/README.md,
 * "A rules case"): the patterns in a camp's remembered answers as today's screens work them out
 * (`c/patterns` templatesOf and patternsOf, MEMO-3.1 to 3.4, MEMO-4.1, MEMO-4.5). Run by
 * `npm run rulebook:patterns`; never by CI, which only checks them (__tests__/patterns.test.js).
 *
 * The questions and answers are made up here: the paths each template and the bar take, then
 * seeded random camps' answers (a pool of questions, answers, imports and markers). Every reply
 * is today's JS answer, run again from the case's JSON alone.
 */
import { templatesOf, patternsOf } from "c/patterns";
import { canonical } from "../js/canonical";

const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..", "cases", "patterns");
const cases = [];

function reply(ask) {
  const again = JSON.parse(JSON.stringify(ask));
  const answer =
    again.call === "patternTemplates"
      ? templatesOf(again.question, again.answer)
      : patternsOf(again.rows);
  return { answer: JSON.parse(canonical(answer)) };
}

function add(prefix, name, protocol, ask) {
  const n = cases.filter((c) => c.id.startsWith(`${prefix}-`)).length + 1;
  cases.push({
    id: `${prefix}-${String(n).padStart(3, "0")}`,
    name,
    protocol,
    ask,
    reply: reply(ask)
  });
}

const T = (name, question, answer) =>
  add("template", name, ["MEMO-3.1"], {
    call: "patternTemplates",
    question,
    answer
  });
T("A numbered name: its stem", "kind|Lunch 2", "fixed");
T("A numbered name in its program", "kind|Swim 3|Junior Camp", "activity");
T(
  "A program with a bar in it stays whole after the name",
  "kind|Swim 3|Juniors|West",
  "recurring"
);
T(
  "A numbered name's stem is loose: spaces and capitals",
  "kind|  Free   SWIM   12 |  Senior  ",
  "activity"
);
T("A code is no number", "kind|Group 2A", "fixed");
T("A stem under three letters is none", "kind|Ab 2", "fixed");
T("A stem with a digit is none", "kind|Bunk 1 2", "fixed");
T("A meal by itself", "kind|Lunch", "fixed");
T("A meal in other capitals with its number", "kind|DINNER3", "recurring");
T("A meal's name only as the whole name", "kind|Snack Shack", "fixed");
T("Menucha is a meal", "kind|menucha", "fixed");
T("Not a kind answer: no verdict", "kind|Lunch 2", "keep");
T("No answer: no verdict", "kind|Lunch 2", null);
T("A kind with no name", "kind|", "fixed");
T(
  "A kind key with an escaped bar is read unescaped",
  "kind|Arts\\|Crafts 2",
  "fixed"
);
T("An escaped family reads as the family", "kin\\d|Lunch 2", "fixed");
T(
  "Similar names by spelling",
  "similar|activity|artsandcrafts|artsandcrafts|Arts & Crafts|arts and crafts",
  "a"
);
T(
  "Similar names by ending",
  "similar|activity|swim|swimming|Swim|Swimming",
  "b"
);
T(
  "Similar names by one letter",
  "similar|activity|music|musik|Music|Musik",
  "different"
);
T(
  "Similar names a swapped pair apart",
  "similar|activity|archery|arhcery|Archery|Arhcery",
  "a"
);
T(
  "Lettered names are two names",
  "similar|group|bunka|bunkb|Bunk A|Bunk B",
  "a"
);
T(
  "Numbered names are two names",
  "similar|group|bunk1|bunk2|Bunk 1|Bunk 2",
  "a"
);
T(
  "A code's letter is no slip",
  "similar|group|bunk3a|bunk3b|Bunk 3A|Bunk 3B",
  "a"
);
T(
  "Short names only by a plain plural",
  "similar|activity|art|arts|Art|Arts",
  "a"
);
T(
  "Short names one letter apart are two",
  "similar|activity|gym|gum|Gym|Gum",
  "a"
);
T(
  "Hebrew names one letter apart",
  "similar|activity|כדורגל|כדורסל|כדורגל|כדורסל",
  "different"
);
T("Hebrew points are no letters", "similar|activity|שִׁירָה|שירה|שִׁירָה|שירה", "a");
T(
  "Not a similar answer: no verdict",
  "similar|activity|music|musik|Music|Musik",
  "keep"
);
T(
  "Similar names missing the second",
  "similar|activity|music|musik|Music",
  "a"
);
T("Names with nothing to fold", "similar|activity|x|y|&&|++", "a");
T(
  "Doubled letter before an ending",
  "similar|activity|run|running|Runn|Running",
  "a"
);
T("A list by semicolons", "list|Swim; Art", "several");
T("A list by commas", "list|Swim, Art", "one");
T("A list by a spaced slash", "list|Swim / Art", "several");
T("A list by a slash between letters", "list|Swim/Art", "one");
T("A slash with a space on one side is no mark", "list|Swim /Art", "one");
T("A semicolon before a comma", "list|Swim, Art; Gaga", "one");
T("A slash with a space after it is no mark", "list|Swim/ Art", "one");
T(
  "Names whose digits differ are two, a swap aside",
  "similar|activity|xc12|x1c2|Xc12|X1c2",
  "a"
);
T("A meal in its program", "kind|Lunch|Junior Camp", "fixed");
T("A stem lower-cased beyond English letters", "kind|\u00c4PFEL 2", "fixed");
T(
  "A name ending in a character JavaScript doesn't trim",
  "kind|Lunch 2\u0085",
  "fixed"
);
T("A stem's length in UTF-16 units", "kind|\u{1d49c}\u{1d49c} 2", "fixed");
T(
  "Names folded beyond English letters",
  "similar|activity|x|y|\u00c4rzte|\u00e4rzte",
  "a"
);
T(
  "An ending after a stem of four UTF-16 units",
  "similar|activity|x|y|\u{1d49c}\u{1d49c}|\u{1d49c}\u{1d49c}s",
  "a"
);
T(
  "One letter apart after a stem of four UTF-16 units",
  "similar|activity|x|y|\u{1d49c}\u{1d49c}b|\u{1d49c}\u{1d49c}c",
  "a"
);
T("Not a list answer", "list|Swim, Art", "keep");
T("A group read as one", "split|Bunks 1-4", "keep");
T("A group read as one, split", "split|Bunks 1-4", "split");
T("Another family has no pattern", "program|Junior Camp", "Junior Camp");
T("No question", null, "fixed");

const row = (key, answer, savedAt, extra = {}) => ({
  key,
  answer,
  savedAt,
  ...extra
});
const P = (name, rows, protocol = ["MEMO-3.2"]) =>
  add("patterns", name, protocol, { call: "patterns", rows });
const D1 = "2026-06-01T10:00:00.000Z";
const D2 = "2026-06-08T10:00:00.000Z";
const D3 = "2026-06-15T10:00:00.000Z";
const D4 = "2026-06-22T10:00:00.000Z";
P("Three answers from two imports, one picked: established", [
  row("kind|Lunch 1", "fixed", D1),
  row("kind|Lunch 2", "fixed", D2, { fromSuggestion: true }),
  row("kind|Lunch 3", "fixed", D3, { fromSuggestion: true })
]);
P("Two agreeing answers: suggested", [
  row("kind|Lunch 1", "fixed", D1),
  row("kind|Lunch 2", "fixed", D2)
]);
P("One answer: no pattern", [row("kind|Lunch 1", "fixed", D1)]);
P(
  "The newest disagreeing demotes",
  [
    row("kind|Lunch 1", "fixed", D1),
    row("kind|Lunch 2", "fixed", D2),
    row("kind|Lunch 3", "activity", D3)
  ],
  ["MEMO-4.1"]
);
P("Three from one import: suggested, needs another import", [
  row("kind|Lunch 1", "fixed", D1),
  row("kind|Lunch 2", "fixed", D1),
  row("kind|Lunch 3", "fixed", D1)
]);
P("Every answer from a suggestion: suggested, needs one picked", [
  row("kind|Lunch 1", "fixed", D1, { fromSuggestion: true }),
  row("kind|Lunch 2", "fixed", D2, { fromSuggestion: true }),
  row("kind|Lunch 3", "fixed", D3, { fromSuggestion: true })
]);
P("A change on the learned list agrees but adds no import", [
  row("kind|Lunch 1", "fixed", D1),
  row("kind|Lunch 2", "fixed", D2, { fromLearned: true }),
  row("kind|Lunch 3", "fixed", D3, { fromLearned: true })
]);
P(
  "The newest import's answers disagree among themselves",
  [
    row("kind|Lunch 1", "fixed", D1),
    row("kind|Lunch 2", "fixed", D2),
    row("kind|Lunch 3", "fixed", D3),
    row("kind|Lunch 4", "activity", D3)
  ],
  ["MEMO-4.1"]
);
P(
  "A run stops before an import that disagrees",
  [
    row("kind|Lunch 1", "activity", D1),
    row("kind|Lunch 2", "fixed", D2),
    row("kind|Lunch 3", "fixed", D3),
    row("kind|Lunch 4", "fixed", D4)
  ],
  ["MEMO-4.1"]
);
P(
  "A forgotten pattern counts only answers saved after it",
  [
    row("kind|Lunch 1", "fixed", D1),
    row("kind|Lunch 2", "fixed", D2),
    row("pattern|numbered|lunch", "forgotten", D2),
    row("kind|Lunch 3", "fixed", D3),
    row("kind|Lunch 4", "fixed", D4)
  ],
  ["MEMO-4.5"]
);
P(
  "A later marker for the same pattern wins",
  [
    row("kind|Lunch 1", "fixed", D1),
    row("pattern|numbered|lunch", "forgotten", D3),
    row("kind|Lunch 2", "fixed", D2),
    row("pattern|numbered|lunch", "forgotten", D1),
    row("kind|Lunch 3", "fixed", D3)
  ],
  ["MEMO-4.5"]
);
P(
  "A marker with no antecedent",
  [
    row("pattern|numbered", "forgotten", D4),
    row("kind|Lunch 1", "fixed", D1),
    row("kind|Lunch 2", "fixed", D2)
  ],
  ["MEMO-4.5"]
);
P(
  "One shape for all: kept",
  [
    row("kind|Lunch 1", "fixed", D1, { shape: "name" }),
    row("kind|Lunch 2", "fixed", D2, { shape: "name" })
  ],
  ["MEMO-3.3"]
);
P(
  "Mixed shapes: none",
  [
    row("kind|Lunch 1", "fixed", D1, { shape: "name" }),
    row("kind|Lunch 2", "fixed", D2, { shape: "cell" })
  ],
  ["MEMO-3.3"]
);
P(
  "A shape missing on one: none",
  [
    row("kind|Lunch 1", "fixed", D1, { shape: "name" }),
    row("kind|Lunch 2", "fixed", D2)
  ],
  ["MEMO-3.3"]
);
P(
  "Answers saved together in question order",
  [
    row("kind|Swim 2", "activity", D1),
    row("kind|Swim 10", "activity", D1),
    row("kind|Swim 1", "activity", D1)
  ],
  ["MEMO-3.4"]
);
P(
  "A time that can't be read is the oldest",
  [
    row("kind|Lunch 1", "fixed", "not a date"),
    row("kind|Lunch 2", "fixed", ""),
    row("kind|Lunch 3", "fixed", D1)
  ],
  ["MEMO-3.4"]
);
P(
  "Dates as V8 reads them: a date alone, an offset, a day past the month",
  [
    row("kind|Lunch 1", "fixed", "2026-06-01"),
    row("kind|Lunch 2", "fixed", "2026-06-01T12:00:00+02:00"),
    row("kind|Lunch 3", "fixed", "2026-02-30T00:00:00Z"),
    row("kind|Lunch 4", "fixed", "2026-06-01t10:00:00.5z")
  ],
  ["MEMO-3.4"]
);
P(
  "A day past 31 is no date: the oldest",
  [
    row("kind|Lunch 1", "fixed", "2026-01-32T10:00:00Z"),
    row("kind|Lunch 2", "fixed", "2026-01-01T10:00:00Z"),
    row("kind|Lunch 3", "fixed", D1)
  ],
  ["MEMO-3.4"]
);
P(
  "List patterns in code-unit order of their marks",
  [
    row("list|A; B", "one", D1),
    row("list|C; D", "one", D2),
    row("list|A/B", "one", D1),
    row("list|C/D", "one", D2),
    row("list|A, B", "one", D1),
    row("list|C, D", "one", D2)
  ],
  ["MEMO-3.4"]
);
P(
  "Patterns by UTF-16 code unit, not by character",
  [
    row("kind|\uff71bcd 1", "fixed", D1),
    row("kind|\uff71bcd 2", "fixed", D2),
    row("kind|\u{1d49c}bcd 1", "fixed", D1),
    row("kind|\u{1d49c}bcd 2", "fixed", D2)
  ],
  ["MEMO-3.4"]
);
P(
  "Hour 24 is the next day's start",
  [
    row("kind|Lunch 1", "fixed", "2026-06-01T23:00:00Z"),
    row("kind|Lunch 2", "fixed", "2026-06-01T24:00:00Z")
  ],
  ["MEMO-3.4"]
);
P(
  "Hour 24 with a second past is no time",
  [
    row("kind|Lunch 1", "fixed", "2026-06-01T23:00:00Z"),
    row("kind|Lunch 2", "fixed", "2026-06-01T24:00:01Z")
  ],
  ["MEMO-3.4"]
);
P(
  "A fraction's digits past three are cut, not rounded",
  [
    row("kind|Lunch 1", "fixed", "2026-06-01T10:00:00.1239Z"),
    row("kind|Lunch 2", "fixed", "2026-06-01T10:00:00.124Z")
  ],
  ["MEMO-3.4"]
);
P(
  "An offset of 24 hours is no time",
  [
    row("kind|Lunch 1", "fixed", "2026-06-01T10:00:00Z"),
    row("kind|Lunch 2", "fixed", "2026-06-02T10:00:00+24:00")
  ],
  ["MEMO-3.4"]
);
P(
  "A meal pattern in its program",
  [
    row("kind|Lunch|Junior Camp", "fixed", D1),
    row("kind|Dinner|Junior Camp", "fixed", D2)
  ],
  ["MEMO-3.1"]
);
P("From a suggestion as any value JavaScript counts as true", [
  row("kind|Lunch 1", "fixed", D1, { fromSuggestion: 1 }),
  row("kind|Lunch 2", "fixed", D2, { fromSuggestion: "yes" }),
  row("kind|Lunch 3", "fixed", D3, { fromSuggestion: 1 })
]);
P("A question read from question when there is no key", [
  { question: "kind|Lunch 1", answer: "fixed", savedAt: D1 },
  { key: null, question: "kind|Lunch 2", answer: "fixed", savedAt: D2 }
]);
P("Empty rows are left out", [
  null,
  row("kind|Lunch 1", "fixed", D1),
  row("kind|Lunch 2", "fixed", D2)
]);
P(
  "A name in two patterns: numbered and meal",
  [
    row("kind|Lunch 1", "fixed", D1),
    row("kind|Lunch 2", "fixed", D2),
    row("kind|Dinner", "activity", D3)
  ],
  ["MEMO-3.1"]
);
P(
  "Patterns in key order, each template",
  [
    row("list|Swim; Art", "several", D1),
    row("list|Bunk; Cabin", "several", D2),
    row("split|Bunks 1-4", "keep", D1),
    row("split|Bunks 5-8", "keep", D2),
    row("similar|activity|swim|swimming|Swim|Swimming", "a", D1),
    row("similar|activity|run|runs|Run|Runs", "b", D2),
    row("kind|Swim 1|Senior", "activity", D3),
    row("kind|Swim 2|Senior", "activity", D4)
  ],
  ["MEMO-3.1", "MEMO-3.4"]
);
P("No rows", []);

// Seeded random camps' answers: the same seed gives the same cases.
let seed = 20261218;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const pick = (list) => list[Math.floor(rand() * list.length)];
const QUESTIONS = [
  "kind|Lunch 1",
  "kind|Lunch 2",
  "kind|Lunch 3",
  "kind|Lunch 4",
  "kind|Swim 1|Junior",
  "kind|Swim 2|Junior",
  "kind|Swim 3|Junior",
  "kind|Dinner",
  "kind|Snack",
  "kind|Breakfast 2",
  "list|Swim; Art",
  "list|Art; Gaga",
  "list|A, B",
  "split|Bunks 1-4",
  "split|Bunks 5-8",
  "similar|activity|music|musik|Music|Musik",
  "similar|activity|swim|swimming|Swim|Swimming",
  "pattern|numbered|lunch",
  "pattern|meal|meal",
  "pattern|list|;"
];
const ANSWERS = [
  "fixed",
  "recurring",
  "activity",
  "one",
  "several",
  "keep",
  "split",
  "a",
  "b",
  "different",
  "forgotten"
];
const DATES = [D1, D2, D3, D4];
for (let n = 0; n < 60; n += 1) {
  const rows = [];
  const count = 2 + Math.floor(rand() * 12);
  for (let i = 0; i < count; i += 1) {
    const extra = {};
    if (rand() < 0.3) extra.fromSuggestion = true;
    if (rand() < 0.1) extra.fromLearned = true;
    if (rand() < 0.5) extra.shape = pick(["name", "cell"]);
    rows.push(row(pick(QUESTIONS), pick(ANSWERS), pick(DATES), extra));
  }
  P(`A random camp's answers (seed step ${n + 1})`, rows, [
    "MEMO-3.2",
    "MEMO-3.4"
  ]);
}

it("writes the pattern cases", () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, "cases.json"),
    `{"area":"patterns",\n"cases":[\n${cases.map((c) => JSON.stringify(c)).join(",\n")}\n]}\n`
  );
  expect(cases.length).toBeGreaterThan(0);
});
