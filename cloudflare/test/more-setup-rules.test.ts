/**
 * The rest of setup's rules (screens/setup: locations, activity links, who can do an activity, off
 * times, staff and leaders, fixed and recurring activities, elective offerings, week exceptions, camp
 * words, and the names flagged as the same): the cases in screens/setup/test/cases, which the
 * TypeScript passes here. `terms.json` and the new-row defaults are also run against today's
 * JavaScript by force-app/main/default/lwc/setupRules/__tests__/setupCases.test.js; the rest is
 * recorded from Apex (`more-recorded.json`, each case citing its test or rule). Apex was not run.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { planChange } from "../../screens/records/setup-plan.ts";
import { LIST_KINDS, type SeasonSetup } from "../../screens/records/setup.ts";
import {
  activityLinkRefusal,
  type ActivityLinks,
  type ActivityLinkRefusal,
  type LinkTargets
} from "../../screens/setup/activity-links.ts";
import {
  campWordRefusal,
  pluralOf,
  standardWord
} from "../../screens/setup/camp-words.ts";
import {
  electiveSetRefusals,
  offeringRefusals,
  type ElectiveSetSave,
  type OfferingLinks
} from "../../screens/setup/electives.ts";
import {
  groupMoveRefusal,
  type MoveTarget
} from "../../screens/setup/groups.ts";
import { sameSeason } from "../../screens/setup/links.ts";
import { activityRefusals } from "../../screens/setup/activities.ts";
import { newActivity } from "../../screens/setup/new-rows.ts";
import {
  archivedRefusal,
  BRING_IT_BACK,
  seasonSaveRefusal
} from "../../screens/setup/season.ts";
import { timeBlockRefusal } from "../../screens/setup/time-blocks.ts";
import { weekRefusal } from "../../screens/setup/weeks.ts";
import {
  groupsThatFitRefusal,
  locationTypeRefusal,
  locationTypeSeasonRefusal,
  NEW_GROUPS_THAT_FIT
} from "../../screens/setup/locations.ts";
import {
  MOST_NAME,
  nameTooLong,
  sameNameIds,
  TOO_LONG
} from "../../screens/setup/names.ts";
import {
  boxKey,
  offBoxes,
  offTimeSeasonRefusal,
  rowsForBoxes,
  runsAt
} from "../../screens/setup/off-times.ts";
import {
  lastBlockCovered,
  NEW_SET_TIME_LENGTH,
  recurringWaitsForADay,
  setTimeRefusals,
  type SetTimeLinks
} from "../../screens/setup/set-times.ts";
import type {
  Eligibility,
  OffTime,
  Week,
  WeekException
} from "../../screens/setup/setup.ts";
import { leaderRefusal } from "../../screens/setup/staff.ts";
import {
  MONDAY_TO_FRIDAY,
  type Weekday
} from "../../screens/setup/weekdays.ts";
import {
  weeksCouldNotFollow,
  weeksFollowedSays,
  type MovedWeek
} from "../../screens/setup/weeks-follow.ts";
import {
  groupsAway,
  marksToAdd,
  weekExceptionRefusal,
  type Mark
} from "../../screens/setup/week-exceptions.ts";
import {
  whoRowRefusal,
  type WhoFacts,
  type WhoRow
} from "../../screens/setup/who-rows.ts";
import type { SetupTerm, SetupWords } from "../../screens/setup/words.ts";
import {
  eligibilityRefusal,
  groupsWhoCanDo
} from "../../screens/setup/who-can-do.ts";

const CASES = path.resolve(
  import.meta.dirname,
  "../../screens/setup/test/cases"
);
function load<T>(file: string, section?: string): T[] {
  const parsed = JSON.parse(
    readFileSync(path.join(CASES, file), "utf8")
  ) as Record<string, unknown>;
  const found = section === undefined ? parsed : parsed[section];
  assert.ok(Array.isArray(found), `${file} ${section ?? ""}`);
  return found as T[];
}
const more = <T>(section: string): T[] =>
  load<T>("more-recorded.json", section);

const tables = JSON.parse(
  readFileSync(path.join(CASES, "words.json"), "utf8")
) as Record<string, Record<SetupTerm, [string, string, string, string]>>;
function wordsOf(table: string): SetupWords {
  const words = tables[table];
  assert.ok(words, table);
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

describe("locations (GroupsThatFitAtLeastOne, LocationTypeTriggerHandler)", () => {
  it("a new location fits one group, as c/newRows has it", () => {
    assert.equal(NEW_GROUPS_THAT_FIT, 1);
  });

  interface FitCase {
    name: string;
    name_: string;
    saved?: string;
    value: number | null;
    says: string | null;
    cite: string;
  }
  for (const one of more<FitCase>("groupsThatFit")) {
    it(`groups that fit: ${one.name} (${one.cite})`, () => {
      assert.equal(
        groupsThatFitRefusal(one.name_, one.value, one.saved),
        one.says
      );
    });
  }

  interface TypeCase {
    name: string;
    type: string;
    saved?: string | null;
    others: string[];
    words: string;
    says: string | null;
    cite: string;
  }
  for (const one of more<TypeCase>("locationTypes")) {
    it(`a location type: ${one.name} (${one.cite})`, () => {
      assert.equal(
        locationTypeRefusal(
          one.type,
          one.others,
          wordsOf(one.words),
          one.saved ?? undefined
        ),
        one.says
      );
    });
  }

  interface SeasonCase {
    name: string;
    location: string;
    saved?: string;
    seasons: [string, string | null];
    words: string;
    says: string | null;
    cite: string;
  }
  for (const one of more<SeasonCase>("locationSeasons")) {
    it(`a location's type: ${one.name} (${one.cite})`, () => {
      const [location, type] = one.seasons;
      assert.equal(
        locationTypeSeasonRefusal(
          one.location,
          location,
          type,
          wordsOf(one.words),
          one.saved
        ),
        one.says
      );
    });
  }

  it("a link to something whose season is not known is not refused", () => {
    assert.equal(sameSeason("s1", null), true);
    assert.equal(sameSeason(null, "s1"), true);
    assert.equal(sameSeason("s1", "s1"), true);
    assert.equal(sameSeason("s1", "s2"), false);
  });
});

describe("an activity's links: location and rain plan", () => {
  interface LinkCase {
    name: string;
    activity: ActivityLinks;
    targets: LinkTargets;
    words: string;
    options?: {
      savedName?: string;
      editing?: boolean;
      keepsRainPlans?: boolean;
    };
    refusal: ActivityLinkRefusal | null;
    cite: string;
  }
  for (const one of more<LinkCase>("activityLinks")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        activityLinkRefusal(
          one.activity,
          one.targets,
          wordsOf(one.words),
          one.options
        ),
        one.refusal
      );
    });
  }
});

describe("who can do an activity (CORE-3.5, ExactlyOneTarget)", () => {
  interface EligibleCase {
    name: string;
    row: Pick<Eligibility, "division" | "group">;
    seasons: { activity: string | null; target: string | null };
    words: string;
    says: string | null;
    cite: string;
  }
  for (const one of more<EligibleCase>("eligibility")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(
        eligibilityRefusal(one.row, one.seasons, wordsOf(one.words)),
        one.says
      );
    });
  }

  interface WhoCase {
    name: string;
    activity: string;
    rows: Eligibility[];
    groups: [string, string][];
    gets: string[];
    cite: string;
  }
  for (const one of more<WhoCase>("whoCanDo")) {
    it(`${one.name} (${one.cite})`, () => {
      const rows = one.rows.map((row, i) => ({ ...row, id: `e${String(i)}` }));
      assert.deepEqual(
        groupsWhoCanDo(
          one.activity,
          rows,
          one.groups.map(([id, division]) => ({ id, division }))
        ),
        one.gets
      );
    });
  }
});

describe("when an activity does not run (ActivityOffTimes)", () => {
  interface BoxCase {
    name: string;
    rows: Omit<OffTime, "id">[];
    boxes: string[];
    cite: string;
  }
  for (const one of more<BoxCase>("offTimes")) {
    it(`${one.name} (${one.cite})`, () => {
      const rows = one.rows.map((row, i) => ({ ...row, id: `o${String(i)}` }));
      assert.deepEqual([...offBoxes(rows, "a1")].sort(), one.boxes);
    });
  }

  it("an activity runs at a time block on a day unless that box is unticked, whatever else is unticked", () => {
    const rows: OffTime[] = [
      { id: "o1", activity: "a1", day: "Monday", timeBlock: "t1" },
      { id: "o2", activity: "a1", day: "Tuesday", timeBlock: "t3" }
    ];
    assert.equal(runsAt(rows, "a1", "t1", "Monday"), false);
    assert.equal(runsAt(rows, "a1", "t1", "Tuesday"), true);
    assert.equal(runsAt(rows, "a1", "t3", "Tuesday"), false);
    assert.equal(runsAt(rows, "a1", "t3", "Monday"), true);
    assert.equal(runsAt(rows, "a2", "t1", "Monday"), true);
    assert.equal(boxKey("t1", "Monday"), "t1|Monday");
  });

  interface SentCase {
    name: string;
    boxes: string[];
    rows?: { timeBlock: string; day: string }[];
    refused?: string;
    words?: string;
    cite: string;
  }
  for (const one of more<SentCase>("offTimeBoxes")) {
    it(`boxes sent: ${one.name} (${one.cite})`, () => {
      const answer = rowsForBoxes(
        one.boxes,
        { inSeason: new Set(["t1", "t2"]), elsewhere: new Set(["t3"]) },
        wordsOf(one.words ?? "standard")
      );
      assert.deepEqual(
        answer,
        one.refused === undefined
          ? { rows: one.rows }
          : { refused: one.refused }
      );
    });
  }

  interface SeasonCase {
    name: string;
    seasons: { activity: string | null; block: string | null };
    words: string;
    says: string | null;
    cite: string;
  }
  for (const one of more<SeasonCase>("offTimeSeasons")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(
        offTimeSeasonRefusal(one.seasons, wordsOf(one.words)),
        one.says
      );
    });
  }
});

describe("who leads an activity (ActivityLeaderTriggerHandler)", () => {
  interface LeaderCase {
    name: string;
    row: { staffMember: string | null };
    seasonKnown: boolean;
    inSeason: boolean;
    words: string;
    says: string | null;
    cite: string;
  }
  for (const one of more<LeaderCase>("leaders")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(
        leaderRefusal(
          one.row,
          one.seasonKnown,
          one.inSeason,
          wordsOf(one.words)
        ),
        one.says
      );
    });
  }
});

describe("fixed and recurring activities (FixedActivity__c, RecurringActivity__c)", () => {
  interface SetCase {
    name: string;
    item: {
      name: string;
      length: number | null;
      timeBlock: string | null;
      days?: Weekday[];
    };
    savedName?: string;
    refusals: unknown[];
    cite: string;
  }
  for (const one of more<SetCase>("setTimes")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(setTimeRefusals(one.item, one.savedName), one.refusals);
    });
  }

  it("a new fixed or recurring activity is 1 time block long (AgentSetupNewRow.defaults)", () => {
    assert.equal(NEW_SET_TIME_LENGTH, 1);
  });

  it("covers its own time block and the ones after it, to the end of the day (SetTimeItemTriggerHandler.lastBlockOf)", () => {
    const day = ["a", "b", "c"];
    for (const [timeBlock, length, last] of [
      ["a", 1, "a"],
      ["a", 2, "b"],
      ["b", 2, "c"],
      ["b", 9, "c"],
      // A blank length counts as 1, as on the screens.
      ["c", null, "c"],
      ["a", 0, null],
      [null, 1, null],
      ["another program's", 1, null]
    ] as const) {
      assert.equal(
        lastBlockCovered(day, { timeBlock, length }),
        last,
        `${String(timeBlock)} ${String(length)}`
      );
    }
  });

  it("a recurring activity's blank row waits for a day, saying nothing", () => {
    assert.equal(recurringWaitsForADay([]), true);
    assert.equal(recurringWaitsForADay(["Monday"]), false);
  });
});

describe("elective offerings (MinimumAtLeastOne, SeatsNotNegative)", () => {
  interface OfferingCase {
    name: string;
    offering: Parameters<typeof offeringRefusals>[0];
    refusals: unknown[];
    cite: string;
  }
  for (const one of more<OfferingCase>("offerings")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(offeringRefusals(one.offering), one.refusals);
    });
  }
});

describe("week exceptions (ExactlyOneTarget, WeekExceptionTriggerHandler)", () => {
  interface ExceptionCase {
    name: string;
    row?: Omit<WeekException, "id">;
    rows?: Omit<WeekException, "id">[];
    weekSeason: string;
    targetSeasons: Partial<Record<keyof WeekException, string>>;
    words: string;
    says: string | null;
    cite: string;
  }
  for (const one of more<ExceptionCase>("weekExceptions")) {
    it(`${one.name} (${one.cite})`, () => {
      for (const row of one.rows ?? (one.row ? [one.row] : [])) {
        assert.equal(
          weekExceptionRefusal(
            row,
            one.weekSeason,
            (field) => one.targetSeasons[field] ?? one.weekSeason,
            wordsOf(one.words)
          ),
          one.says
        );
      }
    });
  }

  it("a group away is a row that names a group", () => {
    const row = (group: string | null, week: string) => ({
      id: "x",
      week,
      activity: null,
      location: null,
      group,
      fixedActivity: null,
      recurringActivity: null
    });
    assert.deepEqual(
      groupsAway([row("g1", "w1"), row(null, "w1"), row("g2", "w2")]),
      [
        { week: "w1", group: "g1" },
        { week: "w2", group: "g2" }
      ]
    );
  });
});

describe("the camp's own words (CampLabelTriggerHandler, c/terms)", () => {
  interface WordCase {
    name: string;
    term: string;
    others: string[];
    says: string | null;
    cite: string;
  }
  for (const one of more<WordCase>("campWords")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(campWordRefusal(one.term, one.others), one.says);
    });
  }

  interface TermCase {
    term: string;
    singular: string;
    plural: string;
  }
  for (const one of load<TermCase>("terms.json", "cases")) {
    it(`${one.term} with no word of the camp's is ${one.singular}, ${one.plural}`, () => {
      assert.equal(standardWord(one.term), one.singular);
      assert.equal(pluralOf(standardWord(one.term)), one.plural);
    });
  }
});

describe("names flagged as the same, here and elsewhere (editableTable sameNameKeys)", () => {
  interface SameCase {
    name: string;
    rows: { id: string; name: string; scope: string }[];
    elsewhere?: Record<string, string[]>;
    flagged: string[];
    cite: string;
  }
  for (const one of load<SameCase>("names.json", "same").filter(
    ({ elsewhere }) => elsewhere !== undefined
  )) {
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
});

describe("an elective set's save (ElectiveSetupTriggers, ElectiveSetSeasonBlocks, ElectiveSetMoves)", () => {
  interface SetCase {
    name: string;
    set: ElectiveSetSave;
    words: string;
    refusals: unknown[];
    cite: string;
  }
  for (const one of more<SetCase>("electiveSets")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        electiveSetRefusals(one.set, wordsOf(one.words)),
        one.refusals
      );
    });
  }
});

describe("an offering's activity (ElectiveSetupTriggers.offeringsSaving)", () => {
  interface LinkCase {
    name: string;
    offering: Parameters<typeof offeringRefusals>[0];
    links: Omit<OfferingLinks, "words">;
    words: string;
    refusals: unknown[];
    cite: string;
  }
  for (const one of more<LinkCase>("offeringLinks")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        offeringRefusals(one.offering, {
          ...one.links,
          words: wordsOf(one.words)
        }),
        one.refusals
      );
    });
  }

  it("with no links given, only the fields are looked at", () => {
    assert.deepEqual(
      offeringRefusals({ minimumToRun: 1, seats: 1, noSeatLimit: false }),
      []
    );
  });
});

describe("the links of a fixed or recurring activity (SetTimeItemTriggerHandler.check)", () => {
  interface LinkCase {
    name: string;
    kind: SetTimeLinks["kind"];
    item: Parameters<typeof setTimeRefusals>[0];
    links: Omit<SetTimeLinks, "kind" | "words">;
    savedName?: string;
    words: string;
    refusals: unknown[];
    cite: string;
  }
  for (const one of more<LinkCase>("setTimeLinks")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        setTimeRefusals(one.item, one.savedName, {
          ...one.links,
          kind: one.kind,
          words: wordsOf(one.words)
        }),
        one.refusals
      );
    });
  }
});

describe("weeks that follow a program's new days, said (SeasonWeeksFollow, WeeksFollowSave)", () => {
  const week = (
    n: number,
    startDate: string,
    endDate: string
  ): { week: Week; moved: MovedWeek } => ({
    week: {
      id: `w${String(n)}`,
      name: `Week ${String(n)}`,
      startDate,
      endDate: "2026-01-01",
      sortOrder: n
    },
    moved: {
      week: `w${String(n)}`,
      wasStart: startDate,
      wasEnd: "2026-01-01",
      startDate,
      endDate
    }
  });
  const one = week(1, "2026-06-29", "2026-07-04");
  const two = week(2, "2026-07-06", "2026-07-11");
  const three = week(3, "2026-07-13", "2026-07-17");
  const says = (moved: MovedWeek[], weeks: Week[], endDate: string): string =>
    weeksFollowedSays({ moved }, { endDate }, weeks, wordsOf("standard"));

  it("one runs, two run with an and between, more with commas", () => {
    const weeks = [one.week, two.week, three.week];
    const later = "2026-08-30";
    assert.equal(
      says([one.moved], weeks, later),
      "Week 1 now runs Monday to Saturday."
    );
    assert.equal(
      says([one.moved, two.moved], weeks, later),
      "Week 1 and Week 2 now run Monday to Saturday."
    );
    // The days are a whole week's, whichever moved first.
    assert.equal(
      says([three.moved, two.moved, one.moved], weeks, later),
      "Week 3, Week 2, Week 1 now run Monday to Saturday."
    );
  });

  it("the season's last week, moved or not, is said to stop short", () => {
    assert.equal(
      says([one.moved, three.moved], [one.week, three.week], "2026-07-17"),
      "Week 1 and Week 3 now run Monday to Saturday. Week 3 stops at the season's last day."
    );
    const still = { ...three.week, endDate: "2026-07-17" };
    assert.equal(
      says([one.moved], [still, one.week], "2026-07-17"),
      "Week 1 now runs Monday to Saturday. Week 3 stops at the season's last day."
    );
  });

  it("a week that can't be saved saves nothing, and says so before why (WeeksFollowDaysTest aWeekThatCantBeSavedSavesNothing)", () => {
    assert.equal(
      weeksCouldNotFollow("Week 2 is archived.", wordsOf("standard")),
      "The weeks couldn't follow the new days, so nothing was saved. Week 2 is archived."
    );
  });

  it("the days of a program are refused with a week that can't follow them, and nothing is planned", () => {
    // A name today's app refuses, kept from before it was looked at.
    const long = "x".repeat(81);
    const season = {
      id: "s",
      name: "Summer 2026",
      startDate: "2026-06-29",
      endDate: "2026-07-05",
      numberedDays: false,
      shrinkShortWeek: false
    };
    const main = {
      id: "main",
      name: "Main",
      days: [...MONDAY_TO_FRIDAY],
      sortOrder: 1
    };
    const lists = Object.fromEntries(LIST_KINDS.map((kind) => [kind, []]));
    const now = {
      ...lists,
      season,
      programs: [main],
      weeks: [{ ...one.week, name: long, endDate: "2026-07-03" }]
    } as unknown as SeasonSetup;
    const planned = planChange(
      {
        now,
        campWords: [],
        otherSeasons: [],
        scheduled: () => [],
        words: () => ({
          words: wordsOf("standard"),
          isTerm: () => true,
          asKept: () => assert.fail("no word is sent")
        })
      },
      {
        what: "setup",
        season: "s",
        seen: "now",
        rows: [
          {
            do: "change",
            kind: "programs",
            row: { ...main, days: [...main.days, "Saturday"] }
          }
        ]
      }
    );
    assert.deepEqual(planned, {
      failure: {
        kind: "refused",
        problem: {
          kind: "programs",
          id: "main",
          words: `The weeks couldn't follow the new days, so nothing was saved. "${long}": Something typed is too long. Shorten it and save again.`,
          says: "notAllowed"
        }
      }
    });
  });
});

describe("one mark for a target and a week (WeekExceptions.newMarks)", () => {
  interface MarkCase {
    name: string;
    existing: Mark[];
    toAdd: Mark[];
    kept: number[];
    cite: string;
  }
  for (const one of more<MarkCase>("weekMarks")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.deepEqual(
        marksToAdd(one.existing, one.toAdd),
        one.kept.map((at) => one.toAdd[at])
      );
    });
  }
});

describe("who a recurring activity or an elective set is for (CoverageTriggerHandler, ElectiveSetWhoRows)", () => {
  interface WhoRowCase {
    name: string;
    row: WhoRow;
    facts: WhoFacts;
    words: string;
    says: string | null;
    cite: string;
  }
  for (const one of more<WhoRowCase>("whoRows")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(
        whoRowRefusal(one.row, one.facts, wordsOf(one.words)),
        one.says
      );
    });
  }
});

describe("an archived season (ArchivedSeasons.refusal)", () => {
  interface ArchivedCase {
    name: string;
    season: string;
    savedName?: string;
    screen: boolean;
    says: string;
    cite: string;
  }
  for (const one of more<ArchivedCase>("archived")) {
    it(`${one.name} (${one.cite})`, () => {
      const says = archivedRefusal(one.season, one.savedName);
      assert.equal(one.screen ? `${says} ${BRING_IT_BACK}` : says, one.says);
    });
  }
});

describe("a group moves to another division (GroupMoves)", () => {
  interface MoveCase {
    name: string;
    name_: string;
    savedName?: string;
    target: MoveTarget | null;
    origin: string;
    words: string;
    says: string | null;
    cite: string;
  }
  for (const one of more<MoveCase>("groupMoves")) {
    it(`${one.name} (${one.cite})`, () => {
      assert.equal(
        groupMoveRefusal(
          one.name_,
          one.target,
          one.origin,
          wordsOf(one.words),
          one.savedName
        ),
        one.says
      );
    });
  }
});

describe("a name over 80 characters (STRING_TOO_LONG, IncomingSetupTest)", () => {
  const FORCE = path.resolve(
    import.meta.dirname,
    "../../force-app/main/default/objects"
  );
  it("80 is let through and 81 is refused, in today's sentence", () => {
    assert.equal(MOST_NAME, 80);
    assert.equal(nameTooLong("x".repeat(80)), null);
    assert.equal(
      nameTooLong("x".repeat(81)),
      `"${"x".repeat(81)}": Something typed is too long. Shorten it and save again.`
    );
    assert.equal(
      TOO_LONG,
      "Something typed is too long. Shorten it and save again."
    );
  });

  // Every kind that has a save rule says it: refused at 81, let through at 80.
  const eighty = "x".repeat(80);
  const over = "y".repeat(81);
  const said = (name: string): string =>
    `"${name}": Something typed is too long. Shorten it and save again.`;
  const words = wordsOf("standard");
  const kinds: Record<string, (name: string) => string | null> = {
    season: (name) =>
      seasonSaveRefusal(
        { name, startDate: "2026-06-01", endDate: "2026-08-01" },
        [],
        words
      )?.says ?? null,
    week: (name) =>
      weekRefusal(
        { name, startDate: "2026-06-01", endDate: "2026-06-07" },
        [],
        words
      ),
    timeBlock: (name) =>
      timeBlockRefusal({
        name,
        startTime: "09:00",
        endTime: "10:00",
        partOfDay: ""
      }),
    locationType: (name) => locationTypeRefusal(name, [], words),
    activity: (name) => activityRefusals(newActivity(name, 1))[0]?.says ?? null,
    fixedActivity: (name) =>
      setTimeRefusals({ name, length: 1, timeBlock: "tb" })[0]?.says ?? null,
    electiveSet: (name) =>
      electiveSetRefusals(
        {
          name,
          season: "s",
          timeBlock: null,
          lastTimeBlock: null,
          others: [],
          blocks: {}
        },
        words
      )[0]?.says ?? null
  };
  for (const [kind, refusal] of Object.entries(kinds)) {
    it(`${kind}: 80 is let through, 81 is refused`, () => {
      assert.equal(refusal(eighty), null);
      assert.equal(refusal(over), said(over));
    });
  }

  it("a saved row is named by the name it has", () => {
    assert.equal(
      nameTooLong("y".repeat(81), "Pool"),
      '"Pool": Something typed is too long. Shorten it and save again.'
    );
    assert.equal(nameTooLong("Pool", "Lake"), null);
  });

  it("counts UTF-16 units, as Apex's String.length() does: an emoji is two", () => {
    assert.equal(nameTooLong("x".repeat(78) + "\u{1F600}"), null);
    assert.notEqual(nameTooLong("x".repeat(79) + "\u{1F600}"), null);
    assert.notEqual(nameTooLong("x".repeat(78) + "\u{1F600}!"), null);
  });

  // Every setup kind's name is the platform's own Name field: Text, no length in the metadata.
  for (const object of [
    "Season__c",
    "Program__c",
    "Week__c",
    "Division__c",
    "Group__c",
    "TimeBlock__c",
    "Activity__c",
    "Location__c",
    "LocationType__c",
    "StaffMember__c",
    "FixedActivity__c",
    "RecurringActivity__c",
    "ElectiveSet__c"
  ]) {
    it(`${object}'s name is Text, which the platform keeps to 80`, () => {
      const xml = readFileSync(
        path.join(FORCE, object, `${object}.object-meta.xml`),
        "utf8"
      );
      const field = /<nameField>([\s\S]*?)<\/nameField>/.exec(xml)?.[1] ?? "";
      assert.match(field, /<type>Text<\/type>/);
      assert.doesNotMatch(field, /<length>/);
    });
  }

  for (const field of [
    "CampLabel__c/fields/Singular__c",
    "CampLabel__c/fields/Plural__c",
    "Location__c/fields/Area__c"
  ]) {
    it(`${field} is 80 long`, () => {
      const xml = readFileSync(
        path.join(FORCE, `${field}.field-meta.xml`),
        "utf8"
      );
      assert.match(xml, /<length>80<\/length>/);
    });
  }
});
