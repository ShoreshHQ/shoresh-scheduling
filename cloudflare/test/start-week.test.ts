/**
 * Starting a week from blank (screens/records/start.ts): the days, blocks, groups and rows
 * Salesforce's `BlankWeek` makes, its refusals in its words, and that a started week is one the
 * core builds. Nothing here ran Apex: each case says where it was drawn from.
 *
 * The rules cited are WEEK-1.1, WEEK-1.2, WEEK-2.1, WEEK-2.2, PROG-1.1, DIV-1.1, CORE-1.6 and
 * GEN-2.6.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { Answer } from "../../screens/records/failure.ts";
import {
  campWeek,
  change as changeShape,
  type CampWeek,
  type Day,
  type OpenedWeek
} from "../../screens/records/records.ts";
import { readAs } from "../../screens/records/shape.ts";
import {
  startWeek,
  type StartedWeek,
  type StartFrom
} from "../../screens/records/start.ts";
import { newActivity } from "../../screens/setup/new-rows.ts";
import {
  dateOf,
  timeOf,
  weekdayOf,
  type Weekday
} from "../../screens/setup/weekdays.ts";
import { weeksToFill } from "../../screens/setup/weeks.ts";
import type { SetupTerm, SetupWords } from "../../screens/setup/words.ts";
import { generated } from "./engine.ts";

const REPO = path.resolve(import.meta.dirname, "../..");
const tables = JSON.parse(
  readFileSync(path.join(REPO, "screens/setup/test/cases/words.json"), "utf8")
) as Record<string, Record<SetupTerm, [string, string, string, string]>>;

function wordsOf(table: string): SetupWords {
  const words = tables[table];
  assert.ok(words);
  const at =
    (i: 0 | 1 | 2 | 3) =>
    (term: SetupTerm): string =>
      words[term][i];
  return {
    s: at(0),
    p: at(1),
    sIn: at(2),
    pIn: at(3),
    aIn: () => assert.fail("none of these needs an article")
  };
}
const standard = wordsOf("standard");

const MF: Weekday[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

/** A camp of one program, Main, with what a camp needs to start a week, to be changed by a case. */
function camp(change: Partial<StartFrom> = {}): StartFrom {
  return {
    season: {
      id: "s1",
      name: "Summer 2026",
      startDate: "2026-06-29",
      endDate: "2026-08-07",
      numberedDays: false,
      shrinkShortWeek: false
    },
    weeks: [
      {
        id: "w1",
        name: "Week 1",
        startDate: "2026-06-29",
        endDate: "2026-07-03",
        sortOrder: 1
      }
    ],
    programs: [{ id: "p1", name: "Main", days: MF, sortOrder: 1 }],
    divisions: [
      { id: "d1", name: "Cubs", noDivision: false, sortOrder: 1, program: "p1" }
    ],
    groups: [
      {
        id: "g1",
        name: "Bunk 1",
        division: "d1",
        availability: "AllDay",
        sortOrder: 1
      }
    ],
    timeBlocks: [
      {
        id: "t1",
        name: "Period 1",
        startTime: "09:00",
        endTime: "09:45",
        partOfDay: "Morning",
        sortOrder: 1,
        program: "p1"
      }
    ],
    activities: [{ ...newActivity("Archery", 1), id: "a1" }],
    groupsAway: [],
    fixedActivities: [],
    recurringActivities: [],
    electiveSets: [],
    specialDays: [],
    ...change
  };
}

function days(answer: Answer<StartedWeek>): readonly Day[] {
  assert.ok("answer" in answer, JSON.stringify(answer));
  return answer.answer.days;
}

function says(answer: Answer<StartedWeek>): string {
  assert.ok("failure" in answer);
  assert.equal(answer.failure.kind, "refused");
  return "problem" in answer.failure ? answer.failure.problem.says : "";
}

