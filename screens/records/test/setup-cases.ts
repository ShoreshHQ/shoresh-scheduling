/**
 * What every place that keeps a season's setup must do, whichever it is (setup.ts). A place's own
 * tests make a `SetupUnderTest` and run these on it: `cloudflare/test/setup-store.test.ts` for the
 * camp's own store and for records kept in the browser. Nothing here knows where the records are.
 *
 * Every camp here is made up. A case cites the protocol rule it holds, or today's code where no
 * rule says it.
 */
import assert from "node:assert/strict";
import type { Answer, Failure } from "../failure.ts";
import { newSeason } from "../new-season.ts";
import type { Day } from "../records.ts";
import {
  LIST_KINDS,
  type CampSetup,
  type Kind,
  type OpenedSetup,
  type RowChange,
  type SentRow,
  type SetupChange,
  type SetupSaved
} from "../setup.ts";
import type { SetupWords } from "../../setup/words.ts";

/** A camp with nothing in it, new for each case. */
export interface SetupUnderTest {
  readonly setup: CampSetup;
  /** The same camp opened afresh: after a reload, or a restart. */
  readonly again: () => Promise<CampSetup>;
  /** Shoresh's own words for things, from the core. */
  readonly words: SetupWords;
  /** Every started week, as it is kept. */
  readonly schedules: () => Promise<
    {
      readonly season: string;
      readonly program: string;
      readonly week: string;
      readonly days: readonly Day[];
    }[]
  >;
  /** Puts an activity in the first cell of a started week, as Generate would. */
  readonly place: (
    week: string,
    activity: { readonly id: string; readonly name: string }
  ) => Promise<void>;
}

export const SEASON = "season-2026";
const PROGRAM = "main";

export function add<K extends Kind>(kind: K, row: SentRow<K>): RowChange {
  return { do: "add", kind, row } as unknown as RowChange;
}
export function put<K extends Kind>(kind: K, row: SentRow<K>): RowChange {
  return { do: "change", kind, row } as unknown as RowChange;
}
export function gone(kind: Kind, id: string): RowChange {
  return { do: "delete", kind, id };
}

export function changeOf(
  opened: { readonly season: { readonly id: string }; readonly seen: string },
  ...rows: RowChange[]
): SetupChange {
  return { what: "setup", season: opened.season.id, seen: opened.seen, rows };
}

function answerOf<T>(answer: Answer<T>): T {
  assert.ok("answer" in answer, JSON.stringify(answer));
  return answer.answer;
}

/** Ids a test can name: the season's, `main`, `week-1`... */
function ids(season = SEASON): () => string {
  const first = [season, PROGRAM];
  let week = 0;
  return () => first.shift() ?? `week-${String(++week)}`;
}

/** Monday 29 June to Friday 24 July 2026: four weeks, Monday to Friday. */
export function aSeason(
  words: SetupWords,
  season = SEASON,
  name = "Summer 2026"
): SetupChange {
  return answerOf(
    newSeason(
      { name, startDate: "2026-06-29", endDate: "2026-07-24", program: "Main" },
      words,
      ids(season)
    )
  );
}

export async function open(
  setup: CampSetup,
  season = SEASON
): Promise<OpenedSetup> {
  return answerOf(await setup.read({ what: "setup", season }));
}

const activity = (id: string, name: string): SentRow<"activities"> => ({
  id,
  name,
  location: null,
  length: 1,
  timesPerWeekMin: 1,
  timesPerWeekMax: 1,
  noWeeklyMax: false,
  groupsAtOnce: 1,
  noGroupLimit: false,
  sameDivisionOnly: false,
  priority: "Low",
  earlyWeekCount: null,
  earlyWeekByDay: null,
  outdoor: false,
  rainPlan: null,
  sortOrder: null
});

const NO_MARK = {
  activity: null,
  location: null,
  group: null,
  fixedActivity: null,
  recurringActivity: null
};

/** At least one row of every kind, pointing at each other every way they can. */
export const EVERY_KIND: readonly RowChange[] = [
  // Last to first, on purpose: the order rows are sent in makes no difference.
  add("weekExceptions", {
    ...NO_MARK,
    id: "off-group",
    week: "week-1",
    group: "bunk-2"
  }),
  add("weekExceptions", {
    ...NO_MARK,
    id: "off-place",
    week: "week-1",
    location: "lake"
  }),
  add("weekExceptions", {
    ...NO_MARK,
    id: "off-activity",
    week: "week-2",
    activity: "swim"
  }),
  add("weekExceptions", {
    ...NO_MARK,
    id: "off-fixed",
    week: "week-2",
    fixedActivity: "lunch"
  }),
  add("weekExceptions", {
    ...NO_MARK,
    id: "off-recurring",
    week: "week-2",
    recurringActivity: "shabbat"
  }),
  add("offerings", {
    id: "offers-art",
    electiveSet: "chugim",
    activity: "art",
    proposed: false,
    seats: 12,
    noSeatLimit: false
  }),
  add("electiveSets", { id: "chugim", name: "Chugim" }),
  add("recurringActivities", {
    id: "shabbat",
    program: PROGRAM,
    name: "Shabbat",
    location: null,
    sortOrder: 1
  }),
  add("fixedActivities", {
    id: "lunch",
    program: PROGRAM,
    name: "Lunch",
    location: "hall",
    sortOrder: 1
  }),
  add("leaders", { id: "leads", activity: "swim", staffMember: "sam" }),
  add("staffMembers", { id: "sam", name: "Sam (made up)", sortOrder: 1 }),
  add("offTimes", {
    id: "no-friday",
    activity: "swim",
    day: "Friday",
    timeBlock: null
  }),
  add("offTimes", {
    id: "not-first",
    activity: "art",
    day: null,
    timeBlock: "first"
  }),
  add("eligibilities", {
    id: "juniors-swim",
    activity: "swim",
    division: "juniors",
    group: null
  }),
  add("eligibilities", {
    id: "bunk-1-art",
    activity: "art",
    division: null,
    group: "bunk-1"
  }),
  add("activities", {
    ...activity("swim", "Swim"),
    location: "lake",
    outdoor: true,
    rainPlan: "games"
  }),
  add("activities", activity("art", "Art")),
  add("activities", activity("games", "Games")),
  add("locations", {
    id: "lake",
    name: "Lake",
    groupsThatFit: 2,
    area: "North",
    sortOrder: 1
  }),
  add("locations", {
    id: "hall",
    name: "Hall",
    groupsThatFit: 4,
    area: null,
    sortOrder: 2
  }),
  add("timeBlocks", {
    id: "first",
    program: PROGRAM,
    name: "First",
    startTime: "09:00",
    endTime: "09:45",
    partOfDay: "Morning",
    sortOrder: 1
  }),
  add("timeBlocks", {
    id: "second",
    program: PROGRAM,
    name: "Second",
    startTime: "13:00",
    endTime: "13:45",
    partOfDay: "Afternoon",
    sortOrder: 2
  }),
  add("groups", {
    id: "bunk-1",
    name: "Bunk 1",
    division: "juniors",
    availability: "AllDay",
    sortOrder: 1
  }),
  add("groups", {
    id: "bunk-2",
    name: "Bunk 2",
    division: "juniors",
    availability: "MorningOnly",
    sortOrder: 2
  }),
  add("divisions", {
    id: "juniors",
    program: PROGRAM,
    name: "Juniors",
    noDivision: false,
    sortOrder: 1
  }),
  add("campWords", { term: "Group", singular: "Tzrif", plural: "Tzrifim" })
];

