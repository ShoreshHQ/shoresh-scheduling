/**
 * Makes the rulebook's "What Shoresh has learned" cases (rulebook/cases/learnedScreen/cases.json;
 * rulebook/README.md, "A rules case"): each remembered question in camp words (`c/learned`
 * kinds.js describe), an answer's and a pattern's row (view.js), what Shoresh knew before
 * (builtIn.js), search, and the running list of rows (history.js historyLines; MEMO-6.7, 6.8,
 * 7.2, 7.5, 7.6). Also writes the list screens' headings for the Rust core
 * (core/engine/src/headings.rs, js/headings.js). Run by `npm run rulebook:learnedScreen`; never
 * by CI, which only checks them (__tests__/learnedScreen.test.js).
 *
 * Every date a row shows is a day ("2026-07-03"): a moment in time is shown on the day it was
 * where the person is, so a case with one would depend on the machine's time zone (register 115).
 * `savedAt` is a moment with its offset, read the same everywhere.
 */
import { answerOf } from "../js/learnedScreenCalls";
import { canonical } from "../js/canonical";
import { headingsRust } from "../js/headings";

const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..", "cases", "learnedScreen");
const RUST = path.join(__dirname, "../../core/engine/src/headings.rs");
const cases = [];

function add(prefix, name, protocol, ask) {
  const n = cases.filter((c) => c.id.startsWith(`${prefix}-`)).length + 1;
  const answer = answerOf(JSON.parse(JSON.stringify(ask)));
  cases.push({
    id: `${prefix}-${String(n).padStart(3, "0")}`,
    name,
    protocol,
    ask,
    reply: {
      answer: JSON.parse(canonical(answer === undefined ? null : answer))
    }
  });
}

const BUNK = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "Division", singular: "Edah", plural: "Edot", isCustom: true },
  { term: "Activity", singular: "Chug", plural: "Chugim", isCustom: true },
  { term: "Location", singular: "Area", plural: "Areas", isCustom: true },
  {
    term: "FixedActivity",
    singular: "Set time",
    plural: "Set times",
    isCustom: true
  },
  { term: "Elective", singular: "Choice", plural: "Choices", isCustom: true }
];
const PLAIN_WORDS = [
  { term: "Program", singular: "Program", plural: "Programs", isCustom: false }
];
const SETUP = {
  programs: [
    {
      program: { id: "p1", name: "Junior Camp" },
      timeBlocks: [
        { id: "tb1", name: "Period 1", startTime: 540, endTime: 600 },
        { id: "tb2", name: "Period 2", startTime: 600, endTime: 660 },
        { id: "tb3", name: "Period 1 again", startTime: 540, endTime: 600 },
        { id: "tb4", name: "", startTime: 720, endTime: 780 },
        { id: "tb5", name: "Open", startTime: null, endTime: 780 },
        { id: "tb6", name: "Half past", startTime: 484.5, endTime: 780 }
      ],
      fixedActivities: [{ id: "fa1", name: "Lunch" }],
      recurringActivities: [{ id: "ra1", name: "Shabbat" }],
      divisions: [
        {
          division: { id: "d1", name: "Seniors" },
          groups: [
            { id: "g1", name: "Bunk 3" },
            { id: "g2", name: "  bunk   3 " }
          ]
        },
        {
          division: { id: "d2", name: "Holding Pen", noDivision: true },
          groups: [{ id: "g3", name: "CIT" }]
        }
      ]
    },
    {
      program: { id: "p2", name: "Main" },
      timeBlocks: [
        { id: "tb7", name: "Swim slot", startTime: 540, endTime: 600 }
      ],
      divisions: [{ division: null, groups: [] }]
    }
  ],
  locationTypes: [{ id: "lt1", name: "Field" }],
  locations: [
    { id: "l1", name: "Pool" },
    null,
    { name: "" },
    { id: "x9", name: "" }
  ],
  activities: [
    { id: "a1", name: "Swim" },
    { id: "a2", name: "Arts & Crafts" },
    { id: 7, name: "Numbered" },
    { id: "a1", name: "Swimming" }
  ],
  weeks: [
    { id: "w1", name: "Week 1" },
    { id: "w2", name: "Week 2" }
  ]
};

// ---------- describe: every family, with and without the camp's words and setup ----------
const D = (name, question, answer, extra = {}) =>
  add("describe", name, ["MEMO-7.2"], {
    call: "learnedDescribe",
    question,
    answer,
    terms: extra.terms ?? [],
    setup: extra.setup ?? null
  });