describe("a week refused, in BlankWeek's words and order", () => {
  it("a program that isn't there (ProgramReads.programOf)", () => {
    assert.equal(
      says(startWeek(camp(), "nope", "w1", standard)),
      "That program was not found, or you do not have access to it."
    );
  });

  it("a week that isn't there, or is another season's (ManualBuildTest aWeekFromAnotherSeasonOrAProgramWithoutTimeBlocksIsRefused)", () => {
    assert.equal(
      says(startWeek(camp(), "p1", "other", standard)),
      "That week is not in Main's season."
    );
    assert.equal(
      says(startWeek(camp(), "p1", "other", wordsOf("camp"))),
      "That week is not in Main's Session."
    );
  });

  it("a program with no time blocks (ManualBuildTest, same test)", () => {
    const evenings = {
      programs: [{ id: "p1", name: "Evenings", days: MF, sortOrder: 1 }]
    };
    assert.equal(
      says(
        startWeek(camp({ ...evenings, timeBlocks: [] }), "p1", "w1", standard)
      ),
      "Add time blocks to Evenings first."
    );
    // Another program's blocks are not this program's.
    assert.equal(
      says(
        startWeek(
          camp({
            ...evenings,
            timeBlocks: camp().timeBlocks.map((block) => ({
              ...block,
              program: "p2"
            }))
          }),
          "p1",
          "w1",
          wordsOf("camp")
        )
      ),
      "Add Periods to Evenings first."
    );
  });

  it("a season with no activities (ManualBuildTest aSeasonWithNoActivitiesIsRefused)", () => {
    assert.equal(
      says(startWeek(camp({ activities: [] }), "p1", "w1", standard)),
      "Add activities first."
    );
  });

  it("no group at camp that week (BlankWeek.checkedGroups)", () => {
    assert.equal(
      says(startWeek(camp({ groups: [] }), "p1", "w1", standard)),
      "No groups of Main are at camp in Week 1."
    );
    assert.equal(
      says(
        startWeek(
          camp({ groupsAway: [{ week: "w1", group: "g1" }] }),
          "p1",
          "w1",
          wordsOf("camp")
        )
      ),
      "No Bunks of Main are at camp in Week 1."
    );
  });

  it("a week with none of the days the program runs (BlankWeek.runDays)", () => {
    const weekend = {
      weeks: [
        {
          id: "w1",
          name: "Week 1",
          startDate: "2026-07-04",
          endDate: "2026-07-05",
          sortOrder: 1
        }
      ]
    };
    assert.equal(
      says(startWeek(camp(weekend), "p1", "w1", standard)),
      "Main does not run on any day of Week 1."
    );
  });

  it("the first problem is the one said, in the order Start a blank week looks (ManualDrafts.startWith)", () => {
    const nothing = camp({ timeBlocks: [], activities: [], groups: [] });
    assert.equal(
      says(startWeek(nothing, "p1", "w1", standard)),
      "Add activities first."
    );
    assert.equal(
      says(
        startWeek(
          { ...nothing, activities: camp().activities },
          "p1",
          "w1",
          standard
        )
      ),
      "Add time blocks to Main first."
    );
    assert.equal(
      says(
        startWeek(
          {
            ...nothing,
            timeBlocks: camp().timeBlocks,
            activities: camp().activities
          },
          "p1",
          "w1",
          standard
        )
      ),
      "No groups of Main are at camp in Week 1."
    );
  });

  it("a group away in another week is at camp in this one", () => {
    assert.equal(
      days(
        startWeek(
          camp({ groupsAway: [{ week: "w2", group: "g1" }] }),
          "p1",
          "w1",
          standard
        )
      )[0]?.groups.length,
      1
    );
  });
});

describe("the order of a started day's blocks and groups (ProgramReads: SOQL's order)", () => {
  const block = (id: string, sortOrder: number | null) => ({
    id,
    name: id,
    startTime: "09:00",
    endTime: "09:45",
    partOfDay: "Morning" as const,
    sortOrder,
    program: "p1"
  });
  const division = (id: string, name: string, sortOrder: number | null) => ({
    id,
    name,
    noDivision: false,
    sortOrder,
    program: "p1"
  });
  const group = (
    id: string,
    name: string,
    d: string,
    sortOrder: number | null
  ) => ({
    id,
    name,
    division: d,
    availability: "AllDay" as const,
    sortOrder
  });

  it("blocks at the same start: no order first, then the order, then the id without regard to capitals, then exactly", () => {
    const given = [
      block("x", 2),
      block("TD", 1),
      block("X", 2),
      block("tc", 1),
      block("ta", 1),
      block("tb", null)
    ];
    // However they are given: the order is the data's, not the order they came in.
    for (const timeBlocks of [given, given.toReversed()]) {
      const [day] = days(startWeek(camp({ timeBlocks }), "p1", "w1", standard));
      assert.deepEqual(
        day?.blocks.map(({ id }) => id),
        ["tb", "ta", "tc", "TD", "X", "x"]
      );
    }
  });

  it("groups: by their division's order (none last) and name, then their own order (none last), name and id", () => {
    const divisions = [
      division("dN", "0 Any", null),
      division("d3", "Mid", 2),
      division("dA", "Zed", 1),
      division("dB", "alpha", 1)
    ];
    const given = [
      group("g5", "G5", "dN", 1),
      group("g4", "G4", "d3", 1),
      group("gnull", "0", "dA", null),
      group("g1", "b", "dA", 1),
      group("g3", "a", "dA", 1),
      group("g2", "A", "dA", 1),
      group("gb1", "gb1", "dB", 1)
    ];
    for (const groups of [given, given.toReversed()]) {
      for (const those of [divisions, divisions.toReversed()]) {
        const [day] = days(
          startWeek(camp({ divisions: those, groups }), "p1", "w1", standard)
        );
        assert.deepEqual(
          day?.groups.map(({ id }) => id),
          ["gb1", "g2", "g3", "g1", "gnull", "g4", "g5"]
        );
      }
    }
  });

  it("two names that differ only by capitals are equal: the id decides, whichever way they are given (ProgramReads.groupsOf: ORDER BY ... Name, Id)", () => {
    const given = [
      group("g1", "bunk a", "d1", null),
      group("g2", "Bunk A", "d1", null)
    ];
    for (const groups of [given, given.toReversed()]) {
      const [day] = days(startWeek(camp({ groups }), "p1", "w1", standard));
      assert.deepEqual(
        day?.groups.map(({ id }) => id),
        ["g1", "g2"]
      );
    }
  });

  it("two divisions whose names differ only by capitals are equal: their groups' own order decides, whichever way they are given (ORDER BY ... Name, Id)", () => {
    const divisions = [division("d1", "Div A", 1), division("d2", "div a", 1)];
    const given = [group("g1", "One", "d1", 2), group("g2", "Two", "d2", 1)];
    for (const groups of [given, given.toReversed()]) {
      for (const those of [divisions, divisions.toReversed()]) {
        const [day] = days(
          startWeek(camp({ divisions: those, groups }), "p1", "w1", standard)
        );
        assert.deepEqual(
          day?.groups.map(({ id }) => id),
          ["g2", "g1"]
        );
      }
    }
  });

  it("groups with everything else the same are ordered by id", () => {
    const from = camp({
      groups: [group("gb", "Same", "d1", 1), group("ga", "Same", "d1", 1)]
    });
    const [day] = days(startWeek(from, "p1", "w1", standard));
    assert.deepEqual(
      day?.groups.map(({ id }) => id),
      ["ga", "gb"]
    );
  });
});