/** The made-up camp with every kind in it. */
export async function full(camp: SetupUnderTest): Promise<OpenedSetup> {
  answerOf(await camp.setup.save(aSeason(camp.words)));
  const made = await open(camp.setup);
  answerOf(await camp.setup.save(changeOf(made, ...EVERY_KIND)));
  return open(camp.setup);
}

/** The made-up camp with what stops a week from starting left out. */
async function startable(camp: SetupUnderTest): Promise<OpenedSetup> {
  const all = await full(camp);
  await saved(
    camp,
    all,
    gone("fixedActivities", "lunch"),
    gone("recurringActivities", "shabbat"),
    gone("electiveSets", "chugim")
  );
  return open(camp.setup);
}

async function saved(
  camp: SetupUnderTest,
  from: OpenedSetup,
  ...rows: RowChange[]
): Promise<SetupSaved> {
  return answerOf(await camp.setup.save(changeOf(from, ...rows)));
}

/** Each of these is refused for this, and leaves the setup and every started week as they were. */
async function refusedEach(
  camp: SetupUnderTest,
  each: readonly (readonly [string, RowChange[], object])[]
): Promise<void> {
  const before = await open(camp.setup);
  const weeks = await camp.schedules();
  for (const [what, rows, problem] of each) {
    assert.deepEqual(
      await camp.setup.save(changeOf(before, ...rows)),
      { failure: { kind: "refused", problem } },
      what
    );
  }
  assert.deepEqual(await open(camp.setup), before);
  assert.deepEqual(await camp.schedules(), weeks);
}

const idsOf = (rows: readonly { readonly id: string }[]): string[] =>
  rows.map(({ id }) => id);

/** Every id the setup points at that isn't there. */
function pointsAtNothing(setup: OpenedSetup): string[] {
  const there = new Set(
    Object.values(setup).flatMap((rows) =>
      Array.isArray(rows)
        ? (rows as { id?: string }[]).flatMap(({ id }) => id ?? [])
        : []
    )
  );
  const links = [
    "program",
    "division",
    "group",
    "location",
    "rainPlan",
    "activity",
    "timeBlock",
    "staffMember",
    "electiveSet",
    "week",
    "fixedActivity",
    "recurringActivity"
  ];
  return Object.entries(setup).flatMap(([kind, rows]) =>
    (Array.isArray(rows) ? (rows as Record<string, unknown>[]) : []).flatMap(
      (row) =>
        links
          .map((link) => [link, row[link]] as const)
          .filter(([, to]) => typeof to === "string" && !there.has(to))
          .map(([link, to]) => `${kind}.${link}: ${String(to)}`)
    )
  );
}

const start = (
  camp: SetupUnderTest,
  week = "week-1",
  season = SEASON
): ReturnType<CampSetup["startWeek"]> =>
  camp.setup.startWeek({ what: "startWeek", season, program: PROGRAM, week });

const uses = async (
  camp: SetupUnderTest,
  kind: "groups" | "activities" | "programs" | "weeks",
  id: string,
  season = SEASON
): Promise<number> =>
  answerOf(await camp.setup.uses({ what: "uses", season, kind, id })).schedules;

const CHANGED: { readonly failure: Failure } = {
  failure: {
    kind: "changedSince",
    problem: { season: SEASON, says: "setupChangedSince" }
  }
};

export const setupCases: Readonly<
  Record<string, (camp: SetupUnderTest) => Promise<void>>