const both = (name, question, answer) => {
  D(name, question, answer);
  D(`${name}, in the camp's words and setup`, question, answer, {
    terms: BUNK,
    setup: SETUP
  });
};
both("A kind", "kind|Lunch", "fixed");
both("A kind in its program", "kind|swim|junior camp", "activity");
D("A kind with no name", "kind", "recurring");
D("A kind with an empty name", "kind|", "recurring");
D("A kind answer no family gives", "kind|Lunch", "keep");
D("A kind answer of other words", "kind|Lunch", "maybe");
both(
  "Similar names, kept apart",
  "similar|activity|swim|swimming|Swim|Swimming",
  "different"
);
both(
  "Similar names, the first",
  "similar|activity|music|musik|Musik|Music",
  "a"
);
D(
  "Similar names, one the camp's",
  "similar|activity|swim|swimmin|swim|Swimmin",
  "a",
  { setup: SETUP }
);
D(
  "Similar names, one the camp's, the second kept",
  "similar|activity|swim|swimmin|SWIM|Swimmin",
  "b",
  { setup: SETUP }
);
D(
  "Similar names without their written names",
  "similar|activity|arts|art",
  "a"
);
D("Similar names in capitals", "similar|activity|b|a|b|B", "a");
D("Similar names missing", "similar|activity", "a");
D("Similar names, one missing", "similar|activity|x", "b");
D("Similar names, one missing, a blank camp name", "similar|activity|x", "b", {
  setup: { locations: [{ name: "   " }] }
});
both(
  "Spellings, one chosen",
  "spellings|activity|Arts n Crafts|Arts & Crafts|Arts and Crafts",
  "Arts & Crafts"
);
D("Spellings, kept apart", "spellings|activity|A|B|C", "different");
D("Spellings, a name not among them", "spellings|activity|A|B|C", "D");
both("One or several", "list|Swim; Art", "several");
D("One or several, no name", "list", "one");
both("Change a set time", "change|fixed|tt1|Lunch|Main", "keep");
D("Change a recurring item", "change|recurring|tt1|Shabbat", "change");
D("Change a time block", "change|block|Junior Camp|Period 1", "change");
D("Change a time block, missing parts", "change|block", "keep");
both("Change in a list", "change|activities|Swim|location|Pool", "change");
D("Change runs-in, by Id", "change|runsIn|a1|w1,w2", "keep", { setup: SETUP });
D(
  "Change runs-in, a new item",
  "change|runsIn|new:activity:Gaga|w2,w9",
  "keep",
  { setup: SETUP }
);
D("Change runs-in, nothing named", "change|runsIn|x9|w9", "change", {
  setup: SETUP
});
D("Change runs-in, no weeks", "change|runsIn|a1|", "change", { setup: SETUP });
D("Change runs-in, an Id that is no text", "change|runsIn|7|w1", "keep", {
  setup: SETUP
});
D("Change with nothing", "change", "keep");
both("Morning or evening", "ampm|Swim|7:00", "morning");
D("Morning or evening, missing", "ampm", "evening");
both("Tuesday or Thursday", "tueThu|Swim|Tu/Th", "Thursday");
both("A dash", "dash|Swim|Mon-Wed", "range");
D("A dash, missing", "dash", "list");
both("A program's day", "programDay|Junior Camp|Friday", "drop");
D("A program's day, missing", "programDay", "add");
const CROSS = [
  "cross|Week 1|Bunk 3|Tuesday|name:period 2",
  "cross|Week 1|Bunk 3|Tuesday|540-600",
  "cross|Week 1|Bunk 3|Tuesday|540-600?",
  "cross|Week 1|Bunk 3|Tuesday|600-660",
  "cross|Week 1|Bunk 3|Tuesday|540-",
  "cross|Week 1|Bunk 3|Tuesday|540-?",
  "cross|Week 1|Bunk 3|Tuesday|0-1439",
  "cross|Week 1|Bunk 3|Tuesday|720-780",
  "cross|Week 1|Bunk 3|Tuesday|0905-0960",
  "cross|Week 1|Bunk 3|Tuesday|tb2",
  "cross|Week 1|Bunk 3|Tuesday|-540",
  "cross|Week 1|Bunk 3|Tuesday|abc",
  "cross|Week 1|||",
  "cross|w1|g1|Monday|720-",
  "cross"
];
for (const q of CROSS) {
  both(`A cell: ${q}`, q, "keep");
}
D(
  "A cell in a time block with no times",
  "cross|Week 1|Bunk 3|Tuesday|null-null",
  "keep",
  { setup: SETUP }
);
D(
  "A cell at a block read from a bad time",
  "cross|Week 1|Bunk 3|Tuesday|485-780",
  "keep",
  { setup: SETUP }
);
both("An elective label left out", "choiceName|1st choice", "leave");
D("An elective label read as", "choiceName|1st choice", "same|First");
D("An elective label, no name", "choiceName", "same|");
for (const [screen, answer] of [
  ["electives", "set"],
  ["electives", "seats"],
  ["electives", "unused"],
  ["locations", "area"],
  ["locations", "fit"],
  ["activities", "sameDivision"],
  ["activities", "min"],
  ["fixedActivities", "earlyBlocks"],
  ["groups", "weeks"],
  ["specialEvents", "where"],
  ["locationTypes", "name"],
  ["locations", "nothing"],
  ["locations", "unused"],
  ["nowhere", "name"],
  ["nowhere", "keep"]
]) {
  both(`A column: ${screen} ${answer}`, `columns|${screen}|My heading`, answer);
}
D(
  "A column, the camp's Location word Area",
  "columns|locations|Where",
  "area",
  {
    terms: [
      {
        term: "LocationType",
        singular: "Areas",
        plural: "Areas",
        isCustom: true
      }
    ]
  }
);
D("A program, a word left standard", "program|main", "new", {
  terms: PLAIN_WORDS
});
D("A column with no screen", "columns", "name");
D("A column spelled by setup", "columns|Swim|My heading", "name", {
  setup: SETUP
});
both("A deleted activity", "deleted|Activity||swim", "deleted");
both("A deleted group", "deleted|ProgramGroup|junior camp|bunk 3", "deleted");
D("A deleted elective set", "deleted|ElectiveSet|Main|Set A", "deleted", {
  terms: BUNK
});
D("A deleted thing of no kind", "deleted", "deleted");
D("A deleted thing, other answer", "deleted|Location||Pool", "keep");
const GUESSES = [
  ["often", "2-3"],
  ["often", "1-1"],
  ["often", "2-"],
  ["often", "2-none"],
  ["often", ""],
  ["who", "everyone"],
  ["who", "junior camp/seniors|main/bunk 3"],
  ["who", "seniors|cit"],
  ["who", "/bunk 3"],
  ["who", "main/"],
  ["who", "a".repeat(64)],
  ["who", `sha256:${"0f".repeat(32)}`],
  ["who", "A".repeat(64)],
  ["fits", "4"],
  ["division", "Seniors"],
  ["periods", "2"],
  ["other", "x"]
];
for (const [field, answer] of GUESSES) {
  both(
    `A guess: ${field} ${answer}`,
    `guessed|s1|Activity|junior camp|swim|${field}|a1`,
    answer
  );
}
D("A guess with no program", "guessed|s1|Activity||swim|often|a1", "3-4");
both(
  "Who is added: a group",
  "whoAdd|Swim|Bunk 9",
  "group|Junior Camp|Seniors"
);
both("Who is added: a division", "whoAdd|Swim|Juniors", "division|Main");
D("Who is added, nothing more", "whoAdd", "group");
both("A program", "program|junior camp,main", "new");
both("A division", "division|seniors", "keep");
both("Which group", "whichGroup|bunk 3|seniors", "g1");
D("Which group, missing", "whichGroup", "x");
both("A move", "move|Bunk 3|Seniors|Juniors", "move");
D("A move, kept", "move|Bunk 3|Seniors|Juniors", "keep");
D("A move, new", "move", "new");
both("A week", "week|week 1", "w1");
D("The file's week", "week|the file's week", "w1");
both("A usual place", "usualPlace|swim|junior camp", "none");
D("A usual place, a place", "usualPlace|Swim", "Pool");
both("A family Shoresh doesn't know", "mystery|a|b|c", "keep");
D("A family alone", "mystery", "new");
D("No key", null, null);
D("A blank key", "", "add");
D("An escaped bar", "kind|Arts\\|Crafts", "fixed");
D("A number answer", "kind|Lunch", 3);
D("A key spelled by an Id", "kind|a1|p1", "fixed", { setup: SETUP });
D(
  "A key spelled by a loose name, first in setup",
  "division|  BUNK 3 ",
  "keep",
  { setup: SETUP }
);
D("A holding division is no name", "division|cit", "keep", { setup: SETUP });
D("A setup with no lists", "division|cit", "keep", {
  setup: { programs: [{}] }
});
D("A label that is not the camp's own", "kind|Lunch", "fixed", {
  terms: [
    {
      term: "FixedActivity",
      singular: "Thing",
      plural: "Things",
      isCustom: false
    }
  ]
});
D("Two labels for a term: the last", "kind|Lunch", "activity", {
  terms: [
    { term: "Activity", singular: "Chug", plural: "Chugim", isCustom: true },
    { term: "Activity", singular: "Peula", plural: "Peulot", isCustom: true }
  ]
});
D(
  "Groups that fit follow the camp's Group word",
  "guessed|s1|Location||pool|fits|a",
  "3",
  {
    terms: BUNK
  }
);