describe("what is left out is refused, not left out unsaid", () => {
  const fixed = { program: "p1", timeBlock: "t1", weeksOff: [], days: null };
  const before: [string, Partial<StartFrom>, string][] = [
    [
      "a fixed activity",
      { fixedActivities: [fixed] },
      "Fixed activities would have to be placed in Main's week, which a new week can't do yet."
    ],
    [
      "a recurring activity",
      { recurringActivities: [fixed] },
      "Recurring activities would have to be placed in Main's week, which a new week can't do yet."
    ],
    [
      "an elective set",
      { electiveSets: [{ timeBlock: "t1", days: MF }] },
      "Elective sets would have to be placed in Main's week, which a new week can't do yet."
    ],
    [
      "a special day on this week",
      { specialDays: [{ week: "w1" }] },
      "Special days would have to be placed in Main's week, which a new week can't do yet."
    ],
    [
      "two kinds say both",
      { fixedActivities: [fixed], specialDays: [{ week: "w1" }] },
      "Fixed activities and special days would have to be placed in Main's week, which a new week can't do yet."
    ]
  ];
  for (const [what, change, sentence] of before) {
    it(`${what} stops the start (BlankWeek.runningIn)`, () => {
      assert.equal(
        says(startWeek(camp(change), "p1", "w1", standard)),
        sentence
      );
    });
  }

  it("says it in the camp's words", () => {
    assert.equal(
      says(
        startWeek(
          camp({ fixedActivities: [fixed] }),
          "p1",
          "w1",
          wordsOf("sessions")
        )
      ),
      "Fixed activities would have to be placed in Main's Session, which a new Session can't do yet."
    );
  });

  it("only what would be in this program's week stops it (BlankWeek.runningIn: this program, this week, at a time block)", () => {
    const fine: Partial<StartFrom>[] = [
      { fixedActivities: [{ ...fixed, program: "p2" }] },
      { recurringActivities: [{ ...fixed, program: "p2" }] },
      { fixedActivities: [{ ...fixed, weeksOff: ["w1"] }] },
      { recurringActivities: [{ ...fixed, weeksOff: ["w1"] }] },
      { fixedActivities: [{ ...fixed, timeBlock: null }] },
      { recurringActivities: [{ ...fixed, timeBlock: null }] },
      { electiveSets: [{ timeBlock: "t2", days: MF }] },
      { electiveSets: [{ timeBlock: null, days: MF }] },
      { electiveSets: [{ timeBlock: "t1", days: ["Saturday"] }] },
      { recurringActivities: [{ ...fixed, days: ["Saturday"] }] },
      { specialDays: [{ week: "w2" }] }
    ];
    for (const change of fine) {
      assert.ok(
        "answer" in startWeek(camp(change), "p1", "w1", standard),
        JSON.stringify(change)
      );
    }
    // Off another week, it is still there in this one.
    assert.ok(
      "failure" in
        startWeek(
          camp({ fixedActivities: [{ ...fixed, weeksOff: ["w2"] }] }),
          "p1",
          "w1",
          standard
        )
    );
  });

  it("Salesforce's own refusals come first, so setup can be mended in the order it says", () => {
    assert.equal(
      says(
        startWeek(
          camp({ fixedActivities: [fixed], activities: [] }),
          "p1",
          "w1",
          standard
        )
      ),
      "Add activities first."
    );
  });
});

