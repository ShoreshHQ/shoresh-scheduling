import {
  article,
  buildTerms,
  capital,
  electiveSeatsTitle,
  guessPlural,
  listed,
  shortDate,
  SMALL_WORDS as TERMS_SMALL_WORDS,
  SHORT_DAYS
} from "c/terms";

// Node's own file reading, required as the repo's other tests do (an import would read as an
// Aura library to the code analyzer).
const { readFileSync } = require("fs");
const { join } = require("path");

const LABELS = [
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  {
    term: "TimeBlock",
    singular: "Time block",
    plural: "Time blocks",
    isCustom: false
  },
  { term: "Season", singular: "Season", plural: "Seasons", isCustom: false }
];

describe("buildTerms", () => {
  it("uses the camp word where there is one", () => {
    const t = buildTerms(LABELS);
    expect(t.s("Group")).toBe("Bunk");
    expect(t.p("Group")).toBe("Bunks");
    expect(t.sIn("Group")).toBe("Bunk");
  });

  it("puts model terms in lower case inside a sentence", () => {
    const t = buildTerms(LABELS);
    expect(t.sFirst("TimeBlock")).toBe("Time block");
    expect(t.pIn("TimeBlock")).toBe("time blocks");
  });

  // Greg, 2026-12-26: a heading, button, tab or menu item capitalizes each word (scripts/wording-rule.js);
  // only a camp's own typed word stays as typed.
  it("gives Shoresh's own words each word capitalized for a heading, a button, a tab or a menu item", () => {
    const t = buildTerms(LABELS);
    expect(t.s("TimeBlock")).toBe("Time Block");
    expect(t.p("TimeBlock")).toBe("Time Blocks");
    expect(t.s("Group")).toBe("Bunk");
    // The small words stay small in the middle, as the rule has them.
    expect(t.s("MinimumToRun")).toBe("Minimum to Run");
    expect(t.p("TimesPerWeek")).toBe("Times Per Week");
    expect(t.pIn("TimeBlock")).toBe("time blocks");
  });

  it("keeps a camp's own typed word exactly as typed, whatever its capitals", () => {
    const t = buildTerms([
      {
        term: "TimeBlock",
        singular: "period slot",
        plural: "period slots",
        isCustom: true
      }
    ]);
    expect(t.s("TimeBlock")).toBe("period slot");
    expect(t.p("TimeBlock")).toBe("period slots");
    expect(t.custom("TimeBlock")).toBe(true);
  });

  it("keeps the standard word for the start of a sentence and for data, as the server has it", () => {
    const t = buildTerms(LABELS);
    expect(t.sFirst("TimeBlock")).toBe("Time block");
    expect(t.pFirst("TimeBlock")).toBe("Time blocks");
    expect(t.pFirst("Group")).toBe("Bunks");
    expect(t.custom("TimeBlock")).toBe(false);
    expect(t.custom("Group")).toBe(true);
  });

  it("small words are the wording rule's own", () => {
    const {
      SMALL_WORDS
    } = require("../../../../../../scripts/wording-rule.js");
    expect([...SMALL_WORDS].sort()).toEqual([...TERMS_SMALL_WORDS].sort());
  });

  it("shows something sensible before labels arrive", () => {
    const t = buildTerms(undefined);
    expect(t.s("Week")).toBe("Week");
    expect(t.p("Week")).toBe("Weeks");
    expect(t.sIn("Week")).toBe("week");
    expect(t.p("TimeBlock")).toBe("Time Blocks");
    expect(t.pFirst("TimeBlock")).toBe("Time blocks");
  });
});