D("A holding division is no name of its own", "division|holding pen", "keep", {
  setup: SETUP
});
D(
  "The first time block at those times, across programs",
  "cross|Week 1|Bunk 3|Tuesday|540-600",
  "keep",
  { setup: SETUP }
);
D(
  "A time block's time rounded to the minute",
  "cross|Week 1|Bunk 3|Tuesday|485-780",
  "keep",
  { setup: SETUP }
);
D(
  "A block with no start time",
  "cross|Week 1|Bunk 3|Tuesday|null-780",
  "keep",
  { setup: SETUP }
);
D("An Id held twice: the last name", "kind|a1", "activity", { setup: SETUP });
D("A record with no name is not spelled", "division|x9", "keep", {
  setup: SETUP
});
D(
  "Spellings shown as the file wrote them",
  "spellings|activity|swim|SWIM|lunch",
  "SWIM",
  { setup: SETUP }
);
D(
  "A block named nothing is left out",
  "cross|Week 1|Bunk 3|Tuesday|name:",
  "keep"
);
D("Similar names, both empty, a blank camp name", "similar|activity|||", "a", {
  setup: { locations: [{ name: "   " }] }
});
for (const who of [
  "f".repeat(64),
  "9".repeat(64),
  "g".repeat(64),
  `sha256:${"e".repeat(64)}`
]) {
  D(
    `A guess who list: ${who.slice(0, 12)}`,
    "guessed|s1|Activity||swim|who|a1",
    who
  );
}

