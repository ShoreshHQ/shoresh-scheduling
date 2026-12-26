/**
 * The cases in screens/setup/test/cases, which screens/setup (TypeScript) also passes, run against
 * today's JavaScript: weeks filled from a season's dates (c/importEngine weeks.js), a new program's
 * days, a group in no division (noDivision.js), a new activity and a block's part of day
 * (c/newRows), and what a week still needs (c/setupRules). The node side is
 * cloudflare/test/setup-rules.test.ts. Where Salesforce alone holds a rule, its recorded cases
 * (apex-recorded.json) are the node side's only.
 */
import {
  campFirstDay,
  firstDayOf,
  looseKey,
  programDays,
  weeksOf,
  weeksToFill
} from "c/importEngine";
import { newRow, partOfDay } from "c/newRows";
// Not exported by c/importEngine: read from its own file.
import {
  groupDivisionName,
  holdsNoDivision,
  identityDivision
} from "../../importEngine/noDivision";
import { FIELD } from "c/schema";
import { menuMarks, stillNeeded, stillNeededSentence } from "c/setupRules";
import { buildTerms } from "c/terms";

const fs = require("fs");
const path = require("path");

const CASES = path.resolve(
  __dirname,
  "../../../../../../screens/setup/test/cases"
);
const load = (file) =>
  JSON.parse(fs.readFileSync(path.join(CASES, file), "utf8"));
const words = load("words.json");
const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

/** The camp's own words each table above sets, as the TermLabel list c/terms is built from. */
const OWN = {
  standard: [],
  sessions: [{ term: "Week", singular: "Session", plural: "Sessions" }],
  morewords: [
    { term: "Location", singular: "Spot", plural: "Spots" },
    { term: "LocationType", singular: "Area", plural: "Areas" },
    { term: "RainPlan", singular: "Plan B", plural: "Plan Bs" },
    { term: "StaffMember", singular: "Counselor", plural: "Counselors" }
  ],
  setwords: [
    { term: "FixedActivity", singular: "Standing", plural: "Standings" },
    { term: "RecurringActivity", singular: "Daily", plural: "Dailies" },
    { term: "ElectiveSet", singular: "Choice", plural: "Choices" },
    { term: "SpecialDay", singular: "Event day", plural: "Event days" }
  ],
  camp: [
    { term: "Season", singular: "Session", plural: "Sessions" },
    { term: "Division", singular: "Edah", plural: "Edot" },
    { term: "Group", singular: "Bunk", plural: "Bunks" },
    { term: "TimeBlock", singular: "Period", plural: "Periods" }
  ]
};
const termsOf = (table) =>
  buildTerms(OWN[table].map((row) => ({ ...row, isCustom: true })));

describe("the words the shared cases use are today's c/terms", () => {
  it.each(["standard", "sessions", "camp", "setwords", "morewords"])(
    "%s",
    (table) => {
      const t = termsOf(table);
      Object.entries(words[table]).forEach(([term, [s, p, sIn, pIn]]) => {
        expect([t.sFirst(term), t.pFirst(term), t.sIn(term), t.pIn(term)]).toEqual([
          s,
          p,
          sIn,
          pIn
        ]);
      });
    }
  );
});

const daysOf = (days) =>
  Object.fromEntries(
    WEEKDAYS.map((day) => [FIELD.Program[day], days.includes(day)])
  );

describe("weeks filled from a season's dates (WEEK-2.1, WEEK-1.2)", () => {
  it.each(load("weeks.json").cases.map((c) => [c.name, c]))("%s", (_, one) => {
    expect(weeksOf(one.startDate, one.endDate, one.days)).toEqual(one.weeks);
    const setup = {
      season: {
        [FIELD.Season.StartDate]: one.startDate,
        [FIELD.Season.EndDate]: one.endDate
      },
      weeks: [],
      programs: [{ program: daysOf(one.days) }]
    };
    expect(
      weeksToFill(setup, buildTerms([])).map((w) => ({
        start: w[FIELD.Week.StartDate],
        end: w[FIELD.Week.EndDate],
        name: w.Name,
        sortOrder: w[FIELD.Week.SortOrder]
      }))
    ).toEqual(
      one.weeks.map(({ start, end }, i) => ({
        start,
        end,
        name: `Week ${i + 1}`,
        sortOrder: i + 1
      }))
    );
  });
});

describe("the camp's first day (WEEK-1.2)", () => {
  it.each([
    [["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"], 0, 6],
    [WEEKDAYS.slice(0, 5), 3, 0],
    [["Saturday", "Sunday"], 0, 5],
    [WEEKDAYS, 3, 3],
    [[], 2, 2]
  ])("%j, all days %i", (days, allDays, first) => {
    expect(firstDayOf(days, allDays)).toBe(first);
  });

  it("every set of days, and a start on a day off or on a leap day, as the setup's first day", () => {
    // Shared with records/generate.ts campDays's cases in the node test: the same sets of days.
    for (let mask = 1; mask < 128; mask++) {
      const days = WEEKDAYS.filter((_, i) => (mask & (1 << i)) !== 0);
      const setup = {
        season: { [FIELD.Season.StartDate]: "2028-02-29" },
        programs: [{ program: daysOf(days) }]
      };
      expect(campFirstDay(setup)).toBe(
        firstDayOf(days, 1 /* 29 Feb 2028 is a Tuesday */) + 1
      );
    }
  });
});