describe("the days of a started week (WEEK-1.1, WEEK-1.2)", () => {
  function started(
    weeks: StartFrom["weeks"],
    programDays: Weekday[]
  ): string[] {
    const from = camp({
      weeks,
      programs: [{ id: "p1", name: "Main", days: programDays, sortOrder: 1 }]
    });
    return days(startWeek(from, "p1", "w1", standard)).map(({ date }) => date);
  }
  const week = (startDate: string, endDate: string): StartFrom["weeks"] => [
    { id: "w1", name: "Week 1", startDate, endDate, sortOrder: 1 }
  ];

  it("a Sunday to Thursday program starts on Sunday (WeekendDaysTest aSundayToThursdayProgramsBlankWeekStartsOnSunday)", () => {
    assert.deepEqual(
      started(week("2026-07-05", "2026-07-09"), [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday"
      ]),
      ["2026-07-05", "2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09"]
    );
  });

  it("a program that runs every day has seven days (WeekendDaysTest aProgramThatRunsEveryDayHasSevenDaysAndItsSaturdayItems)", () => {
    assert.equal(
      started(week("2026-07-04", "2026-07-10"), [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday"
      ]).length,
      7
    );
  });

  it("only the days it runs: a Monday to Friday program in a week that holds a weekend", () => {
    assert.deepEqual(started(week("2026-07-03", "2026-07-07"), MF), [
      "2026-07-03",
      "2026-07-06",
      "2026-07-07"
    ]);
  });

  it("a weekend-only program (WEEK-1.1)", () => {
    assert.deepEqual(
      started(week("2026-07-04", "2026-07-05"), ["Saturday", "Sunday"]),
      ["2026-07-04", "2026-07-05"]
    );
  });

  it("a week one day long", () => {
    assert.deepEqual(started(week("2026-07-08", "2026-07-08"), MF), [
      "2026-07-08"
    ]);
  });

  it("a leap day, a year end and the days the clocks change are each a day (WEEK-1.3)", () => {
    assert.deepEqual(started(week("2028-02-28", "2028-03-01"), MF), [
      "2028-02-28",
      "2028-02-29",
      "2028-03-01"
    ]);
    assert.deepEqual(started(week("2026-12-31", "2027-01-04"), MF), [
      "2026-12-31",
      "2027-01-01",
      "2027-01-04"
    ]);
    // 8 March 2026 (US) and 29 March 2026 (Europe) are Sundays; 1 and 25 October 2026 their end.
    assert.deepEqual(started(week("2026-03-06", "2026-03-10"), MF), [
      "2026-03-06",
      "2026-03-09",
      "2026-03-10"
    ]);
    assert.deepEqual(started(week("2026-10-30", "2026-11-03"), MF), [
      "2026-10-30",
      "2026-11-02",
      "2026-11-03"
    ]);
    assert.deepEqual(started(week("2100-02-26", "2100-03-01"), MF), [
      "2100-02-26",
      "2100-03-01"
    ]);
  });

  it("a season's weeks, filled and each started, hold every day the program runs once and only then (WEEK-2.1, WEEK-2.2)", () => {
    const seasons = JSON.parse(
      readFileSync(
        path.join(REPO, "screens/setup/test/cases/weeks.json"),
        "utf8"
      )
    ) as {
      cases: {
        name: string;
        startDate: string;
        endDate: string;
        days: Weekday[];
      }[];
    };
    for (const one of seasons.cases) {
      const season = {
        ...camp().season,
        startDate: one.startDate,
        endDate: one.endDate
      };
      const filled = weeksToFill(season, [], [{ days: one.days }], standard);
      const weeks = "weeks" in filled ? filled.weeks : [];
      const from = camp({
        season,
        programs: [{ id: "p1", name: "Main", days: one.days, sortOrder: 1 }],
        weeks: weeks.map((each, i) => ({ ...each, id: `w${String(i)}` }))
      });
      const got = weeks.flatMap((_, i) =>
        days(startWeek(from, "p1", `w${String(i)}`, standard)).map(
          ({ date }) => date
        )
      );
      const wanted: string[] = [];
      for (
        let time = timeOf(one.startDate);
        time <= timeOf(one.endDate);
        time += 86_400_000
      ) {
        if (one.days.includes(weekdayOf(dateOf(time)))) {
          wanted.push(dateOf(time));
        }
      }
      assert.deepEqual(got, wanted, one.name);
    }
  });
});