// ---------- an answer's row ----------
const R = (name, row, extra = {}) =>
  add("row", name, ["MEMO-7.2"], {
    call: "learnedRow",
    row,
    terms: extra.terms ?? [],
    setup: extra.setup ?? null
  });
const answer = (id, question, ans, extra = {}) => ({
  id,
  question,
  answer: ans,
  byYou: false,
  byName: "Dana Levi",
  answeredOn: "2026-07-03",
  ...extra
});
R("A kind, as a sentence", answer("x1", "kind|Lunch", "fixed"));
R("A kind, as a sentence, an", answer("x1", "kind|Swim", "activity"));
R("By you", answer("x1", "kind|Lunch", "recurring", { byYou: true }));
R(
  "By a former user",
  answer("x1", "kind|Lunch", "recurring", { byName: null })
);
R(
  "By a name that is a number",
  answer("x1", "kind|Lunch", "recurring", { byName: 5 })
);
R("Deleted", answer("x1", "deleted|Activity||Swim", "deleted"));
R("Guessed", answer("x1", "guessed|s|Activity||Swim|often|a1", "2-3"));
R("A value", answer("x1", "ampm|Swim|7", "morning"));
R("No date", answer("x1", "kind|Lunch", "fixed", { answeredOn: null }));
R(
  "A date that can't be read",
  answer("x1", "kind|Lunch", "fixed", { answeredOn: "2026-13-03" })
);
R(
  "A day zero",
  answer("x1", "kind|Lunch", "fixed", { answeredOn: "2026-07-00" })
);
R("No id or answer", { question: "kind|Lunch" });
R("An empty row", {});
R("In the camp's words", answer("x1", "kind|lunch", "fixed"), {
  terms: BUNK,
  setup: SETUP
});
R(
  "An answer whose words start with A but not a kind",
  answer("x1", "move|Bunk 3|A|B", "new")
);
R("Ann is no article", answer("x1", "guessed|s|Activity||Swim|x|a1", "Ann"));

// ---------- matches and isAnswer ----------
const M = (name, row, query) =>
  add("matches", name, ["MEMO-7.2"], { call: "learnedMatches", row, query });
