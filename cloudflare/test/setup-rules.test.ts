/**
 * Setup's rules in TypeScript (screens/setup), held to today's:
 * - the cases in screens/setup/test/cases/*.json are also run, by Jest, against today's
 *   JavaScript (force-app/main/default/lwc/setupRules/__tests__/setupCases.test.js), so the two
 *   say the same where both exist;
 * - `apex-recorded.json` is what only Salesforce holds, drawn from its tests and rules, each case
 *   citing where. Nothing here ran Apex;
 * - the rest are tests from the protocol rules themselves: WEEK-1.1 to 1.3, WEEK-2.1, WEEK-2.2,
 *   PROG-1.2 to 1.4, CORE-1.6 and DIV-1.1.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { campDays } from "../../screens/records/generate.ts";
import { newActivity, nextSortOrder } from "../../screens/setup/new-rows.ts";
import { activityRefusals } from "../../screens/setup/activities.ts";
import {
  divisionForNewGroup,
  emptyHolders,
  groupDivisionName,
  holdsNoDivision,
  identityDivision,
  NEW_GROUP_AVAILABILITY,
  realDivisions
} from "../../screens/setup/groups.ts";
import { looseName, named, sameNameIds } from "../../screens/setup/names.ts";
import {
  menuMarks,
  stillNeeded,
  stillNeededSentence,
  type SentencePart
} from "../../screens/setup/needed.ts";
import {
  addWaitsForADay,
  daysRefusal,
  newProgramDays,
  newProgramSortOrder
} from "../../screens/setup/program.ts";
import {
  seasonRefusals,
  seasonSaveRefusal
} from "../../screens/setup/season.ts";
import type { Setup } from "../../screens/setup/setup.ts";
import {
  clock12,
  minutesOf,
  nameAfterTimesChange,
  newTimeBlock,
  partOfDay,
  rangeLabel,
  timeBlockRefusal,
  type TimeBlockTyped
} from "../../screens/setup/time-blocks.ts";
import {
  campFirstDay,
  firstDayOf,
  programDays,
  WEEKDAYS,
  weekdayOf,
  type Weekday
} from "../../screens/setup/weekdays.ts";
import {
  weekRefusal,
  weekWaitsForAName,
  weeksOf,
  weeksToFill
} from "../../screens/setup/weeks.ts";
import type { SetupTerm, SetupWords } from "../../screens/setup/words.ts";

const REPO = path.resolve(import.meta.dirname, "../..");

function cases<T>(file: string, key: string): T[] {
  const read = JSON.parse(
    readFileSync(path.join(REPO, "screens/setup/test/cases", file), "utf8")
  ) as Record<string, T[]>;
  return read[key] ?? [];
}

const wordTables = JSON.parse(
  readFileSync(path.join(REPO, "screens/setup/test/cases/words.json"), "utf8")
) as Record<string, Record<SetupTerm, [string, string, string, string]>>;

function wordsOf(table: string): SetupWords {
  const words = wordTables[table];
  assert.ok(words, `no words ${table}`);
  const at =
    (i: 0 | 1 | 2 | 3) =>
    (term: SetupTerm): string =>
      words[term][i];
  return {
    s: at(0),
    p: at(1),
    sFirst: at(0),
    pFirst: at(1),
    sIn: at(2),
    pIn: at(3),
    aIn: () => assert.fail("none of these needs an article")
  };
}

describe("weeks filled from a season's dates (WEEK-2.1, WEEK-2.2, WEEK-1.2)", () => {
  interface WeeksCase {
    name: string;
    startDate: string;
    endDate: string;
    days: Weekday[];
    weeks: { start: string; end: string }[];
    cite: string;
  }
  for (const one of cases<WeeksCase>("weeks.json", "cases")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        weeksOf(one.startDate, one.endDate, one.days),
        one.weeks
      );
      const filled = weeksToFill(
        {
          id: "s",
          name: "S",
          startDate: one.startDate,
          endDate: one.endDate,
          numberedDays: false,
          shrinkShortWeek: false
        },
        [],
        [{ days: one.days }],
        wordsOf("standard")
      );
      if (one.weeks.length === 0) {
        assert.ok("refused" in filled);
      } else {
        assert.deepEqual(
          "weeks" in filled ? filled.weeks : null,
          one.weeks.map(({ start, end }, i) => ({
            name: `Week ${String(i + 1)}`,
            startDate: start,
            endDate: end,
            sortOrder: i + 1
          }))
        );
      }
    });
  }

  it("every day of every week lands in exactly one week, and only on a day the camp runs", () => {
    // 127 sets of days, each starting on each day of the week, over 20 days: an independent count.
    for (let mask = 1; mask < 128; mask++) {
      const days = WEEKDAYS.filter((_, i) => (mask & (1 << i)) !== 0);
      for (let from = 0; from < 7; from++) {
        const start = new Date(Date.UTC(2026, 11, 28 + from));
        const startText = start.toISOString().slice(0, 10);
        const end = new Date(Date.UTC(2027, 0, 16 + from))
          .toISOString()
          .slice(0, 10);
        const weeks = weeksOf(startText, end, days);
        const covered: string[] = [];
        for (const week of weeks) {
          assert.ok(week.start <= week.end);
          assert.ok(days.includes(weekdayOf(week.start)));
          assert.ok(days.includes(weekdayOf(week.end)));
          // A week is under seven days long: it holds each of its days once.
          const length =
            (Date.parse(week.end) - Date.parse(week.start)) / 86_400_000;
          assert.ok(length < 7, `${week.start} to ${week.end}`);
          for (
            let t = Date.parse(week.start);
            t <= Date.parse(week.end);
            t += 86_400_000
          ) {
            const date = new Date(t).toISOString().slice(0, 10);
            if (days.includes(weekdayOf(date))) {
              covered.push(date);
            }
          }
        }
        const wanted: string[] = [];
        for (
          let t = Date.parse(startText);
          t <= Date.parse(end);
          t += 86_400_000
        ) {
          const date = new Date(t).toISOString().slice(0, 10);
          if (days.includes(weekdayOf(date))) {
            wanted.push(date);
          }
        }
        assert.deepEqual(covered, wanted, `${days.join()} from ${startText}`);
      }
    }
  });

  it("the camp's first day agrees with the one Generate is told (WEEK-1.2), for every set of days", () => {
    for (let mask = 1; mask < 128; mask++) {
      const days = WEEKDAYS.filter((_, i) => (mask & (1 << i)) !== 0);
      for (const start of [
        "2026-07-06",
        "2026-07-08",
        "2026-07-11",
        "2028-02-29"
      ]) {
        assert.deepEqual(
          { count: days.length, first: campFirstDay([{ days }], start) },
          campDays(days, start),
          `${days.join()} from ${start}`
        );
      }
    }
    // No days set is Monday to Friday, in both.
    assert.deepEqual(
      { count: 5, first: campFirstDay([], "2026-07-08") },
      campDays([], "2026-07-08")
    );
  });

  it("the first day of the week is the first after the longest run off (WEEK-1.2)", () => {
    const sunToThu = WEEKDAYS.filter(
      (day) => !["Friday", "Saturday"].includes(day)
    );
    assert.equal(firstDayOf(sunToThu, 0), 6);
    assert.equal(firstDayOf(WEEKDAYS.slice(0, 5), 3), 0);
    assert.equal(firstDayOf(["Saturday", "Sunday"], 0), 5);
    assert.equal(firstDayOf(WEEKDAYS, 3), 3);
    assert.equal(firstDayOf([], 2), 2);
  });

  it("a program may run on any day, a weekend alone included (WEEK-1.1)", () => {
    assert.deepEqual(programDays([{ days: ["Sunday", "Saturday"] }]), [
      "Saturday",
      "Sunday"
    ]);
  });
});

describe("a season's weeks, as filled, refused or added by hand", () => {
  interface FillCase {
    name: string;
    season: { startDate: string; endDate: string };
    weeks: number;
    days: Weekday[][];
    words: string;
    refused?: string;
    weeks_made?: unknown[];
    cite: string;
  }
  for (const one of cases<FillCase>("apex-recorded.json", "fill")) {
    it(`${one.name} (${one.cite})`, () => {
      const existing = Array.from({ length: one.weeks }, (_, i) => ({
        id: `w${String(i)}`,
        name: "Week",
        startDate: "2026-01-01",
        endDate: "2026-01-02",
        sortOrder: i + 1
      }));
      const answer = weeksToFill(
        {
          id: "s",
          name: "S",
          ...one.season,
          numberedDays: false,
          shrinkShortWeek: false
        },
        existing,
        one.days.map((days) => ({ days })),
        wordsOf(one.words)
      );
      assert.deepEqual(
        answer,
        one.refused === undefined
          ? { weeks: one.weeks_made }
          : { refused: one.refused }
      );
    });
  }

  interface WeekCase {
    name: string;
    typed: { name: string; startDate: string; endDate: string };
    others: { name: string; startDate: string }[];
    words: string;
    savedName?: string;
    says: string | null;
    waits?: boolean;
    cite: string;
  }
  for (const one of cases<WeekCase>("apex-recorded.json", "weeks")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(
        weekRefusal(one.typed, one.others, wordsOf(one.words), one.savedName),
        one.says
      );
    });
  }

  it("a week with no name waits for one, as the table does", () => {
    assert.equal(weekWaitsForAName(""), true);
    assert.equal(weekWaitsForAName("  "), true);
    assert.equal(weekWaitsForAName("Week 1"), false);
    for (const one of cases<WeekCase>("apex-recorded.json", "weeks")) {
      assert.equal(
        weekWaitsForAName(one.typed.name) && one.savedName === undefined,
        one.waits ?? false,
        one.name
      );
    }
  });

  it("a refusal that names the row, once (ScreenErrors.withName)", () => {
    assert.equal(
      named("Art", "Must be 1 or more."),
      '"Art": Must be 1 or more.'
    );
    assert.equal(named("", "Must be 1 or more."), "Must be 1 or more.");
    assert.equal(named("Art", '"Art" is taken.'), '"Art" is taken.');
  });
});

describe("a season as typed (WEEK-1.3, WEEK-1.8)", () => {
  interface SeasonCase {
    name: string;
    typed: { name: string; startDate: string; endDate: string };
    others: string[];
    words: string;
    refusals: unknown[];
    cite: string;
  }
  for (const one of cases<SeasonCase>("apex-recorded.json", "seasons")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        seasonRefusals(one.typed, one.others, wordsOf(one.words)),
        one.refusals
      );
    });
  }

  it("a refused rename of a season, past the box, is named by the saved name", () => {
    const typed = {
      name: "Summer 2027",
      startDate: "2026-06-29",
      endDate: "2026-06-28"
    };
    assert.deepEqual(
      seasonRefusals(typed, [], wordsOf("standard"), "Summer 2026"),
      [
        {
          field: "endDate",
          says: '"Summer 2026": Last day is before First day.'
        }
      ]
    );
    assert.deepEqual(seasonRefusals(typed, [], wordsOf("standard")), [
      { field: "endDate", says: '"Summer 2027": Last day is before First day.' }
    ]);
  });

  interface SaveCase {
    name: string;
    typed: { name: string; startDate: string; endDate: string };
    others: string[];
    words: string;
    savedName?: string;
    refusal: unknown;
    cite: string;
  }
  for (const one of cases<SaveCase>("apex-recorded.json", "seasonSaves")) {
    it(`what Salesforce says: ${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        seasonSaveRefusal(
          one.typed,
          one.others,
          wordsOf(one.words),
          one.savedName
        ),
        one.refusal
      );
    });
  }
});

describe("a program's days (WEEK-1.1, PROG-1.2, PROG-1.3)", () => {
  interface DaysCase {
    name: string;
    others: Weekday[][];
    days: Weekday[];
    cite: string;
  }
  for (const one of cases<DaysCase>("programs.json", "cases")) {
    it(`a new program: ${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        newProgramDays(one.others.map((days) => ({ days }))),
        one.days
      );
    });
  }

  interface RefusalCase {
    name: string;
    days: Weekday[];
    programName?: string;
    savedName?: string;
    says: string | null;
    waits: boolean;
    cite: string;
  }
  for (const one of cases<RefusalCase>("apex-recorded.json", "programs")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(
        daysRefusal(one.days, one.programName, one.savedName),
        one.says
      );
      assert.equal(addWaitsForADay(one.days), one.waits);
    });
  }

  it("a new program is last in order: one more than how many there are", () => {
    assert.equal(newProgramSortOrder(0), 1);
    assert.equal(newProgramSortOrder(3), 4);
  });
});

describe("what a new row starts with", () => {
  const examples = JSON.parse(
    readFileSync(
      path.join(
        REPO,
        "force-app/main/default/staticresources/NewRowExamples.json"
      ),
      "utf8"
    )
  ) as {
    rows: { kind: string; fields: Record<string, unknown> }[];
    partOfDay: { start: string; part: string }[];
  };

  it("a new activity starts as Salesforce's own shared examples say (Greg, 2026-10-16)", () => {
    const [shared] = examples.rows.filter(({ kind }) => kind === "Activity");
    assert.ok(shared);
    const local = (field: string): string => {
      const bare = field.replace(/__c$/, "");
      return `${bare.slice(0, 1).toLowerCase()}${bare.slice(1)}`;
    };
    const wanted = Object.fromEntries(
      Object.entries(shared.fields).map(([field, value]) => [
        local(field),
        value
      ])
    );
    const row = newActivity("Art", 4);
    assert.deepEqual(
      Object.fromEntries(
        Object.keys(wanted).map((key) => [
          key,
          (row as unknown as Record<string, unknown>)[key]
        ])
      ),
      wanted
    );
    // Nothing else is set but its name, order and the platform's own defaults.
    assert.deepEqual({ ...row, ...wanted }, row);
    assert.equal(row.location, null);
    assert.equal(row.rainPlan, null);
    assert.equal(row.earlyWeekCount, null);
    assert.equal(row.sameDivisionOnly, false);
    assert.equal(row.sortOrder, 4);
  });

  for (const { start, part } of examples.partOfDay) {
    it(`PROG-1.4, CORE-1.6: a block starting at ${start} is ${part}`, () => {
      assert.equal(partOfDay(minutesOf(start)), part);
    });
  }

  it("a new row goes after the last: one more than the highest, or one more than the rows (editableTable)", () => {
    assert.equal(nextSortOrder([]), 1);
    assert.equal(nextSortOrder([{ sortOrder: 1 }, { sortOrder: 3 }]), 4);
    assert.equal(nextSortOrder([{ sortOrder: null }, { sortOrder: null }]), 3);
    assert.equal(nextSortOrder([{ sortOrder: null }, { sortOrder: 2 }]), 3);
    assert.equal(nextSortOrder([{ sortOrder: 0 }]), 1);
  });

  it("a new group is at camp all day", () => {
    assert.equal(NEW_GROUP_AVAILABILITY, "AllDay");
  });
});

describe("time blocks (CORE-1.6, PROG-1.4)", () => {
  interface BlockCase {
    name: string;
    typed: TimeBlockTyped;
    saved: unknown;
    cite: string;
  }
  for (const one of cases<BlockCase>("apex-recorded.json", "timeBlocks")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(timeBlockRefusal(one.typed), null);
      assert.deepEqual(newTimeBlock(one.typed), one.saved);
    });
  }

  interface RefusalCase {
    name: string;
    typed: TimeBlockTyped;
    savedName?: string;
    says: string | null;
    cite: string;
  }
  for (const one of cases<RefusalCase>(
    "apex-recorded.json",
    "timeBlockRefusals"
  )) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(timeBlockRefusal(one.typed, one.savedName), one.says);
    });
  }

  interface FollowCase {
    title: string;
    was: { name: string; startTime: string; endTime: string };
    now: { name: string; startTime: string; endTime: string };
    becomes: string;
    cite: string;
  }
  for (const one of cases<FollowCase>("apex-recorded.json", "timeBlockNames")) {
    it(`${one.title} (${one.cite})`, () => {
      assert.equal(nameAfterTimesChange(one.was, one.now), one.becomes);
    });
  }

  it("the clock as a director writes it", () => {
    assert.equal(clock12("12:00"), "12:00 PM");
    assert.equal(clock12("00:05"), "12:05 AM");
    assert.equal(clock12("23:59"), "11:59 PM");
    assert.equal(rangeLabel("09:00", "09:45"), "9:00 AM – 9:45 AM");
  });
});

describe("activities, as Salesforce's validation rules refuse them", () => {
  interface ActivityCase {
    name: string;
    activity: Parameters<typeof activityRefusals>[0];
    savedName?: string;
    refusals: unknown[];
    cite: string;
  }
  for (const one of cases<ActivityCase>("apex-recorded.json", "activities")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        activityRefusals(one.activity, one.savedName),
        one.refusals
      );
    });
  }

  it("a new activity, as it starts, is accepted", () => {
    assert.deepEqual(activityRefusals(newActivity("Art", 1)), []);
  });
});

describe("a group in no division (DIV-1.1)", () => {
  interface DivisionCase {
    name: string;
    division: { name: string; noDivision: boolean };
    holds: boolean;
    divisionName: string | null;
    identity: string | null;
    cite: string;
  }
  for (const one of cases<DivisionCase>("no-division.json", "cases")) {
    it(`${one.name} (${one.cite})`, () => {
      const division = {
        id: "d",
        sortOrder: null,
        program: "p",
        ...one.division
      };
      assert.equal(holdsNoDivision(division), one.holds);
      assert.equal(groupDivisionName(division), one.divisionName);
      assert.equal(identityDivision(division), one.identity);
    });
  }

  it("a new group with no division is held alone, in the program, named as the group", () => {
    assert.deepEqual(divisionForNewGroup(null, "Tent 1", "p1"), {
      holder: {
        name: "Tent 1",
        noDivision: true,
        sortOrder: null,
        program: "p1"
      }
    });
    assert.deepEqual(divisionForNewGroup("d9", "Tent 1", "p1"), {
      division: "d9"
    });
  });

  it("a holding record with no group left goes; a division of one group stays", () => {
    const divisions = [
      {
        id: "h1",
        name: "Tent 1",
        noDivision: true,
        sortOrder: null,
        program: "p"
      },
      {
        id: "h2",
        name: "Tent 2",
        noDivision: true,
        sortOrder: null,
        program: "p"
      },
      {
        id: "cit",
        name: "CIT",
        noDivision: false,
        sortOrder: null,
        program: "p"
      },
      {
        id: "cubs",
        name: "Cubs",
        noDivision: false,
        sortOrder: null,
        program: "p"
      }
    ];
    assert.deepEqual(
      emptyHolders(divisions, [{ division: "h2" }, { division: "cit" }]).map(
        ({ id }) => id
      ),
      ["h1"]
    );
    assert.deepEqual(
      realDivisions(divisions).map(({ id }) => id),
      ["cit", "cubs"]
    );
  });
});

describe("what a week still needs", () => {
  interface NeededCase {
    name: string;
    setup: {
      weeks: number;
      programs: { id: string; days: Weekday[] }[];
      divisions: { id: string; program: string; noDivision: boolean }[];
      groups: { id: string; division: string }[];
      timeBlocks: { id: string; program: string }[];
      activities: number;
    };
    words: string;
    programId?: string;
    needed: { screen: string; label: string }[];
    sentence: string;
    marks: Record<string, string>;
    cite: string;
  }
  const textOf = (parts: SentencePart[]): string =>
    parts.map(({ text }) => text).join("");
  for (const one of cases<NeededCase>("still-needed.json", "cases")) {
    it(one.name, () => {
      const setup = setupOf(one.setup);
      const words = wordsOf(one.words);
      const needed = stillNeeded(setup, words, one.programId);
      assert.deepEqual(needed, one.needed);
      const parts = stillNeededSentence(needed);
      assert.equal(textOf(parts), one.sentence);
      assert.deepEqual(
        parts
          .filter((part) => "link" in part)
          .map((part) => "screen" in part && part.screen),
        needed.map(({ screen }) => screen)
      );
      assert.deepEqual(menuMarks(setup), one.marks);
    });
  }
});

/** The compact setup a case writes, in full. */
export function setupOf(compact: {
  weeks: number;
  programs: { id: string; days: Weekday[] }[];
  divisions: { id: string; program: string; noDivision: boolean }[];
  groups: { id: string; division: string }[];
  timeBlocks: { id: string; program: string }[];
  activities: number;
}): Setup {
  return {
    season: {
      id: "s",
      name: "S",
      startDate: "2026-06-29",
      endDate: "2026-08-07",
      numberedDays: false,
      shrinkShortWeek: false
    },
    weeks: Array.from({ length: compact.weeks }, (_, i) => ({
      id: `w${String(i)}`,
      name: `Week ${String(i + 1)}`,
      startDate: "2026-06-29",
      endDate: "2026-07-03",
      sortOrder: i + 1
    })),
    programs: compact.programs.map(({ id, days }) => ({
      id,
      name: id,
      days,
      sortOrder: null
    })),
    divisions: compact.divisions.map((division) => ({
      ...division,
      name: division.id,
      sortOrder: null
    })),
    groups: compact.groups.map(({ id, division }) => ({
      id,
      name: id,
      division,
      availability: "AllDay",
      sortOrder: null
    })),
    timeBlocks: compact.timeBlocks.map(({ id, program }) => ({
      id,
      name: id,
      program,
      startTime: "09:00",
      endTime: "09:45",
      partOfDay: "Morning",
      sortOrder: null
    })),
    activities: Array.from({ length: compact.activities }, (_, i) => ({
      ...newActivity(`A${String(i)}`, i + 1),
      id: `a${String(i)}`
    }))
  };
}

describe("names setup flags as the same (looseKey, sameNameKeys)", () => {
  interface LooseCase {
    name: string;
    from: string;
    to: string;
  }
  for (const one of cases<LooseCase>("names.json", "loose")) {
    it(`a name loosened: ${one.name}`, () => {
      assert.equal(looseName(one.from), one.to);
    });
  }

  interface SameCase {
    name: string;
    rows: { id: string; name: string; scope: string }[];
    elsewhere?: Record<string, string[]>;
    flagged: string[];
    cite: string;
  }
  for (const one of cases<SameCase>("names.json", "same")) {
    it(`${one.name} (${one.cite})`, () => {
      const scopes = new Map(one.rows.map(({ id, scope }) => [id, scope]));
      assert.deepEqual(
        [
          ...sameNameIds(one.rows, (id) => scopes.get(id) ?? "", one.elsewhere)
        ].sort(),
        one.flagged
      );
    });
  }

  it("with no scope given, every row is in one", () => {
    assert.deepEqual(
      [
        ...sameNameIds([
          { id: "a", name: "Art" },
          { id: "b", name: "art" }
        ])
      ].sort(),
      ["a", "b"]
    );
  });
});