describe("what a started day holds (BlankWeek, BlankDay)", () => {
  const from = camp({
    divisions: [
      {
        id: "d1",
        name: "Cubs",
        noDivision: false,
        sortOrder: 2,
        program: "p1"
      },
      {
        id: "d2",
        name: "Juniors",
        noDivision: false,
        sortOrder: 1,
        program: "p1"
      },
      {
        id: "h1",
        name: "Tent 2",
        noDivision: true,
        sortOrder: null,
        program: "p1"
      },
      {
        id: "h2",
        name: "Tent 1",
        noDivision: true,
        sortOrder: null,
        program: "p1"
      },
      {
        id: "x",
        name: "Other program",
        noDivision: false,
        sortOrder: 1,
        program: "p2"
      }
    ],
    groups: [
      {
        id: "g1",
        name: "Zed",
        division: "d1",
        availability: "AllDay",
        sortOrder: 1
      },
      {
        id: "g2",
        name: "Ant",
        division: "d1",
        availability: "AllDay",
        sortOrder: 1
      },
      {
        id: "g3",
        name: "Tent 2",
        division: "h1",
        availability: "MorningOnly",
        sortOrder: null
      },
      {
        id: "g4",
        name: "Tent 1",
        division: "h2",
        availability: "AllDay",
        sortOrder: null
      },
      {
        id: "g5",
        name: "Alpha",
        division: "d2",
        availability: "AllDay",
        sortOrder: 5
      },
      {
        id: "g6",
        name: "Zulu",
        division: "d2",
        availability: "AllDay",
        sortOrder: 2
      },
      {
        id: "gx",
        name: "Elsewhere",
        division: "x",
        availability: "AllDay",
        sortOrder: 1
      }
    ],
    timeBlocks: [
      {
        id: "tc",
        name: "Late",
        startTime: "14:00",
        endTime: "14:45",
        partOfDay: "Afternoon",
        sortOrder: 1,
        program: "p1"
      },
      {
        id: "ta",
        name: "Early",
        startTime: "09:00",
        endTime: "09:45",
        partOfDay: "Morning",
        sortOrder: 2,
        program: "p1"
      },
      {
        id: "tb",
        name: "Mid",
        startTime: "09:00",
        endTime: "09:30",
        partOfDay: "Morning",
        sortOrder: 1,
        program: "p1"
      },
      {
        id: "tx",
        name: "Other",
        startTime: "08:00",
        endTime: "08:30",
        partOfDay: "Morning",
        sortOrder: 1,
        program: "p2"
      }
    ]
  });
  const [first] = days(startWeek(from, "p1", "w1", standard));
  assert.ok(first);

  it("has the program's blocks by start, then order (ProgramReads.blocksOf)", () => {
    assert.deepEqual(
      first.blocks.map(({ id }) => id),
      ["tb", "ta", "tc"]
    );
    assert.deepEqual(first.blocks[0], {
      id: "tb",
      name: "Mid",
      startTime: "09:00",
      endTime: "09:30"
    });
  });

  it("has the program's groups by division order then name, then their own order and name (ProgramReads.groupsOf)", () => {
    // Juniors (1): Zulu (2), Alpha (5): their own order, not their names; Cubs (2): Ant, Zed (one order: by name); then the holding
    // records, no order, by name: Tent 1, Tent 2.
    assert.deepEqual(
      first.groups.map(({ name }) => name),
      ["Zulu", "Alpha", "Ant", "Zed", "Tent 1", "Tent 2"]
    );
  });

  it("is blank: no item, no lock, every cell Open", () => {
    assert.deepEqual(first.items, []);
    assert.deepEqual(first.locks, []);
    assert.deepEqual(first.rows, Array<string>(6).fill(",,"));
  });

  it("a group away this week is left out, in that week only (ProgramReads.groupsAtCamp)", () => {
    const away = camp({
      ...from,
      groupsAway: [{ week: "w1", group: "g4" }]
    });
    assert.deepEqual(
      days(startWeek(away, "p1", "w1", standard))[0]?.groups.map(
        ({ id }) => id
      ),
      ["g6", "g5", "g2", "g1", "g3"]
    );
  });

  it("is the same whatever order setup was read in (same inputs, same output)", () => {
    const shuffled: StartFrom = {
      ...from,
      groups: from.groups.toReversed(),
      timeBlocks: from.timeBlocks.toReversed(),
      divisions: from.divisions.toReversed()
    };
    assert.deepEqual(
      startWeek(shuffled, "p1", "w1", standard),
      startWeek(from, "p1", "w1", standard)
    );
  });

  it("is a day the doorway reads (the shape records hold)", () => {
    const whole = readAs(
      campWeek,
      campWeekOf(from, days(startWeek(from, "p1", "w1", standard)))
    );
    assert.ok("answer" in whole, JSON.stringify(whole));
  });
});