const LINE = {
  title: "Lunch is a fixed activity",
  how: "Answered as before",
  when: "Jul 3",
  flag: "Steady"
};
M("Nothing typed", LINE, "");
M("Spaces only", LINE, "   ");
M("No query", LINE, null);
M("In the title, any capitals", LINE, "  LUNCH ");
M("In how", LINE, "as before");
M("In when", LINE, "jul");
M("In the flag", LINE, "stead");
M("Nowhere", LINE, "swim");
M("A row with nothing", {}, "x");
M("A number typed", { title: "Swim 3" }, 3);
M("A field that is a number", { when: 12 }, "1");
const I = (name, row) =>
  add("isAnswer", name, ["MEMO-4.5"], { call: "learnedIsAnswer", row });
I("An answer", { question: "kind|Lunch" });
I("A forgotten pattern's marker", { question: "pattern|numbered|lunch" });
I("Pattern in capitals is an answer", { question: "Pattern|numbered|lunch" });
I("No question", {});

// ---------- what Shoresh knew ----------
const B = (name, terms) =>
  add("builtIn", name, ["MEMO-6.8", "INGEST-3.10"], {
    call: "learnedBuiltIn",
    terms
  });
B("In Shoresh's words", []);
B("In the camp's words", BUNK);
B("Words that take an", [
  { term: "Group", singular: "Edah", plural: "Edot", isCustom: true },
  { term: "Activity", singular: "Option", plural: "Options", isCustom: true },
  {
    term: "RecurringActivity",
    singular: "Hour",
    plural: "Hours",
    isCustom: true
  }
]);

// ---------- patterns' rows ----------
const D1 = "2026-07-01T12:00:00Z";
const D2 = "2026-07-08T12:00:00Z";
const D3 = "2026-07-15T12:00:00Z";
const D4 = "2026-07-22T12:00:00Z";
const DAY = {
  [D1]: "2026-07-01",
  [D2]: "2026-07-08",
  [D3]: "2026-07-15",
  [D4]: "2026-07-22"
};
const row = (question, ans, savedAt, extra = {}) => ({
  id: `r${question}${savedAt}`,
  question,
  answer: ans,
  savedAt,
  answeredOn: DAY[savedAt],
  byYou: true,
  ...extra
});
const PR = (name, rows, terms = []) =>
  add("patternRow", name, ["MEMO-6.7"], {
    call: "learnedPatternRows",
    rows,
    terms
  });
PR("Asks: two answers", [
  row("kind|Lunch 1", "fixed", D1),
  row("kind|Lunch 2", "fixed", D1)
]);
PR("Steady and fills in", [
  row("kind|Lunch 1", "fixed", D1, { shape: "name" }),
  row("kind|Lunch 2", "fixed", D2, { shape: "name" }),
  row("kind|Lunch 3", "fixed", D3, {
    shape: "name",
    byYou: false,
    byName: "Dana"
  })
]);
PR(
  "Steady, suggested only",
  [
    row("kind|Swim 1", "activity", D1),
    row("kind|Swim 2", "activity", D2),
    row("kind|Swim 3", "activity", D3),
    row("kind|Swim 4", "activity", D4)
  ],
  BUNK
);
PR("Steady fixed of two shapes", [
  row("kind|Lunch 1", "fixed", D1, { shape: "name" }),
  row("kind|Lunch 2", "fixed", D2, { shape: "cell" }),
  row("kind|Lunch 3", "fixed", D3, { shape: "name" })
]);
PR("Suggest: missing an import and an explicit answer", [
  row("kind|Lunch 1", "recurring", D1, { fromSuggestion: true }),
  row("kind|Lunch 2", "recurring", D1, { fromSuggestion: true }),
  row("kind|Lunch 3", "recurring", D1, { fromSuggestion: true })
]);
PR("The latest disagrees", [
  row("kind|Lunch 1", "fixed", D1),
  row("kind|Lunch 2", "fixed", D2),
  row("kind|Lunch 3", "activity", D3, { byName: "Noa", byYou: false })
]);
PR("Disagreed earlier", [
  row("kind|Lunch 1", "activity", D1),
  row("kind|Lunch 2", "fixed", D2),
  row("kind|Lunch 3", "fixed", D3),
  row("kind|Lunch 4", "fixed", D4)
]);
PR(
  "Many names",
  [1, 2, 3, 4, 5, 10].map((n, i) =>
    row(`kind|Lunch ${n}`, "fixed", [D1, D2, D3, D4][i % 4], {
      byYou: i % 2 === 0,
      byName: i % 3 ? "Dana" : null
    })
  )
);
PR("A meal", [row("kind|Dinner", "fixed", D1), row("kind|Lunch", "fixed", D2)]);
PR(
  "Lists kept as one and split",
  [
    row("list|Swim; Art", "one", D1),
    row("list|Art; Gaga", "one", D2),
    row("list|A; B", "several", D3),
    row("list|C; D", "several", D3)
  ],
  BUNK
);
PR("Spellings", [
  row("similar|activity|swim|swimming|Swim|Swimming", "a", D1),
  row("similar|activity|run|runs|Run|Runs", "b", D2),
  row("similar|activity|music|musik|Music|Musik", "different", D3),
  row("similar|activity|art|arts|Art|Arts", "different", D4)
]);
PR(
  "Together",
  [
    row("split|Bunks 1-4", "keep", D1),
    row("split|Bunks 5-8", "keep", D2),
    row("split|Bunks 9-12", "split", D3),
    row("split|Bunks 13-16", "split", D4)
  ],
  BUNK
);
PR("No rows", []);
PR("Answers with no dates", [
  { question: "kind|Lunch 1", answer: "fixed" },
  { question: "kind|Lunch 2", answer: "fixed", answeredOn: "" }
]);