> = {
  "WEEK-2.1, PROG-1.3: a new season comes with its program and its weeks":
    async (camp) => {
      const made = answerOf(await camp.setup.save(aSeason(camp.words)));
      const { seen, ...setup } = await open(camp.setup);
      assert.equal(seen, made.seen);
      assert.equal(made.weeksFollowed, null);
      assert.deepEqual(setup.season, {
        id: SEASON,
        name: "Summer 2026",
        startDate: "2026-06-29",
        endDate: "2026-07-24",
        numberedDays: false,
        shrinkShortWeek: false
      });
      assert.deepEqual(setup.programs, [
        {
          id: PROGRAM,
          name: "Main",
          days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
          sortOrder: 1
        }
      ]);
      assert.deepEqual(
        setup.weeks.map(({ name, startDate, endDate, sortOrder }) => [
          name,
          startDate,
          endDate,
          sortOrder
        ]),
        [
          ["Week 1", "2026-06-29", "2026-07-03", 1],
          ["Week 2", "2026-07-06", "2026-07-10", 2],
          ["Week 3", "2026-07-13", "2026-07-17", 3],
          ["Week 4", "2026-07-20", "2026-07-24", 4]
        ]
      );
    },

  "WEEK-1.3, WEEK-1.8: a new season that can't be makes nothing": async (
    camp
  ) => {
    answerOf(await camp.setup.save(aSeason(camp.words)));
    // The same name but for its capitals and the space after it.
    const twice = aSeason(camp.words, "season-b", "SUMMER 2026 ");
    assert.deepEqual(await camp.setup.save(twice), {
      failure: {
        kind: "refused",
        problem: {
          kind: "seasons",
          id: "season-b",
          about: "name",
          words: 'There is already a season called "SUMMER 2026".',
          says: "notAllowed"
        }
      }
    });
    const nothing = await camp.setup.read({
      what: "setup",
      season: "season-b"
    });
    assert.deepEqual(nothing, {
      failure: {
        kind: "refused",
        problem: { season: "season-b", says: "noSuchSeason" }
      }
    });
    const typed = { name: "Fall 2026", program: "Main" };
    const backwards = newSeason(
      { ...typed, startDate: "2026-07-24", endDate: "2026-06-29" },
      camp.words
    );
    assert.ok("failure" in backwards && backwards.failure.kind === "refused");
    assert.equal(
      backwards.failure.problem["words"],
      '"Fall 2026": Last day is before First day.'
    );
    const weekend = newSeason(
      { ...typed, startDate: "2026-07-04", endDate: "2026-07-05" },
      camp.words
    );
    assert.ok("failure" in weekend && weekend.failure.kind === "refused");
    assert.equal(weekend.failure.problem.says, "noWeeks");
  },

  "every kind of record is kept as it was sent, and is there when the camp is opened again":
    async (camp) => {
      const setup = await full(camp);
      for (const change of EVERY_KIND) {
        assert.ok(change.do === "add");
        const { kind, row } = change;
        assert.ok(kind !== "seasons");
        assert.ok(
          setup[kind].some((one) => {
            try {
              assert.deepEqual(one, row);
              return true;
            } catch {
              return false;
            }
          }),
          `${kind}: ${JSON.stringify(row)}`
        );
      }
      assert.deepEqual(pointsAtNothing(setup), []);
      assert.deepEqual(await open(await camp.again()), setup);
    },

  "a change replaces the row whole and no other": async (camp) => {
    const before = await full(camp);
    const [swim] = before.activities.filter(({ id }) => id === "swim");
    assert.ok(swim);
    const changed = {
      ...swim,
      name: `Swim & "Dive" <b>'; DROP TABLE x; --`,
      location: null,
      timesPerWeekMax: null,
      noWeeklyMax: true
    };
    const answer = await saved(camp, before, put("activities", changed));
    const after = await open(camp.setup);
    assert.deepEqual(after, {
      ...before,
      seen: answer.seen,
      activities: before.activities.map((row) =>
        row.id === "swim" ? changed : row
      )
    });
  },

  "the season itself, and a camp word, can be changed": async (camp) => {
    const first = await full(camp);
    await saved(
      camp,
      first,
      put("seasons", { ...first.season, shrinkShortWeek: true })
    );
    const before = await open(camp.setup);
    assert.equal(before.season.shrinkShortWeek, true);
    await saved(
      camp,
      before,
      put("seasons", { ...before.season, name: "Summer", numberedDays: true }),
      gone("campWords", "Group"),
      add("campWords", {
        term: "Week",
        singular: "Session",
        plural: "Sessions"
      })
    );
    const after = await open(camp.setup);
    assert.deepEqual(after.season, {
      ...before.season,
      name: "Summer",
      numberedDays: true
    });
    assert.deepEqual(after.campWords, [
      { term: "Week", singular: "Session", plural: "Sessions" }
    ]);
  },

  "all or none: one row that can't be stops the rest": async (camp) => {
    await full(camp);
    await refusedEach(camp, [
      [
        "the last of three",
        [
          add("staffMembers", { id: "dana", name: "Dana", sortOrder: null }),
          gone("leaders", "leads"),
          add("leaders", {
            id: "leads-2",
            activity: "swim",
            staffMember: "nobody"
          })
        ],
        {
          kind: "leaders",
          id: "leads-2",
          link: "staffMember",
          says: "linkToNothing"
        }
      ]
    ]);
  },

  "API-1.126: the same save sent again is answered the same and changes nothing":
    async (camp) => {
      const made = aSeason(camp.words);
      const first = await camp.setup.save(made);
      assert.deepEqual(await camp.setup.save(made), first);
      const before = await open(camp.setup);
      const change = changeOf(
        before,
        add("staffMembers", { id: "sam", name: "Sam", sortOrder: null })
      );
      const done = await camp.setup.save(change);
      const after = await open(camp.setup);
      assert.deepEqual(await camp.setup.save(change), done);
      assert.deepEqual(await open(camp.setup), after);
      // Still known once someone has changed it since, and by a camp opened afresh.
      await saved(camp, after, gone("staffMembers", "sam"));
      const later = await open(camp.setup);
      assert.deepEqual(await (await camp.again()).save(change), done);
      assert.deepEqual(await camp.setup.save(made), first);
      assert.deepEqual(await open(camp.setup), later);
    },

  "at the same moment, the same save is done once": async (camp) => {
    const change = aSeason(camp.words);
    const [one, two] = await Promise.all([
      camp.setup.save(change),
      camp.setup.save(change)
    ]);
    answerOf(one);
    assert.deepEqual(one, two);
  },

  "CORE-6.26: two people saving at once: one is kept, the other is told":
    async (camp) => {
      const before = await full(camp);
      const both = await Promise.all(
        ["Dana", "Noa"].map((name) =>
          camp.setup.save(
            changeOf(
              before,
              add("staffMembers", { id: name, name, sortOrder: null })
            )
          )
        )
      );
      assert.equal(both.filter((one) => "answer" in one).length, 1);
      assert.deepEqual(
        both.filter((one) => "failure" in one),
        [CHANGED]
      );
      const { staffMembers } = await open(camp.setup);
      assert.equal(staffMembers.length, 2);
    },

  "CORE-6.26: a change made from older setup is refused as changed since":
    async (camp) => {
      const old = await full(camp);
      await saved(
        camp,
        old,
        put("locations", {
          id: "hall",
          name: "Big Hall",
          groupsThatFit: 4,
          area: null,
          sortOrder: 2
        })
      );
      const now = await open(camp.setup);
      const other = add("staffMembers", {
        id: "dana",
        name: "Dana",
        sortOrder: null
      });
      assert.deepEqual(await camp.setup.save(changeOf(old, other)), CHANGED);
      assert.deepEqual(
        await camp.setup.save({ ...changeOf(old, other), seen: "made-up" }),
        CHANGED
      );
      // A new season under an id that is taken.
      const again = aSeason(camp.words, SEASON, "Another");
      assert.deepEqual(await camp.setup.save(again), CHANGED);
      assert.deepEqual(await open(camp.setup), now);
    },

  "a save that changes nothing, of any kind, leaves the setup's `seen` as it was":
    async (camp) => {
      const before = await full(camp);
      const { season, seen, ...lists } = before;
      const unchanged = [
        put("seasons", season),
        ...LIST_KINDS.map((kind) => {
          const [row] = lists[kind];
          assert.ok(row, kind);
          return put(kind, row);
        })
      ];
      for (const row of unchanged) {
        assert.equal((await saved(camp, before, row)).seen, seen, row.kind);
      }
      assert.equal((await saved(camp, before, ...unchanged)).seen, seen);
      assert.equal((await saved(camp, before)).seen, seen);
      assert.deepEqual(await open(camp.setup), before);
    },

  "what a save answers is enough to save again": async (camp) => {
    const before = await full(camp);
    const { seen } = await saved(camp, before, gone("offerings", "offers-art"));
    assert.ok(seen !== null && seen !== before.seen);
    await saved(camp, { ...before, seen }, gone("electiveSets", "chugim"));
    assert.deepEqual((await open(camp.setup)).electiveSets, []);
  },

  "CORE-1.34: a camp word is every season's: each one's setup has changed":
    async (camp) => {
      const first = await full(camp);
      const other = aSeason(camp.words, "season-b", "Summer 2027");
      // Its rows' ids are the other season's too: a season's rows are its own.
      answerOf(await camp.setup.save(other));
      const second = await open(camp.setup, "season-b");
      assert.deepEqual(second.campWords, first.campWords);
      await saved(
        camp,
        first,
        put("campWords", { term: "Group", singular: "Cabin", plural: "Cabins" })
      );
      const change = changeOf(
        second,
        put("weeks", { ...week(second, "week-1"), name: "Opening" })
      );
      assert.deepEqual(await camp.setup.save(change), {
        failure: {
          kind: "changedSince",
          problem: { season: "season-b", says: "setupChangedSince" }
        }
      });
      const now = await open(camp.setup, "season-b");
      assert.equal(now.campWords[0]?.singular, "Cabin");
      // Any other change is that season's alone.
      const before = await open(camp.setup);
      answerOf(await camp.setup.save({ ...change, seen: now.seen }));
      assert.deepEqual(await open(camp.setup), before);
    },

  "CORE-1.34: only a term Shoresh has may have a camp word": async (camp) => {
    await full(camp);
    await refusedEach(camp, [
      [
        "not a term",
        [
          add("campWords", {
            term: "Spaceship",
            singular: "Ship",
            plural: "Ships"
          })
        ],
        { kind: "campWords", id: "Spaceship", says: "noSuchTerm" }
      ]
    ]);
  },

  "each kind's own rules are said in today's words (WEEK-1.3, PROG-1.2)":
    async (camp) => {
      const before = await full(camp);
      const [swim] = before.activities.filter(({ id }) => id === "swim");
      const [block] = before.timeBlocks;
      assert.ok(swim && block);
      const notAllowed = (
        kind: Kind,
        id: string,
        words: string,
        about?: string
      ): object => ({
        kind,
        id,
        words,
        says: "notAllowed",
        ...(about !== undefined && { about })
      });
      await refusedEach(camp, [
        [
          "a season that ends before it starts",
          [put("seasons", { ...before.season, endDate: "2026-06-01" })],
          notAllowed(
            "seasons",
            SEASON,
            '"Summer 2026": Last day is before First day.',
            "endDate"
          )
        ],
        [
          "a program that runs on no day",
          [
            put("programs", {
              id: PROGRAM,
              name: "Main",
              days: [],
              sortOrder: 1
            })
          ],
          notAllowed(
            "programs",
            PROGRAM,
            '"Main": Choose at least one day it runs.'
          )
        ],
        [
          "a week that starts on another's day, said in Shoresh's words",
          [
            put("weeks", {
              ...week(before, "week-2"),
              startDate: "2026-06-29"
            })
          ],
          notAllowed(
            "weeks",
            "week-2",
            '"Week 2": "Week 1" already starts on 6/29/2026. Each week in a season needs its own start date.'
          )
        ],
        [
          "a time block that ends before it starts",
          [
            // A refused rename is said with the name it has.
            put("timeBlocks", { ...block, name: "Early", endTime: "08:00" })
          ],
          notAllowed(
            "timeBlocks",
            block.id,
            '"First": The end time must be after the start time.'
          )
        ],
        [
          "an activity done at most fewer times than at least",
          [put("activities", { ...swim, timesPerWeekMin: 3 })],
          notAllowed(
            "activities",
            "swim",
            '"Swim": Must be at least the minimum, or tick No weekly maximum.',
            "timesPerWeekMax"
          )
        ]
      ]);
    },

  "CORE-1.37: a refusal is said in the camp's own words": async (camp) => {
    const before = await full(camp);
    await saved(
      camp,
      before,
      add("campWords", {
        term: "Week",
        singular: "Session",
        plural: "Sessions"
      })
    );
    const now = await open(camp.setup);
    const refused = await camp.setup.save(
      changeOf(
        now,
        put("weeks", { ...week(now, "week-2"), startDate: "2026-06-29" })
      )
    );
    assert.ok("failure" in refused && refused.failure.kind === "refused");
    assert.match(
      refused.failure.problem["words"] ?? "",
      /Each Session in a season needs its own start date\.$/
    );
  },

  "PROG-1.4, CORE-1.6: a time block with no name or part of day is given them":
    async (camp) => {
      const before = await full(camp);
      const block = {
        id: "third",
        program: PROGRAM,
        name: null,
        startTime: "12:00",
        endTime: "12:45",
        partOfDay: null,
        sortOrder: null
      } as const;
      await saved(camp, before, add("timeBlocks", block));
      const named = await open(camp.setup);
      const third = named.timeBlocks.find(({ id }) => id === "third");
      assert.deepEqual(third, {
        ...block,
        name: "12:00 PM – 12:45 PM",
        partOfDay: "Afternoon"
      });
      // Its name was its times, so it follows them; one a person typed stays.
      const [first] = named.timeBlocks.filter(({ id }) => id === "first");
      assert.ok(first);
      await saved(
        camp,
        named,
        put("timeBlocks", { ...third, endTime: "13:00" }),
        put("timeBlocks", { ...first, startTime: "08:30" })
      );
      const { timeBlocks } = await open(camp.setup);
      assert.deepEqual(
        timeBlocks.filter(({ id }) => id !== "second").map(({ name }) => name),
        ["First", "12:00 PM – 1:00 PM"]
      );
    },

  "a row can't be added twice, changed when it isn't there, or sent twice":
    async (camp) => {
      const before = await full(camp);
      const sam = { id: "sam", name: "Sam", sortOrder: null };
      const dana = { id: "dana", name: "Dana", sortOrder: null };
      await refusedEach(camp, [
        [
          "added again",
          [add("staffMembers", sam)],
          { kind: "staffMembers", id: "sam", says: "alreadyThere" }
        ],
        [
          "changed, not there",
          [put("staffMembers", dana)],
          { kind: "staffMembers", id: "dana", says: "noSuchRow" }
        ],
        [
          "sent twice",
          [add("staffMembers", dana), gone("staffMembers", "dana")],
          { kind: "staffMembers", id: "dana", says: "sameRowTwice" }
        ],
        [
          "another season",
          [put("seasons", { ...before.season, id: "season-b" })],
          { kind: "seasons", id: "season-b", says: "anotherSeason" }
        ],
        [
          "the season deleted with something else",
          [gone("seasons", SEASON), gone("campWords", "Group")],
          { kind: "seasons", id: SEASON, says: "seasonAlone" }
        ]
      ]);
      // Deleted by someone else meanwhile is no refusal: it is gone, as asked.
      const answer = await saved(camp, before, gone("staffMembers", "dana"));
      assert.equal(answer.seen, before.seen);
    },

  "a row points only at what is there, and at as many as it may": async (
    camp
  ) => {
    await full(camp);
    const nothing = (kind: Kind, id: string, link: string): object => ({
      kind,
      id,
      link,
      says: "linkToNothing"
    });
    await refusedEach(camp, [
      [
        "a rain plan that isn't there",
        [
          add("activities", {
            ...activity("hike", "Hike"),
            rainPlan: "nowhere"
          })
        ],
        nothing("activities", "hike", "rainPlan")
      ],
      [
        "a location that was never there",
        [
          add("locations", {
            id: "gym",
            name: "Gym",
            groupsThatFit: 1,
            area: null,
            sortOrder: null
          }),
          add("activities", { ...activity("hoops", "Hoops"), location: "yard" })
        ],
        nothing("activities", "hoops", "location")
      ],
      [
        "a location deleted in the same change",
        [
          gone("fixedActivities", "lunch"),
          gone("locations", "hall"),
          add("activities", { ...activity("hoops", "Hoops"), location: "hall" })
        ],
        {
          kind: "locations",
          id: "hall",
          by: "activities",
          row: "hoops",
          says: "inUse"
        }
      ],
      [
        "who can do it, naming both",
        [
          add("eligibilities", {
            id: "both",
            activity: "art",
            division: "juniors",
            group: "bunk-1"
          })
        ],
        { kind: "eligibilities", id: "both", says: "wrongTargets" }
      ],
      [
        "off for nothing",
        [add("weekExceptions", { ...NO_MARK, id: "none", week: "week-1" })],
        { kind: "weekExceptions", id: "none", says: "wrongTargets" }
      ],
      [
        "off at no time",
        [
          add("offTimes", {
            id: "never",
            activity: "art",
            day: null,
            timeBlock: null
          })
        ],
        { kind: "offTimes", id: "never", says: "wrongTargets" }
      ],
      [
        "added to an activity this change deletes",
        [
          gone("offerings", "offers-art"),
          gone("activities", "art"),
          add("offTimes", {
            id: "late",
            activity: "art",
            day: "Monday",
            timeBlock: null
          })
        ],
        nothing("offTimes", "late", "activity")
      ],
      [
        "a holding division with no group to hold",
        [
          add("divisions", {
            id: "holds-nobody",
            program: PROGRAM,
            name: "Nobody",
            noDivision: true,
            sortOrder: null
          })
        ],
        { kind: "divisions", id: "holds-nobody", says: "holdsNoGroup" }
      ]
    ]);
  },

  "DIV-1.2: a group moves inside its program and no further; other rows stay where they are":
    async (camp) => {
      const before = await full(camp);
      const [bunk] = before.groups;
      const [block] = before.timeBlocks;
      assert.ok(bunk && block);
      const division = {
        noDivision: false,
        sortOrder: null
      };
      await saved(
        camp,
        before,
        add("programs", {
          id: "teens",
          name: "Teens",
          days: ["Monday"],
          sortOrder: 2
        }),
        add("divisions", {
          ...division,
          id: "cit",
          program: "teens",
          name: "CIT"
        }),
        add("divisions", {
          ...division,
          id: "seniors",
          program: PROGRAM,
          name: "Seniors"
        }),
        put("groups", { ...bunk, division: "seniors" })
      );
      const after = await open(camp.setup);
      assert.equal(after.groups[0]?.division, "seniors");
      await refusedEach(camp, [
        [
          "to another program's division",
          [put("groups", { ...bunk, division: "cit" })],
          { kind: "groups", id: "bunk-1", link: "program", says: "cantMove" }
        ],
        [
          "a time block to another program",
          [put("timeBlocks", { ...block, program: "teens" })],
          {
            kind: "timeBlocks",
            id: block.id,
            link: "program",
            says: "cantMove"
          }
        ]
      ]);
    },

  "a row that is part of another never moves to a different one": async (
    camp
  ) => {
    const all = await full(camp);
    await saved(
      camp,
      all,
      add("programs", {
        id: "teens",
        name: "Teens",
        days: ["Monday"],
        sortOrder: 2
      }),
      add("electiveSets", { id: "clubs", name: "Clubs" })
    );
    const now = await open(camp.setup);
    const moves = [
      ["divisions", "program", "teens"],
      ["timeBlocks", "program", "teens"],
      ["fixedActivities", "program", "teens"],
      ["recurringActivities", "program", "teens"],
      ["eligibilities", "activity", "games"],
      ["offTimes", "activity", "games"],
      ["leaders", "activity", "games"],
      ["offerings", "electiveSet", "clubs"],
      ["weekExceptions", "week", "week-3"]
    ] as const;
    await refusedEach(
      camp,
      moves.map(([kind, link, to]) => {
        const [row] = now[kind];
        assert.ok(row, kind);
        return [
          kind,
          [put(kind, { ...row, [link]: to })],
          { kind, id: row.id, link, says: "cantMove" }
        ];
      })
    );
  },

  "DIV-1.1: a group in no division is held alone, and its holding record goes with it":
    async (camp) => {
      const before = await full(camp);
      const bunk = {
        name: "CIT",
        division: "holds-cit",
        availability: "AllDay",
        sortOrder: null
      } as const;
      await saved(
        camp,
        before,
        add("groups", { ...bunk, id: "cit" }),
        add("divisions", {
          id: "holds-cit",
          program: PROGRAM,
          name: "CIT",
          noDivision: true,
          sortOrder: null
        })
      );
      await refusedEach(camp, [
        [
          "another beside it",
          [add("groups", { ...bunk, id: "cit-2" })],
          { division: "holds-cit", group: "cit-2", says: "heldAlone" }
        ]
      ]);
      const held = await open(camp.setup);
      await saved(
        camp,
        held,
        put("groups", { ...bunk, id: "cit", division: "juniors" })
      );
      const moved = await open(camp.setup);
      assert.deepEqual(idsOf(moved.divisions), ["juniors"]);
      assert.equal(moved.groups.length, 3);
    },

  "a delete takes what only makes sense with it, and leaves nothing pointing at it (CLOSE-1.2)":
    async (camp) => {
      const goes = async (
        rows: RowChange[],
        left: Partial<Record<Exclude<Kind, "seasons" | "campWords">, string[]>>
      ): Promise<void> => {
        await saved(camp, await open(camp.setup), ...rows);
        const now = await open(camp.setup);
        assert.deepEqual(pointsAtNothing(now), []);
        for (const [kind, want] of Object.entries(left)) {
          assert.deepEqual(
            idsOf(now[kind as keyof typeof left]),
            want,
            JSON.stringify([rows, kind])
          );
        }
      };
      await full(camp);
      await goes([gone("staffMembers", "sam")], { leaders: [] });
      await goes([gone("timeBlocks", "first")], { offTimes: ["no-friday"] });
      await goes([gone("fixedActivities", "lunch")], {
        weekExceptions: [
          "off-activity",
          "off-group",
          "off-place",
          "off-recurring"
        ]
      });
      await goes([gone("recurringActivities", "shabbat")], {
        weekExceptions: ["off-activity", "off-group", "off-place"]
      });
      await goes([gone("electiveSets", "chugim")], { offerings: [] });
      await goes([gone("activities", "swim")], {
        offTimes: [],
        eligibilities: ["bunk-1-art"],
        weekExceptions: ["off-group", "off-place"]
      });
      await goes([gone("locations", "lake")], {
        weekExceptions: ["off-group"]
      });
      await goes(
        [gone("divisions", "juniors"), gone("eligibilities", "bunk-1-art")],
        { groups: [], weekExceptions: [] }
      );
      await goes([gone("weeks", "week-4")], {
        weeks: ["week-1", "week-2", "week-3"]
      });
      await goes([gone("programs", PROGRAM)], { timeBlocks: [], programs: [] });
    },

  "a delete of what setup still uses is refused, saying what uses it": async (
    camp
  ) => {
    const all = await full(camp);
    const [shabbat] = all.recurringActivities;
    assert.ok(shabbat);
    await saved(
      camp,
      all,
      add("locations", {
        id: "field",
        name: "Field",
        groupsThatFit: 9,
        area: null,
        sortOrder: 3
      }),
      put("recurringActivities", { ...shabbat, location: "field" })
    );
    const inUse = (
      kind: Kind,
      id: string,
      by: Kind,
      row: string
    ): readonly [string, RowChange[], object] => [
      `${kind} ${id}`,
      [gone(kind, id)],
      { kind, id, by, row, says: "inUse" }
    ];
    await refusedEach(camp, [
      inUse("activities", "games", "activities", "swim"),
      inUse("activities", "art", "offerings", "offers-art"),
      inUse("locations", "lake", "activities", "swim"),
      inUse("locations", "hall", "fixedActivities", "lunch"),
      inUse("locations", "field", "recurringActivities", "shabbat"),
      inUse("groups", "bunk-1", "eligibilities", "bunk-1-art"),
      inUse("divisions", "juniors", "eligibilities", "juniors-swim"),
      // It would take its division with it, and that is what is used.
      [
        "a program",
        [gone("programs", PROGRAM)],
        {
          kind: "divisions",
          id: "juniors",
          by: "eligibilities",
          row: "juniors-swim",
          says: "inUse"
        }
      ]
    ]);
    // Taken out of use in the same change, it may go.
    await saved(
      camp,
      await open(camp.setup),
      gone("offerings", "offers-art"),
      gone("activities", "art")
    );
    assert.deepEqual(idsOf((await open(camp.setup)).activities), [
      "games",
      "swim"
    ]);
  },

  "a program with fixed or recurring activities can't be deleted": async (
    camp
  ) => {
    const all = await full(camp);
    await saved(
      camp,
      all,
      gone("eligibilities", "juniors-swim"),
      gone("eligibilities", "bunk-1-art")
    );
    const usedBy = (by: Kind, row: string): object => ({
      kind: "programs",
      id: PROGRAM,
      by,
      row,
      says: "inUse"
    });
    await refusedEach(camp, [
      ["fixed", [gone("programs", PROGRAM)], usedBy("fixedActivities", "lunch")]
    ]);
    await saved(camp, await open(camp.setup), gone("fixedActivities", "lunch"));
    await refusedEach(camp, [
      [
        "recurring",
        [gone("programs", PROGRAM)],
        usedBy("recurringActivities", "shabbat")
      ]
    ]);
  },

  "decision 15: deleting a bunk or activity a schedule uses is counted first, and the schedule keeps it":
    async (camp) => {
      const before = await startable(camp);
      assert.equal(await uses(camp, "groups", "bunk-1"), 0);
      answerOf(await start(camp, "week-1"));
      answerOf(await start(camp, "week-2"));
      await camp.place("week-2", { id: "games", name: "Games" });
      assert.deepEqual(
        [
          await uses(camp, "groups", "bunk-1"),
          // Away in the first week.
          await uses(camp, "groups", "bunk-2"),
          await uses(camp, "activities", "games"),
          await uses(camp, "activities", "swim"),
          await uses(camp, "programs", PROGRAM),
          await uses(camp, "weeks", "week-2"),
          await uses(camp, "weeks", "week-3")
        ],
        [2, 1, 1, 0, 1 + 1, 1, 0]
      );
      const weeks = await camp.schedules();
      await saved(
        camp,
        before,
        gone("eligibilities", "bunk-1-art"),
        gone("groups", "bunk-1"),
        gone("activities", "swim"),
        gone("activities", "games")
      );
      assert.deepEqual(await camp.schedules(), weeks);
      assert.deepEqual(
        await camp.setup.uses({
          what: "uses",
          season: SEASON,
          kind: "groups",
          id: "bunk-1"
        }),
        {
          failure: {
            kind: "refused",
            problem: { kind: "groups", id: "bunk-1", says: "noSuchRow" }
          }
        }
      );
    },

  "a week or a program takes its schedules with it, and no others": async (
    camp
  ) => {
    await startable(camp);
    answerOf(await start(camp, "week-1"));
    answerOf(await start(camp, "week-2"));
    await saved(camp, await open(camp.setup), gone("weeks", "week-1"));
    assert.deepEqual(
      (await camp.schedules()).map(({ week }) => week),
      ["week-2"]
    );
    await saved(
      camp,
      await open(camp.setup),
      gone("eligibilities", "juniors-swim"),
      gone("eligibilities", "bunk-1-art"),
      gone("programs", PROGRAM)
    );
    assert.deepEqual(await camp.schedules(), []);
  },

  "schedules are one season's, though another's rows have the same ids": async (
    camp
  ) => {
    const other = "season-b";
    const rows = EVERY_KIND.filter(({ kind }) =>
      /^(?:divisions|groups|timeBlocks|locations|activities)$/.test(kind)
    );
    for (const [season, name] of [
      [SEASON, "Summer 2026"],
      [other, "Summer 2027"]
    ] as const) {
      answerOf(await camp.setup.save(aSeason(camp.words, season, name)));
      await saved(camp, await open(camp.setup, season), ...rows);
      answerOf(await start(camp, "week-1", season));
    }
    for (const season of [SEASON, other]) {
      assert.deepEqual(
        [
          await uses(camp, "weeks", "week-1", season),
          await uses(camp, "programs", PROGRAM, season),
          await uses(camp, "groups", "bunk-1", season)
        ],
        [1, 1, 1],
        season
      );
    }
    const kept = (await camp.schedules()).filter(
      ({ season }) => season === other
    );
    assert.equal(kept.length, 1);
    await saved(camp, await open(camp.setup), gone("weeks", "week-1"));
    assert.deepEqual(await camp.schedules(), kept);
  },

  "a season takes everything in it, and nothing of another's or of the camp's":
    async (camp) => {
      await startable(camp);
      answerOf(await start(camp));
      const other = aSeason(camp.words, "season-b", "Summer 2027");
      answerOf(await camp.setup.save(other));
      const kept = await open(camp.setup, "season-b");
      const change = changeOf(await open(camp.setup), gone("seasons", SEASON));
      const answer = await camp.setup.save(change);
      assert.deepEqual(answer, {
        answer: { seen: null, weeksFollowed: null }
      });
      assert.deepEqual(
        await camp.setup.read({ what: "setup", season: SEASON }),
        {
          failure: {
            kind: "refused",
            problem: { season: SEASON, says: "noSuchSeason" }
          }
        }
      );
      assert.deepEqual(await camp.schedules(), []);
      assert.deepEqual(await open(camp.setup, "season-b"), kept);
      // Sent again it is still done; an older change to it isn't made to come back.
      assert.deepEqual(await camp.setup.save(change), answer);
      assert.deepEqual(await camp.setup.save({ ...change, rows: [] }), CHANGED);
      // Its id isn't: what was once saved under it is still known.
      const reused = aSeason(camp.words, SEASON, "Another");
      assert.deepEqual(await camp.setup.save(reused), CHANGED);
      // Its name is free again.
      answerOf(
        await camp.setup.save(aSeason(camp.words, "season-c", "Summer 2026"))
      );
    },

  "WEEK-2.7: a program's new days move the weeks in the same save, each keeping its name":
    async (camp) => {
      const before = await startable(camp);
      const [main] = before.programs;
      assert.ok(main);
      answerOf(await start(camp, "week-1"));
      const weeks = await camp.schedules();
      const { weeksFollowed } = await saved(
        camp,
        before,
        put("programs", { ...main, days: [...main.days, "Saturday"] })
      );
      const after = await open(camp.setup);
      assert.deepEqual(
        after.weeks.map(({ name, startDate, endDate }) => [
          name,
          startDate,
          endDate
        ]),
        [
          ["Week 1", "2026-06-29", "2026-07-04"],
          ["Week 2", "2026-07-06", "2026-07-11"],
          ["Week 3", "2026-07-13", "2026-07-18"],
          // The season's last day.
          ["Week 4", "2026-07-20", "2026-07-24"]
        ]
      );
      assert.ok(weeksFollowed !== null && "moved" in weeksFollowed);
      assert.deepEqual(weeksFollowed.moved[0], {
        week: "week-1",
        wasStart: "2026-06-29",
        wasEnd: "2026-07-03",
        startDate: "2026-06-29",
        endDate: "2026-07-04"
      });
      assert.equal(weeksFollowed.moved.length, 3);
      assert.deepEqual(await camp.schedules(), weeks);
    },

  "WEEK-2.7: no week moves off a day its schedule holds, or when there would be more or fewer; why is said":
    async (camp) => {
      const before = await startable(camp);
      const [main] = before.programs;
      assert.ok(main);
      answerOf(await start(camp, "week-2"));
      const held = await saved(
        camp,
        before,
        put("programs", { ...main, days: ["Monday", "Tuesday"] })
      );
      assert.deepEqual(held.weeksFollowed, { left: "dayHeld", week: "week-2" });
      const kept = await open(camp.setup);
      assert.deepEqual(kept.weeks, before.weeks);
      assert.deepEqual(kept.programs[0]?.days, ["Monday", "Tuesday"]);
      // A week added by hand: the days no longer make as many as there are.
      await saved(
        camp,
        kept,
        add("weeks", {
          id: "extra",
          name: "Family camp",
          startDate: "2026-07-25",
          endDate: "2026-07-26",
          sortOrder: 5
        })
      );
      const more = await saved(
        camp,
        await open(camp.setup),
        put("programs", { ...main, days: ["Monday"] })
      );
      assert.deepEqual(more.weeksFollowed, {
        left: "otherCount",
        now: 5,
        would: 4
      });
    },

  "WEEK-2.7: no week moves off its schedule's day before its new first one":
    async (camp) => {
      const before = await startable(camp);
      const [main] = before.programs;
      assert.ok(main);
      answerOf(await start(camp, "week-1"));
      const { weeksFollowed } = await saved(
        camp,
        before,
        put("programs", {
          ...main,
          days: main.days.filter((day) => day !== "Monday")
        })
      );
      assert.deepEqual(weeksFollowed, { left: "dayHeld", week: "week-1" });
      assert.deepEqual((await open(camp.setup)).weeks, before.weeks);
    },

  "two weeks may swap their dates in one save (Apex `WeekTriggerHandler`)":
    async (camp) => {
      const before = await full(camp);
      const one = week(before, "week-1");
      const two = week(before, "week-2");
      const swapped = [
        { ...one, startDate: two.startDate, endDate: two.endDate },
        { ...two, startDate: one.startDate, endDate: one.endDate }
      ];
      await saved(camp, before, ...swapped.map((row) => put("weeks", row)));
      assert.deepEqual((await open(camp.setup)).weeks, [
        ...swapped,
        ...before.weeks.slice(2)
      ]);
    },

  "WEEK-2.7: a save that writes the weeks itself keeps them as written": async (
    camp
  ) => {
    const before = await full(camp);
    const [main] = before.programs;
    assert.ok(main);
    const typed = { ...week(before, "week-1"), endDate: "2026-07-02" };
    const { weeksFollowed } = await saved(
      camp,
      before,
      put("programs", { ...main, days: [...main.days, "Saturday"] }),
      put("weeks", typed)
    );
    assert.equal(weeksFollowed, null);
    assert.deepEqual(await open(camp.setup).then((now) => now.weeks), [
      typed,
      ...before.weeks.slice(1)
    ]);
  },

  "a week is started blank, once: its days, its time blocks, the groups at camp":
    async (camp) => {
      await startable(camp);
      const [one, two] = await Promise.all([start(camp), start(camp)]);
      assert.deepEqual(
        [answerOf(one), answerOf(two)].map(({ started }) => started).sort(),
        [false, true]
      );
      const [kept, ...others] = await camp.schedules();
      assert.ok(kept);
      assert.deepEqual(others, []);
      assert.deepEqual(
        kept.days.map(({ date }) => date),
        ["2026-06-29", "2026-06-30", "2026-07-01", "2026-07-02", "2026-07-03"]
      );
      assert.deepEqual(kept.days[0], {
        date: "2026-06-29",
        blocks: [
          { id: "first", name: "First", startTime: "09:00", endTime: "09:45" },
          { id: "second", name: "Second", startTime: "13:00", endTime: "13:45" }
        ],
        // Bunk 2 is off this week.
        groups: [{ id: "bunk-1", name: "Bunk 1" }],
        items: [],
        rows: [","],
        locks: []
      });
      // Started again after someone filled it in, it is as they left it.
      await camp.place("week-1", { id: "art", name: "Art" });
      const filled = await camp.schedules();
      assert.deepEqual(answerOf(await start(camp)), { started: false });
      assert.deepEqual(await camp.schedules(), filled);
      await camp.again();
      assert.deepEqual(await camp.schedules(), filled);
    },

  "a week that can't be started says why, and isn't": async (camp) => {
    answerOf(await camp.setup.save(aSeason(camp.words)));
    assert.deepEqual(await start(camp), {
      failure: {
        kind: "refused",
        problem: {
          program: PROGRAM,
          week: "week-1",
          words: "Add time blocks to Main first.",
          says: "cantStartWeek"
        }
      }
    });
    assert.deepEqual(await camp.schedules(), []);
    // What a new week can't place yet stops it, but not in a week it is off.
    await saved(
      camp,
      await open(camp.setup),
      ...EVERY_KIND.filter(
        ({ kind }) => !/^(?:electiveSets|offerings|campWords)$/.test(kind)
      )
    );
    const held = await start(camp, "week-1");
    assert.ok("failure" in held && held.failure.kind === "refused");
    assert.equal(
      held.failure.problem["words"],
      "Fixed activities and recurring activities would have to be placed in Main's week, which a new week can't do yet."
    );
    assert.deepEqual(answerOf(await start(camp, "week-2")), { started: true });
    await saved(
      camp,
      await open(camp.setup),
      add("electiveSets", { id: "chugim", name: "Chugim" })
    );
    const elective = await start(camp, "week-3");
    assert.ok("failure" in elective && elective.failure.kind === "refused");
    assert.match(elective.failure.problem["words"] ?? "", /elective sets/);
  },

  "what isn't a change is refused, saying which part": async (camp) => {
    const before = await full(camp);
    const sam = { id: "sam", name: "Sam", sortOrder: null };
    const cases: readonly [unknown, string, string][] = [
      [{ do: "add", kind: "campers", row: sam }, "requestMissing", "kind"],
      [
        { do: "add", kind: "staffMembers", row: { ...sam, role: "x" } },
        "unknownField",
        "row.role"
      ],
      [
        { do: "change", kind: "staffMembers", row: { ...sam, name: " " } },
        "requestMissing",
        "row.name"
      ],
      // Half an emoji: the camp's own tables would change it unsaid.
      [
        { do: "add", kind: "staffMembers", row: { ...sam, name: "S\ud83d" } },
        "requestMissing",
        "row.name"
      ],
      [{ do: "delete", kind: "staffMembers", row: sam }, "requestMissing", "do"]
    ];
    for (const [row, says, field] of cases) {
      const sent = {
        ...changeOf(before),
        rows: [row]
      } as unknown as SetupChange;
      assert.deepEqual(await camp.setup.save(sent), {
        failure: {
          kind: "refused",
          problem: { field: `rows[0].${field}`, says }
        }
      });
    }
    assert.deepEqual(await open(camp.setup), before);
  }
};

function week(setup: OpenedSetup, id: string): OpenedSetup["weeks"][number] {
  const found = setup.weeks.find((one) => one.id === id);
  assert.ok(found, id);
  return found;
}
