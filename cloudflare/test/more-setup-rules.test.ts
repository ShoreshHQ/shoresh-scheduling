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
import { offeringRefusals } from "../../screens/setup/electives.ts";
import { sameSeason } from "../../screens/setup/links.ts";
import {
  groupsThatFitRefusal,
  locationTypeRefusal,
  locationTypeSeasonRefusal,
  NEW_GROUPS_THAT_FIT
} from "../../screens/setup/locations.ts";
import { sameNameIds } from "../../screens/setup/names.ts";
import {
  boxKey,
  offBoxes,
  offTimeSeasonRefusal,
  rowsForBoxes,
  runsAt
} from "../../screens/setup/off-times.ts";
import {
  recurringWaitsForADay,
  setTimeRefusals
} from "../../screens/setup/set-times.ts";
import type {
  Eligibility,
  OffTime,
  WeekException
} from "../../screens/setup/setup.ts";
import { leaderRefusal } from "../../screens/setup/staff.ts";
import type { Weekday } from "../../screens/setup/weekdays.ts";
import {
  groupsAway,
  weekExceptionRefusal
} from "../../screens/setup/week-exceptions.ts";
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
  return { s: at(0), p: at(1), sIn: at(2), pIn: at(3) };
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
    others: string[];
    words: string;
    says: string | null;
    cite: string;
  }
  for (const one of more<TypeCase>("locationTypes")) {
    it(`a location type: ${one.name} (${one.cite})`, () => {
      assert.equal(
        locationTypeRefusal(one.type, one.others, wordsOf(one.words)),
        one.says
      );
    });
  }

  interface SeasonCase {
    name: string;
    location: string;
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
          wordsOf(one.words)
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

  it("an activity runs at a time block on a day unless that box is unticked", () => {
    const rows: OffTime[] = [
      { id: "o1", activity: "a1", day: "Monday", timeBlock: "t1" },
      { id: "o2", activity: "a1", day: "Tuesday", timeBlock: null },
      { id: "o3", activity: "a1", day: null, timeBlock: "t2" }
    ];
    assert.equal(runsAt(rows, "a1", "t1", "Monday"), false);
    assert.equal(runsAt(rows, "a1", "t1", "Tuesday"), true);
    assert.equal(runsAt(rows, "a1", "t2", "Monday"), true);
    assert.equal(runsAt(rows, "a2", "t1", "Monday"), true);
    assert.equal(boxKey("t1", "Monday"), "t1|Monday");
  });

  interface SentCase {
    name: string;
    boxes: string[];
    rows?: { timeBlock: string; day: string }[];
    refused?: string;
    cite: string;
  }
  for (const one of more<SentCase>("offTimeBoxes")) {
    it(`boxes sent: ${one.name} (${one.cite})`, () => {
      const answer = rowsForBoxes(one.boxes, new Set(["t1", "t2"]));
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