// ---------- the running list ----------
const H = (name, events, answers, extra = {}) =>
  add("history", name, ["MEMO-7.2", "MEMO-7.5", "MEMO-7.6"], {
    call: "learnedHistory",
    events,
    answers,
    terms: extra.terms ?? [],
    setup: extra.setup ?? null
  });
let eventId = 0;
const ev = (what, question, ans, savedAt, extra = {}) => {
  eventId += 1;
  return {
    id: `e${String(eventId).padStart(3, "0")}`,
    what,
    question,
    answer: ans,
    answerId: extra.answerId ?? `a:${question}`,
    savedAt,
    answeredOn: DAY[savedAt],
    byYou: true,
    ...extra
  };
};
const now = (question, ans, savedAt, extra = {}) => ({
  id: `a:${question}`,
  question,
  answer: ans,
  savedAt,
  answeredOn: DAY[savedAt],
  byYou: true,
  ...extra
});
H("Nothing", [], []);
H("Null lists", null, null);
H(
  "Answers older than the history",
  [],
  [
    now("kind|Lunch", "fixed", D1),
    now("ampm|Swim|7", "morning", D2, {
      fromLearned: true,
      byYou: false,
      byName: "Dana"
    }),
    now("pattern|numbered|lunch", "forgotten", D3)
  ]
);
H(
  "Answered, then changed here",
  [
    ev("answered", "kind|Lunch", "fixed", D1),
    ev("changed", "kind|Lunch", "recurring", D2)
  ],
  [now("kind|Lunch", "recurring", D2, { fromLearned: true })]
);
H(
  "Answered by someone else",
  [ev("answered", "kind|Lunch", "fixed", D1, { byYou: false, byName: "Dana" })],
  [now("kind|Lunch", "fixed", D1, { byYou: false, byName: "Dana" })]
);
H(
  "Forgotten",
  [
    ev("answered", "kind|Lunch", "fixed", D1),
    ev("forgotten", "kind|Lunch", "fixed", D2)
  ],
  []
);
H(
  "Deleted and guessed, changed and forgotten",
  [
    ev("answered", "deleted|Activity||Swim", "deleted", D1, { byYou: false }),
    ev("answered", "guessed|s|Activity||Swim|often|a1", "2-3", D1),
    ev("changed", "deleted|Activity||Gaga", "deleted", D2),
    ev("changed", "guessed|s|Activity||Gaga|often|a2", "1-2", D2),
    ev("forgotten", "deleted|Activity||Swim", "deleted", D3),
    ev("forgotten", "guessed|s|Activity||Swim|often|a1", "2-3", D3)
  ],
  [
    now("deleted|Activity||Gaga", "deleted", D2),
    now("guessed|s|Activity||Gaga|often|a2", "1-2", D2)
  ]
);
H(
  "Undone back to the answer before",
  [
    ev("answered", "kind|Lunch", "fixed", D1),
    ev("changed", "kind|Lunch", "activity", D2, { answerId: "c2" }),
    ev("undone", "kind|Lunch", "activity", D3, { answerId: "a:kind|Lunch" })
  ],
  [now("kind|Lunch", "fixed", D1)]
);
H(
  "Undone, an answer older than the history",
  [ev("undone", "kind|Swim", "activity", D2, { answerId: "a:kind|Swim" })],
  [now("kind|Swim", "recurring", D1)]
);
H(
  "Undone, never seen",
  [ev("undone", "kind|Gaga", "activity", D2, { answerId: "zz" })],
  []
);
H(
  "Undone with no answer",
  [
    ev("answered", "kind|Gaga", "activity", D1),
    ev("undone", "kind|Gaga", "activity", D2, { answerId: null })
  ],
  []
);
H(
  "Auto-applied",
  [ev("auto", "kind|Lunch 4", "fixed", D3, { answerId: null })],
  []
);
H(
  "Events of a kind Shoresh doesn't know",
  [
    ev("answered", "kind|Lunch", "fixed", D1),
    ev("mystery", "kind|Lunch", "fixed", D2)
  ],
  [now("kind|Lunch", "fixed", D1)]
);
const lunches = [
  ev("answered", "kind|Lunch 1", "fixed", D1, { shape: "name" }),
  ev("answered", "kind|Lunch 2", "fixed", D1, { shape: "name" }),
  ev("answered", "kind|Lunch 3", "fixed", D2, { shape: "name" }),
  ev("auto", "kind|Lunch 4", "fixed", D3, { answerId: null })
];
H("A pattern becomes Suggested, then Steady", lunches, [
  now("kind|Lunch 1", "fixed", D1, { shape: "name" }),
  now("kind|Lunch 2", "fixed", D1, { shape: "name" }),
  now("kind|Lunch 3", "fixed", D2, { shape: "name" })
]);
H(
  "A pattern is demoted",
  [
    ev("answered", "kind|Swim 1", "activity", D1),
    ev("answered", "kind|Swim 2", "activity", D1),
    ev("answered", "kind|Swim 3", "recurring", D2)
  ],
  [
    now("kind|Swim 1", "activity", D1),
    now("kind|Swim 2", "activity", D1),
    now("kind|Swim 3", "recurring", D2)
  ],
  { terms: BUNK }
);
H(
  "A pattern forgotten, then undone",
  [
    ev("answered", "kind|Swim 1", "activity", D1),
    ev("answered", "kind|Swim 2", "activity", D1),
    ev("forgotten", "pattern|numbered|swim", "forgotten", D2, {
      answerId: "m1"
    }),
    ev("undone", "pattern|numbered|swim", "forgotten", D3, { answerId: "m1" })
  ],
  [now("kind|Swim 1", "activity", D1), now("kind|Swim 2", "activity", D1)]
);
H(
  "A pattern forgotten, never seen",
  [
    ev("forgotten", "pattern|numbered|gaga", "forgotten", D2, {
      answerId: "m2"
    }),
    ev("undone", "pattern|numbered|golf", "forgotten", D3, { answerId: "m3" }),
    ev("changed", "pattern|meal|meal", "forgotten", D3, { answerId: "m4" }),
    ev("auto", "pattern|meal|meal", "forgotten", D4, { answerId: "m4" }),
    ev("forgotten", "pattern|", "x", D4, { answerId: null })
  ],
  [now("pattern|numbered|gaga", "forgotten", D2, { id: "m2" })]
);
H(
  "Events in one second, ties by id",
  [
    ev("answered", "kind|B", "fixed", D1, { id: "e2" }),
    ev("answered", "kind|A", "fixed", D1, { id: "e1" }),
    ev("answered", "kind|C", "fixed", D1, { id: "e1" })
  ],
  [now("kind|Q", "fixed", D1, { id: "older" })]
);
H(
  "Events with no time",
  [
    {
      id: "x1",
      what: "answered",
      question: "kind|Lunch",
      answer: "fixed",
      answerId: "a1"
    },
    {
      id: "x2",
      what: "answered",
      question: "kind|Lunch",
      answer: "recurring",
      answerId: "a2",
      savedAt: "not a date"
    }
  ],
  [{ id: "a2", question: "kind|Lunch", answer: "recurring" }]
);
H(
  "An event with no question",
  [
    { id: "x1", what: "answered", answer: "fixed", answerId: "a1", savedAt: D1 }
  ],
  []
);
H(
  "In the camp's words and setup",
  [
    ev("answered", "kind|lunch|junior camp", "fixed", D1),
    ev("answered", "cross|Week 1|bunk 3|Tuesday|540-600", "keep", D2)
  ],
  [now("kind|lunch|junior camp", "fixed", D1)],
  { terms: BUNK, setup: SETUP }
);