describe("only the days an item is ticked for count (BlankWeek.runningIn, runDays)", () => {
  const wedToFri = [
    {
      id: "w1",
      name: "Week 1",
      startDate: "2026-07-01",
      endDate: "2026-07-03",
      sortOrder: 1
    }
  ];
  const recurring = (days: Weekday[]) => ({
    program: "p1",
    timeBlock: "t1",
    weeksOff: [],
    days
  });

  it("a Monday-only recurring activity does not stop a Wednesday to Friday week", () => {
    const from = camp({
      weeks: wedToFri,
      recurringActivities: [recurring(["Monday"])]
    });
    assert.ok("answer" in startWeek(from, "p1", "w1", standard));
  });

  it("one ticked for a day of the week does", () => {
    const from = camp({
      weeks: wedToFri,
      recurringActivities: [recurring(["Monday", "Friday"])]
    });
    assert.ok("failure" in startWeek(from, "p1", "w1", standard));
  });

  it("an elective set meets on its ticked days only", () => {
    const monday = camp({
      weeks: wedToFri,
      electiveSets: [{ timeBlock: "t1", days: ["Monday"] }]
    });
    assert.ok("answer" in startWeek(monday, "p1", "w1", standard));
    const wednesday = camp({
      weeks: wedToFri,
      electiveSets: [{ timeBlock: "t1", days: ["Wednesday"] }]
    });
    assert.ok("failure" in startWeek(wednesday, "p1", "w1", standard));
  });

  it("a fixed activity runs on the program's days, so any day of the week", () => {
    const from = camp({
      weeks: wedToFri,
      fixedActivities: [{ ...recurring(["Monday"]), days: null }]
    });
    assert.ok("failure" in startWeek(from, "p1", "w1", standard));
  });

  it("an elective set at another program's time block does not stop it, one at this program's does", () => {
    const block = (id: string, program: string) => ({
      id,
      name: id,
      startTime: "10:00",
      endTime: "10:45",
      partOfDay: "Morning" as const,
      sortOrder: 2,
      program
    });
    const [first] = camp().timeBlocks;
    assert.ok(first);
    const timeBlocks = [first, block("t2", "p2"), block("t3", "p1")];
    const at = (timeBlock: string): StartFrom =>
      camp({ timeBlocks, electiveSets: [{ timeBlock, days: MF }] });
    assert.ok("answer" in startWeek(at("t2"), "p1", "w1", standard));
    assert.ok("failure" in startWeek(at("t3"), "p1", "w1", standard));
    assert.ok("failure" in startWeek(at("t1"), "p1", "w1", standard));
  });

  it("a day the program does not run in the week is not counted, for a set or a recurring activity", () => {
    // Monday to Sunday: the program runs Monday to Friday, so Saturday and Sunday are no days of it.
    const weekend = [
      {
        id: "w1",
        name: "Week 1",
        startDate: "2026-06-29",
        endDate: "2026-07-05",
        sortOrder: 1
      }
    ];
    const set = (days: Weekday[]): Partial<StartFrom> => ({
      weeks: weekend,
      electiveSets: [{ timeBlock: "t1", days }]
    });
    assert.ok(
      "answer" in startWeek(camp(set(["Saturday"])), "p1", "w1", standard)
    );
    assert.ok(
      "answer" in
        startWeek(camp(set(["Saturday", "Sunday"])), "p1", "w1", standard)
    );
    assert.ok(
      "failure" in
        startWeek(camp(set(["Saturday", "Friday"])), "p1", "w1", standard)
    );
    const recurring = (days: Weekday[]): Partial<StartFrom> => ({
      weeks: weekend,
      recurringActivities: [
        { program: "p1", timeBlock: "t1", weeksOff: [], days }
      ]
    });
    assert.ok(
      "answer" in startWeek(camp(recurring(["Sunday"])), "p1", "w1", standard)
    );
    assert.ok(
      "failure" in startWeek(camp(recurring(["Monday"])), "p1", "w1", standard)
    );
  });

  it("each kind is said in the camp's own word for it", () => {
    const own = wordsOf("setwords");
    const base = { program: "p1", timeBlock: "t1", weeksOff: [], days: null };
    const say = (change: Partial<StartFrom>): string =>
      says(startWeek(camp(change), "p1", "w1", own));
    assert.match(say({ fixedActivities: [base] }), /^Standings would/);
    assert.match(say({ recurringActivities: [base] }), /^Dailies would/);
    assert.match(
      say({ electiveSets: [{ timeBlock: "t1", days: MF }] }),
      /^Choices would/
    );
    assert.match(say({ specialDays: [{ week: "w1" }] }), /^Event days would/);
  });
});

describe("how long a week can be (records.ts MOST_DAYS)", () => {
  /** A program that runs every day, and a week of this many days. */
  function longWeek(count: number): StartFrom {
    return camp({
      programs: [
        {
          id: "p1",
          name: "Main",
          days: [
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
            "Sunday"
          ],
          sortOrder: 1
        }
      ],
      weeks: [
        {
          id: "w1",
          name: "Week 1",
          startDate: "2026-01-01",
          endDate: dateOf(timeOf("2026-01-01") + (count - 1) * 86_400_000),
          sortOrder: 1
        }
      ]
    });
  }

  for (const count of [31, 32, 40, 366]) {
    it(`a week of ${String(count)} running days is started, and the records open it`, () => {
      const from = longWeek(count);
      const started = days(startWeek(from, "p1", "w1", standard));
      assert.equal(started.length, count);
      const opened = readAs(campWeek, campWeekOf(from, started));
      assert.ok("answer" in opened, JSON.stringify(opened).slice(0, 300));
    });
  }

  it("the core builds a week of forty days", () => {
    const from = longWeek(40);
    const week = campWeekOf(from, days(startWeek(from, "p1", "w1", standard)));
    const made = generated({ ...week, seen: "1" }, 1);
    assert.equal(made.days.length, 40);
  });

  it("more than a year's days is refused in plain words", () => {
    assert.equal(
      says(startWeek(longWeek(367), "p1", "w1", standard)),
      "Week 1 has 367 days Main runs on, and a week holds at most 366."
    );
  });
});