describe("a new program's days (PROG-1.3)", () => {
  it.each(load("programs.json").cases.map((c) => [c.name, c]))(
    "%s",
    (_, one) => {
      // As Camp Setup reads them: Monday to Friday for the first, else the days the others run.
      const setup = {
        programs: one.others.map((days) => ({ program: daysOf(days) }))
      };
      expect(programDays(setup)).toEqual(
        WEEKDAYS.filter((day) => one.days.includes(day))
      );
    }
  );
});

describe("a group in no division (DIV-1.1)", () => {
  it.each(load("no-division.json").cases.map((c) => [c.name, c]))(
    "%s",
    (_, one) => {
      const division = {
        Name: one.division.name,
        [FIELD.Division.NoDivision]: one.division.noDivision
      };
      expect(holdsNoDivision(division)).toBe(one.holds);
      expect(groupDivisionName(division)).toBe(one.divisionName);
      expect(identityDivision(division)).toBe(one.identity);
    }
  );
});

describe("what a new activity starts with, and a block's part of day (PROG-1.4)", () => {
  it("is what the examples say, as the node side holds the TypeScript to them", () => {
    const row = newRow("Activity");
    expect(row[FIELD.Activity.Length]).toBe(1);
    expect(row[FIELD.Activity.Priority]).toBe("Low");
  });

  it.each([
    ["00:00", "Morning"],
    ["11:59", "Morning"],
    ["12:00", "Afternoon"],
    ["23:30", "Afternoon"]
  ])("a block starting at %s", (start, part) => {
    const [h, m] = start.split(":").map(Number);
    expect(partOfDay(h * 60 + m)).toBe(part);
  });
});

/** The compact setup a case writes, as the package's records. */
function setupOf(compact) {
  const SEASON = FIELD.Season;
  return {
    season: { Id: "s", Name: "S", [SEASON.StartDate]: "2026-06-29" },
    weeks: Array.from({ length: compact.weeks }, (_, i) => ({
      Id: `w${i}`,
      Name: `Week ${i + 1}`
    })),
    programs: compact.programs.map(({ id, days }) => ({
      program: { Id: id, Name: id, ...daysOf(days) },
      divisions: compact.divisions
        .filter((d) => d.program === id)
        .map((d) => ({
          division: {
            Id: d.id,
            Name: d.id,
            [FIELD.Division.NoDivision]: d.noDivision
          },
          groups: compact.groups
            .filter((g) => g.division === d.id)
            .map((g) => ({ Id: g.id, Name: g.id }))
        })),
      timeBlocks: compact.timeBlocks
        .filter((t) => t.program === id)
        .map((t) => ({ Id: t.id, Name: t.id }))
    })),
    activities: Array.from({ length: compact.activities }, (_, i) => ({
      Id: `a${i}`,
      Name: `A${i}`
    }))
  };
}

describe("what a week still needs", () => {
  it.each(load("still-needed.json").cases.map((c) => [c.name, c]))(
    "%s",
    (_, one) => {
      const setup = setupOf(one.setup);
      const needed = stillNeeded(setup, termsOf(one.words), one.programId);
      expect(needed).toEqual(one.needed);
      const parts = stillNeededSentence(needed);
      expect(parts.map((p) => p.text).join("")).toBe(one.sentence);
      expect(parts.filter((p) => p.link).map((p) => p.screen)).toEqual(
        needed.map((n) => n.screen)
      );
      // The menu also marks areas this version doesn't set up yet.
      const marks = menuMarks(setup);
      expect(
        Object.fromEntries(
          Object.entries(marks).filter(([screen]) => screen in one.marks)
        )
      ).toEqual(one.marks);
      expect(Object.keys(one.marks).sort()).toEqual(
        Object.keys(marks)
          .filter((screen) =>
            [
              "weeks",
              "programs",
              "divisions",
              "groups",
              "timeBlocks",
              "activities"
            ].includes(screen)
          )
          .sort()
      );
    }
  );
});

describe("names loosened (c/importEngine looseKey)", () => {
  it.each(load("names.json").loose.map((one) => [one.name, one]))(
    "%s",
    (_name, one) => {
      expect(looseKey(one.from)).toBe(one.to);
    }
  );
});

describe("a term with no word of the camp's (c/terms standardWord and pluralOf)", () => {
  const t = buildTerms([]);
  it.each(load("terms.json").cases.map((one) => [one.term, one]))(
    "%s",
    (_term, one) => {
      expect([t.sFirst(one.term), t.pFirst(one.term)]).toEqual([
        one.singular,
        one.plural
      ]);
    }
  );
});

describe("a new location fits one group (c/newRows, NewRowExamples.json)", () => {
  it("the same as screens/setup/locations.ts NEW_GROUPS_THAT_FIT", () => {
    expect(newRow("Location")[FIELD.Location.GroupsThatFit]).toBe(1);
  });
});