H(
  "A pattern falls back when an answer is forgotten: no demotion",
  [
    ev("answered", "kind|Lunch 1", "fixed", D1),
    ev("answered", "kind|Lunch 2", "fixed", D2),
    ev("answered", "kind|Lunch 3", "fixed", D2),
    ev("forgotten", "kind|Lunch 3", "fixed", D3)
  ],
  [now("kind|Lunch 1", "fixed", D1), now("kind|Lunch 2", "fixed", D2)]
);
H(
  "In one second, an answer older than the history comes before the events",
  [ev("forgotten", "kind|Lunch", "fixed", D1, { answerId: "e-old" })],
  [now("kind|Lunch", "fixed", D1, { id: "old-1" })]
);
H(
  "In one second, events by id: the forget after the answer is kept",
  [
    ev("answered", "kind|Lunch", "fixed", D1, { id: "e2" }),
    ev("forgotten", "kind|Lunch", "fixed", D1, { id: "e1" })
  ],
  []
);
H(
  "An auto-applied line names no answer to act on",
  [ev("auto", "kind|Lunch 4", "fixed", D3, { answerId: "a:kind|Lunch 4" })],
  []
);
H(
  "Undoing a pattern's forget the history never saw leaves no marker",
  [
    ev("answered", "kind|Golf 1", "activity", D1),
    ev("answered", "kind|Golf 2", "activity", D1),
    ev("undone", "pattern|numbered|golf", "forgotten", D2, { answerId: "m9" }),
    ev("answered", "kind|Golf 3", "activity", D2)
  ],
  [
    now("kind|Golf 1", "activity", D1),
    now("kind|Golf 2", "activity", D1),
    now("kind|Golf 3", "activity", D2)
  ]
);
// Seeded random histories: the same seed gives the same cases.
let seed = 20261219;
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
  "list|Swim; Art",
  "list|Art; Gaga",
  "similar|activity|swim|swimming|Swim|Swimming",
  "deleted|Activity||Golf",
  "pattern|numbered|lunch",
  "pattern|numbered|swim|junior",
  "pattern|meal|meal"
];
const ANSWERS = [
  "fixed",
  "recurring",
  "activity",
  "one",
  "several",
  "a",
  "different",
  "deleted"
];
const WHATS = [
  "answered",
  "answered",
  "answered",
  "changed",
  "forgotten",
  "undone",
  "auto"
];
const TIMES = [D1, D2, D3, D4];
for (let n = 0; n < 40; n += 1) {
  const events = [];
  const answers = new Map();
  const count = 1 + Math.floor(rand() * 14);
  for (let i = 0; i < count; i += 1) {
    const q = pick(QUESTIONS);
    const what = pick(WHATS);
    const at = pick(TIMES);
    const e = ev(what, q, pick(ANSWERS), at, {
      answerId: what === "auto" ? null : `a${Math.floor(rand() * 6)}`,
      byYou: rand() < 0.6,
      byName: pick(["Dana", null, "Noa Cohen"]),
      shape: rand() < 0.5 ? pick(["name", "cell"]) : undefined,
      fromSuggestion: rand() < 0.3
    });
    events.push(e);
    if (what === "answered" || what === "changed") {
      answers.set(e.answerId, {
        id: e.answerId,
        question: q,
        answer: e.answer,
        savedAt: at,
        answeredOn: DAY[at],
        byYou: e.byYou,
        byName: e.byName,
        fromLearned: what === "changed"
      });
    } else if (what === "forgotten" && !q.startsWith("pattern|")) {
      answers.delete(e.answerId);
    }
  }
  if (rand() < 0.3) {
    answers.set("old", {
      id: "old",
      question: pick(QUESTIONS),
      answer: pick(ANSWERS),
      savedAt: D1,
      answeredOn: "2026-07-01",
      byYou: false
    });
  }
  H(
    `A random history (seed step ${n + 1})`,
    JSON.parse(JSON.stringify(events)),
    [...answers.values()],
    rand() < 0.5 ? { terms: BUNK, setup: SETUP } : {}
  );
}

it("writes the learned screen cases and the headings table", () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, "cases.json"),
    `{"area":"learnedScreen",\n"cases":[\n${cases.map((c) => JSON.stringify(c)).join(",\n")}\n]}\n`
  );
  fs.writeFileSync(RUST, headingsRust());
  expect(cases.length).toBeGreaterThan(0);
});