describe("the order of a started day, where the sort has to choose (ProgramReads)", () => {
  const block = (
    id: string,
    startTime: string,
    sortOrder: number | null
  ): StartFrom["timeBlocks"][number] => ({
    id,
    name: id,
    startTime,
    endTime: "23:00",
    partOfDay: "Morning",
    sortOrder,
    program: "p1"
  });
  const group = (
    id: string,
    name: string,
    division: string,
    sortOrder: number | null
  ): StartFrom["groups"][number] => ({
    id,
    name,
    division,
    availability: "AllDay",
    sortOrder
  });
  const division = (
    id: string,
    name: string,
    sortOrder: number | null
  ): StartFrom["divisions"][number] => ({
    id,
    name,
    noDivision: false,
    sortOrder,
    program: "p1"
  });
  const firstDay = (from: StartFrom): Day => {
    const [one] = days(startWeek(from, "p1", "w1", standard));
    assert.ok(one);
    return one;
  };

  it("blocks starting together: one with no order comes before one with an order (SOQL, nulls first)", () => {
    const from = camp({
      timeBlocks: [
        block("ordered", "09:00", 1),
        block("unordered", "09:00", null)
      ]
    });
    assert.deepEqual(
      firstDay(from).blocks.map(({ id }) => id),
      ["unordered", "ordered"]
    );
  });

  it("blocks starting together are in their order, then by id", () => {
    const from = camp({
      timeBlocks: [
        block("c", "09:00", 2),
        block("b", "09:00", 1),
        block("a", "09:00", 1)
      ]
    });
    assert.deepEqual(
      firstDay(from).blocks.map(({ id }) => id),
      ["a", "b", "c"]
    );
  });

  it("names are in order without regard to capitals", () => {
    const from = camp({
      groups: [
        group("g1", "Banana", "d1", 1),
        group("g2", "apple", "d1", 1),
        group("g3", "Cherry", "d1", 1)
      ]
    });
    assert.deepEqual(
      firstDay(from).groups.map(({ name }) => name),
      ["apple", "Banana", "Cherry"]
    );
  });

  it("groups with one order and name come by id", () => {
    const from = camp({
      groups: [group("g2", "Same", "d1", 1), group("g1", "Same", "d1", 1)]
    });
    assert.deepEqual(
      firstDay(from).groups.map(({ id }) => id),
      ["g1", "g2"]
    );
  });

  it("divisions of one order: the division's name decides, before the group's", () => {
    const from = camp({
      divisions: [division("dz", "Zebra", 1), division("da", "Alpha", 1)],
      groups: [group("g1", "A", "dz", 1), group("g2", "B", "da", 1)]
    });
    assert.deepEqual(
      firstDay(from).groups.map(({ id }) => id),
      ["g2", "g1"]
    );
  });

  it("divisions with no order come after those with one, whatever their names", () => {
    const from = camp({
      divisions: [division("da", "Alpha", null), division("dz", "Zebra", 5)],
      groups: [group("g1", "A", "da", 1), group("g2", "B", "dz", 1)]
    });
    assert.deepEqual(
      firstDay(from).groups.map(({ id }) => id),
      ["g2", "g1"]
    );
  });

  it("groups with no order come after those with one", () => {
    const from = camp({
      groups: [group("g1", "A", "d1", null), group("g2", "B", "d1", 3)]
    });
    assert.deepEqual(
      firstDay(from).groups.map(({ id }) => id),
      ["g2", "g1"]
    );
  });
});

/** The week records hold for a started week: setup in Shoresh's own records, and the days. */
function campWeekOf(from: StartFrom, started: readonly Day[]): CampWeek {
  const program = from.programs[0];
  const week = from.weeks[0];
  assert.ok(program && week);
  const mine = from.divisions.filter(({ program: of }) => of === program.id);
  return {
    season: from.season,
    program: { id: program.id, name: program.name, days: [...program.days] },
    week: {
      id: week.id,
      name: week.name,
      startDate: week.startDate,
      endDate: week.endDate
    },
    campWords: [],
    divisions: mine.map(({ id, name, noDivision, sortOrder }) => ({
      id,
      name,
      noDivision,
      sortOrder
    })),
    groups: from.groups.filter(({ division }) =>
      mine.some(({ id }) => id === division)
    ),
    timeBlocks: from.timeBlocks
      .filter(({ program: of }) => of === program.id)
      .map(({ id, name, startTime, endTime, partOfDay, sortOrder }) => ({
        id,
        name,
        startTime,
        endTime,
        partOfDay,
        sortOrder
      })),
    locations: [],
    activities: [...from.activities],
    eligibilities: [],
    offTimes: [],
    staffMembers: [],
    leaders: [],
    fixedActivities: [],
    recurringActivities: [],
    electiveSets: [],
    offerings: [],
    weekExceptions: [],
    schedule: { option: null, days: [...started], notes: null }
  };
}