// CORE-1.34
describe("a word the camp left standard follows the camp's word it belongs to", () => {
  const camp = (rows) =>
    buildTerms([
      ...rows,
      {
        term: "ElectiveSet",
        singular: "Elective set",
        plural: "Elective sets",
        isCustom: false
      },
      {
        term: "GroupsThatFit",
        singular: "Groups that fit",
        plural: "Groups that fit",
        isCustom: false
      },
      {
        term: "GroupsAtOnce",
        singular: "Groups at once",
        plural: "Groups at once",
        isCustom: false
      }
    ]);

  it("Elective set reads as the camp's Elective words, Groups that fit as its Group plural", () => {
    const t = camp([
      { term: "Elective", singular: "Chug", plural: "Chugim", isCustom: true },
      { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
    ]);
    expect(t.s("ElectiveSet")).toBe("Chug");
    expect(t.p("ElectiveSet")).toBe("Chugim");
    expect(t.pIn("ElectiveSet")).toBe("Chugim");
    // The camp's word as typed; what Shoresh wrote after it keeps the wording rule.
    expect(t.s("GroupsThatFit")).toBe("Bunks That Fit");
    expect(t.p("GroupsAtOnce")).toBe("Bunks At Once");
    // In a sentence and as data it is as it always was.
    expect(t.sFirst("GroupsThatFit")).toBe("Bunks that fit");
    expect(t.pIn("GroupsAtOnce")).toBe("Bunks at once");
  });

  it("keeps the standard words while the camp's word is standard, and the camp's own when it set one", () => {
    const t = camp([]);
    expect(t.s("ElectiveSet")).toBe("Elective Set");
    expect(t.pIn("GroupsThatFit")).toBe("groups that fit");
    const own = buildTerms([
      { term: "Elective", singular: "Chug", plural: "Chugim", isCustom: true },
      {
        term: "ElectiveSet",
        singular: "Block",
        plural: "Blocks",
        isCustom: true
      }
    ]);
    expect(own.p("ElectiveSet")).toBe("Blocks");
  });
});

// CORE-1.36
describe("an offering is said in the camp's Elective words", () => {
  it("never says offering: the standard Elective word, or the camp's own", () => {
    const standard = buildTerms([
      {
        term: "Offering",
        singular: "Offering",
        plural: "Offerings",
        isCustom: false
      },
      {
        term: "Elective",
        singular: "Elective",
        plural: "Electives",
        isCustom: false
      }
    ]);
    expect(standard.p("Offering")).toBe("Electives");
    expect(standard.pIn("Offering")).toBe("electives");
    expect(buildTerms(undefined).sIn("Offering")).toBe("elective");
    const camp = buildTerms([
      { term: "Elective", singular: "Chug", plural: "Chugim", isCustom: true }
    ]);
    expect(camp.sIn("Offering")).toBe("Chug");
    expect(camp.pIn("Offering")).toBe("Chugim");
  });
});

// CORE-1.35
describe("one plural rule before the camp words load", () => {
  it("adds es after s, x, z, ch and sh, keeps the same-in-plural words, and says Seat / Seats", () => {
    const t = buildTerms(undefined);
    expect(t.s("Seats")).toBe("Seat");
    expect(t.p("Seats")).toBe("Seats");
    expect(t.p("Station")).toBe("Stations");
    expect(t.p("Activity")).toBe("Activities");
    expect(t.p("Day")).toBe("Days");
    expect(t.p("Lunch")).toBe("Lunches");
    expect(t.p("TimesPerWeek")).toBe("Times Per Week");
  });
});

// CORE-1.35: the screens' plural and article are held to the rulebook's shared cases, the ones
// Apex's CampWordRules (CampWordsCasesTest) and the Rust core pass too. words-007 (a line break in
// a word) differs on purpose (register 103).
describe("the rulebook's shared plural cases (CORE-1.35)", () => {
  const cases = JSON.parse(
    readFileSync(
      join(__dirname, "../../../../../../rulebook/cases/campWords/cases.json"),
      "utf8"
    )
  ).cases.filter((c) => ["words-006", "words-009"].includes(c.id));

  it("holds the two cases, with SKY, CY, BUNK and CIT in them", () => {
    const words = cases.flatMap((c) => c.ask.english);
    expect(cases.map((c) => c.id)).toEqual(["words-006", "words-009"]);
    for (const word of ["SKY", "CY", "BUNK", "CIT"]) {
      expect(words).toContain(word);
    }
  });

  it("gives every word its plural and article as Apex and the core do (a capital Y takes a plain s: SKYs)", () => {
    for (const c of cases) {
      for (const { word, plural, withArticle } of c.reply.answer) {
        if (word === "") {
          // Apex says "s" for nothing; a blank camp word has no plural to guess.
          continue;
        }
        expect({ word, plural: guessPlural(word) }).toEqual({ word, plural });
        expect({ word, said: article(word) }).toEqual({
          word,
          said: withArticle
        });
      }
    }
  });
});

it("names the Elective Seats screen as Apex and the core do, in every shared case", () => {
  const said = JSON.parse(
    readFileSync(
      join(__dirname, "../../../../../../rulebook/cases/campWords/cases.json"),
      "utf8"
    )
  ).cases.flatMap(({ ask, reply }) =>
    reply.answer?.electiveSeatsTitle
      ? [
          [
            electiveSeatsTitle(
              buildTerms(ask.words.map((w) => ({ ...w, isCustom: true })))
            ),
            reply.answer.electiveSeatsTitle
          ]
        ]
      : []
  );
  expect(said.length).toBeGreaterThan(5);
  said.forEach(([screens, shared]) => expect(screens).toBe(shared));
  expect(said.map(([, shared]) => shared)).toEqual(
    expect.arrayContaining(["Elective Seats", "Chug Seats", "Elective Spots"])
  );
});

describe("guessPlural (Camp words, wiki decision 56)", () => {
  it("adds s, es after s, x, z, ch and sh, and ies after a consonant and y", () => {
    expect(guessPlural("Bunk")).toBe("Bunks");
    expect(guessPlural("Chug")).toBe("Chugs");
    expect(guessPlural("Class")).toBe("Classes");
    expect(guessPlural("Box")).toBe("Boxes");
    expect(guessPlural("Lunch")).toBe("Lunches");
    expect(guessPlural("Activity")).toBe("Activities");
    expect(guessPlural("Day")).toBe("Days");
    expect(guessPlural("  Period ")).toBe("Periods");
  });

  it("gives the standard word its own plural, starting as typed", () => {
    expect(guessPlural("Seat", "Seat", "Seats")).toBe("Seats");
    // CORE-1.35: the camp's "Spot" for Seat guesses "Spots" (word walk W1).
    expect(guessPlural("Spot", "Seat", "Seats")).toBe("Spots");
    expect(guessPlural("Activity", "Activity", "Activities")).toBe(
      "Activities"
    );
    expect(guessPlural("activity", "Activity", "Activities")).toBe(
      "activities"
    );
    expect(guessPlural("Unit", "Division", "Divisions")).toBe("Units");
  });

  it("keeps the word unchanged when the standard word is the same in the plural", () => {
    expect(guessPlural("Max at once", "Groups at once", "Groups at once")).toBe(
      "Max at once"
    );
    expect(guessPlural("Per week", "Times per week", "Times per week")).toBe(
      "Per week"
    );
    expect(guessPlural("Open slots", "Availability", "availability")).toBe(
      "Open slots"
    );
  });

  it("guesses nothing for nothing", () => {
    expect(guessPlural("")).toBe("");
    expect(guessPlural("   ")).toBe("");
    expect(guessPlural(undefined)).toBe("");
  });
});

describe("small words", () => {
  it("says a or an, starts with a capital, and shortens a day", () => {
    expect(article("activity")).toBe("an activity");
    expect(article("group")).toBe("a group");
    // By sound: a camp's own word too.
    expect(article("hour")).toBe("an hour");
    expect(article("Unit")).toBe("a Unit");
    expect(article("Umbrella")).toBe("an Umbrella");
    expect(article("Edah")).toBe("an Edah");
    expect(article("Yom")).toBe("a Yom");
    expect(capital("swim")).toBe("Swim");
    expect(SHORT_DAYS.Wednesday).toBe("Wed");
  });

  it("lists names as the desktop does: no comma before the last, two names with and alone", () => {
    expect(listed([])).toBe("");
    expect(listed(["Swim"])).toBe("Swim");
    expect(listed(["Swim", "Archery"])).toBe("Swim and Archery");
    expect(listed(["Swim", "Archery", "Canoe"])).toBe(
      "Swim, Archery and Canoe"
    );
  });
});

describe("shortDate", () => {
  // CORE-6.10
  it("reads month first: a calendar day as it is, a moment as the day it was here", () => {
    expect(shortDate("2026-07-03")).toBe("Jul 3");
    expect(shortDate("2026-10-14")).toBe("Oct 14");
    expect(shortDate(new Date(2026, 9, 14, 12).toISOString())).toBe("Oct 14");
  });

  it("says nothing for what it can't read", () => {
    for (const value of [
      null,
      undefined,
      "",
      "bad",
      "2026-13-03",
      "2026-07-00"
    ]) {
      expect(shortDate(value)).toBe("");
    }
  });
});