describe("a started week is one the core builds", () => {
  /** What a browser does with a started week: opens it, builds it, and makes its save. */
  function built(from: StartFrom): {
    week: CampWeek;
    days: readonly Day[];
    saved: ReturnType<typeof generated>;
  } {
    const started = days(startWeek(from, "p1", "w1", standard));
    const week = campWeekOf(from, started);
    const opened: OpenedWeek = { ...week, seen: "1" };
    return { week, days: started, saved: generated(opened, 1) };
  }

  /** Every cell a build places, by day, group and block, and whether the whole save is sound. */
  function cellsOf(
    from: StartFrom
  ): { group: string; block: string; item: string; date: string }[] {
    const { days: started, saved } = built(from);
    assert.equal(saved.days.length, started.length);
    return saved.days.flatMap((day, d) => {
      const base = started[d];
      assert.ok(base);
      assert.equal(day.date, base.date);
      assert.equal(day.rows.length, base.groups.length);
      return day.rows.flatMap((row, g) =>
        row.split(",").flatMap((cell, b) => {
          assert.equal(row.split(",").length, base.blocks.length);
          if (cell === "" || cell === "^") {
            return [];
          }
          const item = day.items[Number(cell) - 1];
          assert.ok(item, `${day.date} row ${String(g)} cell ${cell}`);
          assert.equal(item.kind, "A");
          assert.ok(
            from.activities.some(({ id }) => id === item.id),
            JSON.stringify(item)
          );
          return [
            {
              date: day.date,
              group: base.groups[g]?.id ?? "",
              block: base.blocks[b]?.id ?? "",
              item: item.name
            }
          ];
        })
      );
    });
  }

  it("a tiny camp: 1 group, 1 time block, 1 activity, every day of the week", () => {
    const cells = cellsOf(camp());
    // Only one thing can go anywhere, and the core leaves no cell Open that something fits (so
    // the activity is in every day's one cell, past its once a week).
    assert.deepEqual(
      cells.map(({ group, block, item }) => [group, block, item]),
      Array.from({ length: 5 }, () => ["g1", "t1", "Archery"])
    );
    const { saved } = built(camp());
    // The save the browser would send is one the doorway reads.
    assert.ok("answer" in readAs(changeShape, saved), "the save is a change");
  });

  it("a small camp: groups in a division and in none, three blocks, four activities, Sunday to Thursday", () => {
    const from = small();
    const cells = cellsOf(from);
    assert.ok(cells.length >= 8, `${String(cells.length)} cells placed`);
    // GEN-2.6: a group not at camp in a block (Tent 2 is morning only) is never given a cell there.
    assert.ok(
      cells
        .filter(({ group }) => group === "g3")
        .every(({ block }) => block !== "t3"),
      "Tent 2 was given an afternoon cell"
    );
    // Each cell is on a day the program runs, and none twice in one cell.
    assert.equal(
      new Set(cells.map((c) => `${c.date}|${c.group}|${c.block}`)).size,
      cells.length
    );
    // Same inputs, same output.
    assert.deepEqual(cellsOf(small()), cells);
  });

  it("the core reads the days as started, with the group away left out", () => {
    const from = small();
    const away = { ...from, groupsAway: [{ week: "w1", group: "g2" }] };
    const { days: started } = built(away);
    assert.ok(
      started.every(({ groups }) => groups.every(({ id }) => id !== "g2"))
    );
    assert.ok(cellsOf(away).every(({ group }) => group !== "g2"));
  });
});

/** A small camp, Sunday to Thursday: three groups (one in a division, one in none, one morning only). */
function small(): StartFrom {
  const sunToThu: Weekday[] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday"
  ];
  return camp({
    weeks: [
      {
        id: "w1",
        name: "Week 1",
        startDate: "2026-07-05",
        endDate: "2026-07-09",
        sortOrder: 1
      }
    ],
    programs: [{ id: "p1", name: "Main", days: sunToThu, sortOrder: 1 }],
    divisions: [
      {
        id: "d1",
        name: "Cubs",
        noDivision: false,
        sortOrder: 1,
        program: "p1"
      },
      {
        id: "h1",
        name: "Tent 1",
        noDivision: true,
        sortOrder: null,
        program: "p1"
      },
      {
        id: "h2",
        name: "Tent 2",
        noDivision: true,
        sortOrder: null,
        program: "p1"
      }
    ],
    groups: [
      {
        id: "g1",
        name: "Bunk 1",
        division: "d1",
        availability: "AllDay",
        sortOrder: 1
      },
      {
        id: "g2",
        name: "Tent 1",
        division: "h1",
        availability: "AllDay",
        sortOrder: null
      },
      {
        id: "g3",
        name: "Tent 2",
        division: "h2",
        availability: "MorningOnly",
        sortOrder: null
      }
    ],
    timeBlocks: [
      {
        id: "t1",
        name: "Period 1",
        startTime: "09:00",
        endTime: "09:45",
        partOfDay: "Morning",
        sortOrder: 1,
        program: "p1"
      },
      {
        id: "t2",
        name: "Period 2",
        startTime: "10:00",
        endTime: "10:45",
        partOfDay: "Morning",
        sortOrder: 2,
        program: "p1"
      },
      {
        id: "t3",
        name: "Period 3",
        startTime: "14:00",
        endTime: "14:45",
        partOfDay: "Afternoon",
        sortOrder: 3,
        program: "p1"
      }
    ],
    activities: [
      {
        ...newActivity("Archery", 1),
        id: "a1",
        timesPerWeekMin: 2,
        timesPerWeekMax: 3
      },
      {
        ...newActivity("Swim", 2),
        id: "a2",
        timesPerWeekMin: 1,
        timesPerWeekMax: 2
      },
      {
        ...newActivity("Art", 3),
        id: "a3",
        timesPerWeekMin: 2,
        timesPerWeekMax: 4
      },
      {
        ...newActivity("Games", 4),
        id: "a4",
        timesPerWeekMin: 0,
        noWeeklyMax: true
      }
    ]
  });
}
