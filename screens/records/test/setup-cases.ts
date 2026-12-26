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
import type { CampRecords, Day } from "../records.ts";
import {
  setupChange,
  LIST_KINDS,
  type CampSetup,
  type Kind,
  type OpenedSetup,
  type RowChange,
  type SentRow,
  type SetupChange,
  type SetupSaved
} from "../setup.ts";
import { readAs } from "../shape.ts";
import type { SetupWords } from "../../setup/words.ts";

/** A camp with nothing in it, new for each case. */
export interface SetupUnderTest {
  readonly setup: CampSetup;
  /** Its weeks, read as a page reads one. */
  readonly records: Pick<CampRecords, "read">;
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
  /** Moves a fixed activity where no save would put it, as a camp from before the check may have it. */
  readonly moveUnchecked: (
    fixedActivity: string,
    timeBlock: string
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

export function answerOf<T>(answer: Answer<T>): T {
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

export const NO_MARK = {
  activity: null,
  location: null,
  group: null,
  fixedActivity: null,
  recurringActivity: null
};

/** Meets on two days, for a double period (ELECT-7.5). */
const CHUGIM: SentRow<"electiveSets"> = {
  id: "chugim",
  name: "Chugim",
  timeBlock: "first",
  lastTimeBlock: "second",
  days: ["Monday", "Wednesday"]
};

/** An elective set with no time is never placed by a new week. */
const NO_TIME = { timeBlock: null, lastTimeBlock: null, days: [] };

/** A special day's own schedule: Swim over both its time blocks, for one of its two groups. */
export const PLAN: NonNullable<SentRow<"specialDays">["plan"]> = {
  revision: 1,
  blocks: [
    { id: "b1", name: "First", startTime: "09:00", endTime: "09:45" },
    { id: "b2", name: "Lunch", startTime: "12:00", endTime: "12:30" }
  ],
  groups: [
    { id: "bunk-1", name: "Bunk 1" },
    { id: "bunk-2", name: "Bunk 2" }
  ],
  items: [{ kind: "A", id: "swim", name: "Swim" }],
  rows: ["1,^", ","]
};

export const COLOR_WAR: SentRow<"specialDays"> = {
  id: "color-war",
  name: "Color War",
  notes: "Two teams",
  plan: PLAN,
  sortOrder: 1
};
export const CARNIVAL: SentRow<"specialEvents"> = {
  id: "carnival",
  name: "Carnival",
  notes: null,
  plan: null,
  sortOrder: null,
  location: "hall"
};

/** At least one row of every kind, pointing at each other every way they can. */
export const EVERY_KIND: readonly RowChange[] = [
  // Last to first, on purpose: the order rows are sent in makes no difference.
  add("specialDates", {
    id: "war-on-tuesday",
    week: "week-4",
    day: "Tuesday",
    specialDay: "color-war",
    specialEvent: null
  }),
  add("specialDates", {
    id: "carnival-on-tuesday",
    week: "week-4",
    day: "Tuesday",
    specialDay: null,
    specialEvent: "carnival"
  }),
  add("specialEvents", CARNIVAL),
  add("specialDays", COLOR_WAR),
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
    noSeatLimit: false,
    minimumToRun: 6
  }),
  add("whoRows", {
    id: "for-juniors",
    recurringActivity: "shabbat",
    electiveSet: null,
    division: "juniors",
    group: null
  }),
  add("whoRows", {
    id: "for-bunk-2",
    recurringActivity: null,
    electiveSet: "chugim",
    division: null,
    group: "bunk-2"
  }),
  add("electiveSets", CHUGIM),
  add("recurringActivities", {
    id: "shabbat",
    program: PROGRAM,
    name: "Shabbat",
    days: ["Thursday"],
    timeBlock: "first",
    lastTimeBlock: "first",
    length: 1,
    location: null,
    sortOrder: 1
  }),
  add("fixedActivities", {
    id: "lunch",
    program: PROGRAM,
    name: "Lunch",
    timeBlock: "second",
    lastTimeBlock: "second",
    length: 1,
    earlyBlocks: 1,
    earlyDay: "Friday",
    location: "hall",
    sortOrder: 1
  }),
  add("leaders", { id: "leads", activity: "swim", staffMember: "sam" }),
  add("staffMembers", { id: "sam", name: "Sam (made up)", sortOrder: 1 }),
  add("offTimes", {
    id: "no-friday",
    activity: "swim",
    day: "Friday",
    timeBlock: "second"
  }),
  add("offTimes", {
    id: "not-first",
    activity: "art",
    day: "Monday",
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

export async function saved(
  camp: SetupUnderTest,
  from: OpenedSetup,
  ...rows: RowChange[]
): Promise<SetupSaved> {
  return answerOf(await camp.setup.save(changeOf(from, ...rows)));
}

/** Each of these is refused for this, and leaves the setup and every started week as they were. */
export async function refusedEach(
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

/** A rule's sentence, for a row of a kind. */
export const notAllowed = (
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
    "lastTimeBlock",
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

  "what is kept is what was sent, whatever its sender does with it next":
    async (camp) => {
      const now = await full(camp);
      const art = now.activities.find(({ id }) => id === "art");
      assert.ok(art);
      const row = { ...art, name: "Pottery" };
      const saving = camp.setup.save(changeOf(now, put("activities", row)));
      row.name = "Typed since";
      answerOf(await saving);
      const after = await open(camp.setup);
      assert.equal(
        after.activities.find(({ id }) => id === "art")?.name,
        "Pottery"
      );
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

  "every kind with a name: too long, or blank, is refused in today's words, and neither is kept":
    async (camp) => {
      const { season, seen, ...lists } = await full(camp);
      assert.notEqual(seen, "");
      const rows: [Kind, { readonly id: string; readonly name: string }][] = [
        ["seasons", season],
        ...LIST_KINDS.flatMap(
          (kind): [Kind, { readonly id: string; readonly name: string }][] => {
            const [row] = lists[kind];
            assert.ok(row, kind);
            return "name" in row ? [[kind, row]] : [];
          }
        )
      ];
      // Every kind Salesforce gives a name of its own but the camp's words.
      assert.equal(rows.length, 14);
      const longest = "x".repeat(80);
      const change = (kind: Kind, row: object): RowChange =>
        ({ do: "change", kind, row }) as unknown as RowChange;
      await refusedEach(
        camp,
        rows.flatMap(([kind, row]) => [
          [
            `${kind}: 81`,
            [change(kind, { ...row, name: `${longest}x` })],
            notAllowed(
              kind,
              row.id,
              `"${row.name}": Something typed is too long. Shorten it and save again.`,
              "name"
            )
          ],
          ...(kind === "timeBlocks"
            ? []
            : ([
                [
                  `${kind}: blank`,
                  [change(kind, { ...row, name: " " })],
                  {
                    ...notAllowed(
                      kind,
                      row.id,
                      `"${row.name}": Something required is blank. Fill it in and save again.`
                    ),
                    ...(kind !== "weeks" && { about: "name" })
                  }
                ]
              ] as [string, RowChange[], object][]))
        ])
      );
      for (const [kind, row] of rows) {
        const now = await open(camp.setup);
        await saved(camp, now, change(kind, { ...row, name: longest }));
      }
      const after = await open(camp.setup);
      assert.equal(after.season.name, longest);
      assert.equal(after.staffMembers[0]?.name, longest);
    },

  "a location, its area and how many groups fit (Apex `GroupsThatFitAtLeastOne`)":
    async (camp) => {
      const before = await full(camp);
      const lake = before.locations.find(({ id }) => id === "lake");
      assert.ok(lake);
      const one = notAllowed("locations", "lake", '"Lake": Must be 1 or more.');
      await refusedEach(camp, [
        ["blank", [put("locations", { ...lake, groupsThatFit: null })], one],
        ["none", [put("locations", { ...lake, groupsThatFit: 0 })], one],
        [
          "a long area",
          [put("locations", { ...lake, area: "x".repeat(81) })],
          notAllowed(
            "locations",
            "lake",
            '"Lake": Something typed is too long. Shorten it and save again.',
            "area"
          )
        ]
      ]);
      await saved(camp, before, put("locations", { ...lake, area: " " }));
      const { locations } = await open(camp.setup);
      assert.equal(locations.find(({ id }) => id === "lake")?.area, null);
    },

  "an activity's rain plan is indoors and another activity (Apex `ActivityTriggerHandler`, `ActivityDetails`)":
    async (camp) => {
      const before = await full(camp);
      const [art, games, swim] = before.activities;
      assert.ok(art && games && swim);
      const outdoors =
        '"Art": The rain plan has to be indoors. Pick an indoor one, or choose None.';
      const indoors = notAllowed("activities", "art", outdoors, "rainPlan");
      await refusedEach(camp, [
        [
          "outdoors now",
          [put("activities", { ...art, rainPlan: "swim" })],
          indoors
        ],
        [
          "outdoors as this same save leaves it",
          [
            put("activities", { ...art, rainPlan: "games" }),
            put("activities", { ...games, outdoor: true })
          ],
          indoors
        ],
        [
          "its own, said before anything else is looked at",
          [
            put("activities", { ...swim, length: 0 }),
            put("activities", { ...art, rainPlan: "art" })
          ],
          notAllowed(
            "activities",
            "art",
            "Choose a different rain plan: an activity cannot be its own.",
            "rainPlan"
          )
        ]
      ]);
      // Games is Swim's rain plan. It may go outdoors: that is no edit of Swim, sent as it is.
      await saved(
        camp,
        before,
        put("activities", { ...games, outdoor: true }),
        put("activities", swim)
      );
      // Brought indoors by the same save, it may be one.
      await saved(
        camp,
        await open(camp.setup),
        put("activities", { ...games, outdoor: false }),
        put("activities", { ...art, rainPlan: "games" })
      );
    },

  "a season made as a copy keeps each rain plan, even one made outdoors since; nothing else may (Apex `SetupWrite`, rule 2)":
    async (camp) => {
      const pool = { ...activity("pool", "Pool"), outdoor: true };
      const art = { ...activity("art", "Art"), rainPlan: "pool" };
      const made = aSeason(camp.words);
      const withRows = (how: "add" | "copy"): SetupChange => ({
        ...made,
        rows: [
          ...made.rows,
          { do: how, kind: "activities", row: pool },
          { do: how, kind: "activities", row: art }
        ]
      });
      const refusal = (id: string, name: string): object => ({
        failure: {
          kind: "refused",
          problem: notAllowed(
            "activities",
            id,
            `"${name}": The rain plan has to be indoors. Pick an indoor one, or choose None.`,
            "rainPlan"
          )
        }
      });
      assert.deepEqual(
        await camp.setup.save(withRows("add")),
        refusal("art", "Art")
      );
      answerOf(await camp.setup.save(withRows("copy")));
      const before = await open(camp.setup);
      assert.equal(
        before.activities.find(({ id }) => id === "art")?.rainPlan,
        "pool"
      );
      // In a season that is there, a row said to be a copy is held to the rule like any other.
      const late = { ...activity("late", "Late"), rainPlan: "pool" };
      assert.deepEqual(
        await camp.setup.save(
          changeOf(before, { do: "copy", kind: "activities", row: late })
        ),
        refusal("late", "Late")
      );
      // Over one that is there it is refused, and so is a copy of any other kind of row.
      await refusedEach(camp, [
        [
          "there already",
          [{ do: "copy", kind: "activities", row: { ...pool, name: "Lake" } }],
          { kind: "activities", id: "pool", says: "alreadyThere" }
        ]
      ]);
      const dock = { id: "dock", name: "Dock", groupsThatFit: 1 };
      const sent = (how: string): object => ({
        ...changeOf(before),
        rows: [
          {
            do: how,
            kind: "locations",
            row: { ...dock, area: null, sortOrder: null }
          }
        ]
      });
      assert.ok("answer" in readAs(setupChange, sent("add")));
      assert.ok("failure" in readAs(setupChange, sent("copy")));
      assert.deepEqual(await open(camp.setup), before);
    },

  "an Undo puts an activity's rain plan back, even one made outdoors since; a person may not pick it (Apex `SetupWrite`, rule 3)":
    async (camp) => {
      const before = await full(camp);
      const pool = { ...activity("yurt", "Yurt"), outdoor: true };
      const art = { ...activity("yak", "Yak"), rainPlan: "yurt" };
      await saved(
        camp,
        before,
        add("activities", pool),
        add("activities", { ...art, rainPlan: null })
      );
      const now = await open(camp.setup);
      const withPlan = (how: "change" | "putBack"): SetupChange =>
        changeOf(now, { do: how, kind: "activities", row: art });
      assert.deepEqual(await camp.setup.save(withPlan("change")), {
        failure: {
          kind: "refused",
          problem: notAllowed(
            "activities",
            "yak",
            '"Yak": The rain plan has to be indoors. Pick an indoor one, or choose None.',
            "rainPlan"
          )
        }
      });
      answerOf(await camp.setup.save(withPlan("putBack")));
      assert.equal(
        (await open(camp.setup)).activities.find(({ id }) => id === "yak")
          ?.rainPlan,
        "yurt"
      );
    },

  "an Undo brings back a row that was taken out, and puts one back that is there, and never takes one for the other (Apex `SetupWrite`, rule 3)":
    async (camp) => {
      const before = await full(camp);
      const art = activity("yak", "Yak");
      const sent = (how: "putBack" | "bringBack", row: typeof art) => ({
        do: how,
        kind: "activities" as const,
        row
      });
      const refusal = (says: string): object => ({
        failure: {
          kind: "refused",
          problem: { kind: "activities", id: "yak", says }
        }
      });
      assert.deepEqual(
        await camp.setup.save(changeOf(before, sent("putBack", art))),
        refusal("noSuchRow")
      );
      await saved(camp, before, sent("bringBack", art));
      const there = await open(camp.setup);
      assert.ok(there.activities.some(({ id }) => id === "yak"));
      assert.deepEqual(
        await camp.setup.save(changeOf(there, sent("bringBack", art))),
        refusal("alreadyThere")
      );
      await saved(camp, there, sent("putBack", { ...art, name: "Clay" }));
      assert.equal(
        (await open(camp.setup)).activities.find(({ id }) => id === "yak")
          ?.name,
        "Clay"
      );
    },

  "a fixed or recurring activity needs a length, a time and a day (Apex `SetTimeItemTriggerHandler` and its validation rules)":
    async (camp) => {
      const before = await full(camp);
      const [lunch] = before.fixedActivities;
      const [shabbat] = before.recurringActivities;
      assert.ok(lunch && shabbat);
      await saved(
        camp,
        before,
        add("programs", {
          id: "teens",
          name: "Teens",
          days: ["Monday"],
          sortOrder: 2
        }),
        add("timeBlocks", {
          id: "teens-first",
          program: "teens",
          name: "First",
          startTime: "09:00",
          endTime: "09:45",
          partOfDay: "Morning",
          sortOrder: 1
        })
      );
      const both = (
        change: object,
        says: string,
        about: string
      ): [string, RowChange[], object][] => [
        [
          `fixed: ${says}`,
          [put("fixedActivities", { ...lunch, ...change })],
          notAllowed("fixedActivities", "lunch", `"Lunch": ${says}`, about)
        ],
        [
          `recurring: ${says}`,
          [put("recurringActivities", { ...shabbat, ...change })],
          notAllowed(
            "recurringActivities",
            "shabbat",
            `"Shabbat": ${says}`,
            about
          )
        ]
      ];
      await refusedEach(camp, [
        ...both({ length: 0 }, "Must be 1 or more.", "length"),
        ...both({ length: null }, "Must be 1 or more.", "length"),
        ...both({ timeBlock: null }, "Choose when it starts.", "timeBlock"),
        [
          "no day",
          [put("recurringActivities", { ...shabbat, days: [] })],
          notAllowed(
            "recurringActivities",
            "shabbat",
            '"Shabbat": Tick at least one day.',
            "days"
          )
        ],
        [
          "another program's time block, said before the blank name and the length",
          [
            put("fixedActivities", {
              ...lunch,
              name: "",
              length: 0,
              timeBlock: "teens-first"
            })
          ],
          notAllowed(
            "fixedActivities",
            "lunch",
            '"Lunch": This time block belongs to a different program than the fixed activity.',
            "timeBlock"
          )
        ],
        [
          "a blank name, said before the length",
          [put("fixedActivities", { ...lunch, name: "", length: 0 })],
          notAllowed(
            "fixedActivities",
            "lunch",
            '"Lunch": Something required is blank. Fill it in and save again.',
            "name"
          )
        ]
      ]);
    },

  "where a fixed or recurring activity ends is worked out when its time is set, and not again (Apex `rememberLastBlocks`)":
    async (camp) => {
      const before = await full(camp);
      const [lunch] = before.fixedActivities;
      assert.ok(lunch);
      const last = async (id = "lunch"): Promise<string | null | undefined> =>
        (await open(camp.setup)).fixedActivities.find((one) => one.id === id)
          ?.lastTimeBlock;
      // What was sent for it makes no difference. (One longer than the day is refused: clash-cases.ts.)
      const daily = { ...lunch, earlyDay: null, earlyBlocks: null };
      await saved(
        camp,
        before,
        gone("recurringActivities", "shabbat"),
        put("fixedActivities", { ...daily, lastTimeBlock: null }),
        // In the same save, and first in the day though last in the order it was made.
        add("timeBlocks", {
          id: "zero",
          program: PROGRAM,
          name: "Zero",
          startTime: "08:00",
          endTime: "08:45",
          partOfDay: null,
          sortOrder: 9
        }),
        add("fixedActivities", {
          ...daily,
          id: "flag",
          name: "Flag",
          timeBlock: "zero",
          lastTimeBlock: null,
          length: 2
        })
      );
      assert.equal(await last(), "second");
      assert.equal(await last("flag"), "first");
      // A time block between them later, and a new name: it still says what it covered when it was set.
      const now = await open(camp.setup);
      const [flag] = now.fixedActivities;
      assert.ok(flag);
      await saved(
        camp,
        now,
        add("timeBlocks", {
          id: "half",
          program: PROGRAM,
          name: "Half",
          startTime: "08:45",
          endTime: "09:00",
          partOfDay: null,
          sortOrder: null
        }),
        put("fixedActivities", { ...flag, name: "Flagpole" })
      );
      assert.equal(await last("flag"), "first");
    },

  "a change of length alone moves where a fixed activity ends, and so does keeping what it covers now (Apex `rememberLastBlocks`)":
    async (camp) => {
      const before = await full(camp);
      const [lunch] = before.fixedActivities;
      const [shabbat] = before.recurringActivities;
      assert.ok(lunch && shabbat);
      const flag = {
        ...lunch,
        id: "flag",
        name: "Flag",
        timeBlock: "zero",
        lastTimeBlock: null,
        length: 1,
        earlyDay: null,
        earlyBlocks: null
      };
      const early = (
        id: string,
        startTime: string,
        endTime: string
      ): RowChange =>
        add("timeBlocks", {
          id,
          program: PROGRAM,
          name: id,
          startTime,
          endTime,
          partOfDay: null,
          sortOrder: null
        });
      const last = async (...rows: RowChange[]): Promise<unknown> => {
        await saved(camp, await open(camp.setup), ...rows);
        return (await open(camp.setup)).fixedActivities.find(
          ({ id }) => id === "flag"
        )?.lastTimeBlock;
      };
      const changed = (change: object): RowChange =>
        put("fixedActivities", { ...flag, ...change });
      assert.equal(
        await last(
          gone("recurringActivities", "shabbat"),
          gone("fixedActivities", "lunch"),
          early("zero", "07:00", "07:45"),
          early("half", "08:00", "08:45"),
          add("fixedActivities", flag)
        ),
        "zero"
      );
      // As it is kept, but longer.
      const two = { length: 2, lastTimeBlock: "zero" };
      assert.equal(await last(changed(two)), "half");
      // A new time block inside it: what it covered when it was set stays, until that is changed.
      assert.equal(await last(early("quarter", "07:45", "08:00")), "half");
      const kept = { length: 2, lastTimeBlock: "half" };
      assert.equal(await last(changed({ ...kept, name: "Flagpole" })), "half");
      assert.equal(
        await last(changed({ ...kept, lastTimeBlock: "quarter" })),
        "quarter"
      );
      // An Undo puts it back with where it ended then, though its time blocks changed since; what it
      // names must still be there (Apex `SetupWrite`, rule 3).
      const putBack = (lastTimeBlock: string): RowChange => ({
        do: "putBack",
        kind: "fixedActivities",
        row: { ...flag, length: 2, lastTimeBlock }
      });
      assert.equal(await last(changed({ length: 1 })), "zero");
      assert.equal(await last(putBack("half")), "half");
      // Even where its time blocks now come the other way round, as today: setup shows the note.
      assert.equal(await last(putBack("zero")), "zero");
      const moved = { ...flag, timeBlock: "half", lastTimeBlock: "zero" };
      assert.equal(
        await last({ do: "putBack", kind: "fixedActivities", row: moved }),
        "zero"
      );
      // A recurring activity is held to the same.
      const daily = {
        ...shabbat,
        id: "daily",
        name: "Daily",
        timeBlock: "half",
        length: 1
      };
      const putBackDaily = (lastTimeBlock: string): RowChange => ({
        do: "putBack",
        kind: "recurringActivities",
        row: { ...daily, lastTimeBlock }
      });
      await last(changed({ length: 1 }), add("recurringActivities", daily));
      await last(putBackDaily("zero"));
      assert.equal(
        (await open(camp.setup)).recurringActivities.find(
          ({ id }) => id === "daily"
        )?.lastTimeBlock,
        "zero"
      );
      const teens = {
        id: "teens",
        name: "Teens",
        days: ["Monday" as const],
        sortOrder: 2
      };
      const late = {
        id: "teens-late",
        program: "teens",
        name: "Late",
        startTime: "20:00",
        endTime: "20:45",
        partOfDay: "Afternoon" as const,
        sortOrder: 1
      };
      await refusedEach(camp, [
        [
          "gone",
          [putBack("gone")],
          {
            kind: "fixedActivities",
            id: "flag",
            link: "lastTimeBlock",
            says: "linkToNothing"
          }
        ],
        [
          "in another program",
          [
            add("programs", teens),
            add("timeBlocks", late),
            putBack("teens-late")
          ],
          {
            kind: "fixedActivities",
            id: "flag",
            link: "lastTimeBlock",
            says: "endsElsewhere"
          }
        ],
        [
          "in another program, of a recurring activity",
          [
            add("programs", teens),
            add("timeBlocks", late),
            putBackDaily("teens-late")
          ],
          {
            kind: "recurringActivities",
            id: "daily",
            link: "lastTimeBlock",
            says: "endsElsewhere"
          }
        ],
        [
          "of a row that isn't there",
          [
            {
              do: "putBack",
              kind: "fixedActivities",
              row: { ...flag, id: "never", name: "Never" }
            }
          ],
          { kind: "fixedActivities", id: "never", says: "noSuchRow" }
        ]
      ]);
    },

  "a time block something starts in can't be deleted; where something only ends, it is left with none":
    async (camp) => {
      const before = await full(camp);
      const [lunch] = before.fixedActivities;
      const [shabbat] = before.recurringActivities;
      assert.ok(lunch && shabbat);
      const usedBy = (id: string, by: Kind, row: string): object => ({
        kind: "timeBlocks",
        id,
        by,
        row,
        says: "inUse"
      });
      await refusedEach(camp, [
        [
          "fixed",
          [gone("timeBlocks", "second")],
          usedBy("second", "fixedActivities", "lunch")
        ],
        [
          "recurring",
          [gone("timeBlocks", "first"), gone("fixedActivities", "lunch")],
          usedBy("first", "recurringActivities", "shabbat")
        ],
        [
          "a set given it in the same save",
          [
            gone("timeBlocks", "first"),
            put("electiveSets", { ...CHUGIM, name: "Clubs" })
          ],
          {
            kind: "electiveSets",
            id: "chugim",
            link: "timeBlock",
            says: "linkToNothing"
          }
        ]
      ]);
      await saved(
        camp,
        before,
        gone("recurringActivities", "shabbat"),
        put("fixedActivities", { ...lunch, timeBlock: "first", length: 2 }),
        // After the one that goes, so Lunch still fits in the day.
        add("timeBlocks", {
          id: "third",
          program: PROGRAM,
          name: "Third",
          startTime: "14:00",
          endTime: "14:45",
          partOfDay: "Afternoon",
          sortOrder: 3
        })
      );
      await saved(camp, await open(camp.setup), gone("timeBlocks", "second"));
      const after = await open(camp.setup);
      const [kept] = after.fixedActivities;
      assert.deepEqual([kept?.timeBlock, kept?.lastTimeBlock], ["first", null]);
      assert.deepEqual(after.electiveSets, [
        { ...CHUGIM, lastTimeBlock: null }
      ]);
    },

  "ELECT-7.4, 7.5: an elective set's name, its time, and who it is for (Apex `ElectiveSetupTriggers`)":
    async (camp) => {
      const before = await full(camp);
      const division = { noDivision: false, sortOrder: null };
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
        add("timeBlocks", {
          id: "teens-first",
          program: "teens",
          name: "First",
          startTime: "09:00",
          endTime: "09:45",
          partOfDay: "Morning",
          sortOrder: 1
        })
      );
      const forCit = {
        id: "for-cit",
        recurringActivity: null,
        electiveSet: "chugim",
        division: "cit",
        group: null
      };
      const moved = put("electiveSets", {
        ...CHUGIM,
        timeBlock: "teens-first",
        lastTimeBlock: null
      });
      const taken = 'Another elective set in this season is called "chu GIM".';
      const later = "Choose a later time block of the same program.";
      await refusedEach(camp, [
        [
          "a name another has, spaces and capitals aside",
          [add("electiveSets", { ...NO_TIME, id: "clubs", name: " chu GIM" })],
          notAllowed("electiveSets", "clubs", `" chu GIM": ${taken}`, "name")
        ],
        ...["first", "teens-first"].map(
          (lastTimeBlock): [string, RowChange[], object] => [
            `ending at ${lastTimeBlock}`,
            [put("electiveSets", { ...CHUGIM, lastTimeBlock })],
            notAllowed(
              "electiveSets",
              "chugim",
              `"Chugim": ${later}`,
              "lastTimeBlock"
            )
          ]
        ),
        [
          "moved away from who it is for",
          [moved],
          notAllowed(
            "electiveSets",
            "chugim",
            '"Chugim": Choose Who for Teens in the same change.',
            "timeBlock"
          )
        ],
        [
          "moved, with who it is for sent wrong: said of that row",
          [
            moved,
            put("whoRows", {
              ...forCit,
              id: "for-bunk-2",
              division: "juniors"
            })
          ],
          notAllowed(
            "whoRows",
            "for-bunk-2",
            "This division belongs to a different program than the elective set."
          )
        ],
        [
          "for another program's division",
          [add("whoRows", forCit)],
          notAllowed(
            "whoRows",
            "for-cit",
            "This division belongs to a different program than the elective set."
          )
        ],
        [
          "a recurring activity for another program's division",
          [
            add("whoRows", {
              ...forCit,
              electiveSet: null,
              recurringActivity: "shabbat"
            })
          ],
          notAllowed(
            "whoRows",
            "for-cit",
            "This division belongs to a different program than the recurring activity."
          )
        ],
        [
          "for nobody",
          [add("whoRows", { ...forCit, division: null })],
          notAllowed(
            "whoRows",
            "for-cit",
            "Each row names one elective set and one division or Tzrif."
          )
        ],
        [
          "nobody's",
          [add("whoRows", { ...forCit, electiveSet: null })],
          notAllowed("whoRows", "for-cit", "Choose what this row is for.")
        ]
      ]);
      // Who it is for, changed with it.
      const now = await open(camp.setup);
      await saved(
        camp,
        now,
        moved,
        gone("whoRows", "for-bunk-2"),
        add("whoRows", forCit)
      );
      const after = await open(camp.setup);
      assert.deepEqual(idsOf(after.whoRows), ["for-cit", "for-juniors"]);
      // Its name may go to another in the same save; a set with no time keeps no last block.
      await saved(
        camp,
        after,
        add("electiveSets", { ...CHUGIM, id: "clubs", timeBlock: null }),
        put("electiveSets", {
          ...CHUGIM,
          name: "Clubs",
          timeBlock: "teens-first",
          lastTimeBlock: null
        })
      );
      const { electiveSets } = await open(camp.setup);
      assert.equal(
        electiveSets.find(({ id }) => id === "clubs")?.lastTimeBlock,
        null
      );
    },

  "ELECT-7.4: a set with no time, given another program's, must be for that program (Apex `ElectiveSetMoves`)":
    async (camp) => {
      const before = await full(camp);
      const teens = { program: "teens", sortOrder: null };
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
          ...teens,
          id: "cit",
          name: "CIT",
          noDivision: false
        }),
        add("timeBlocks", {
          ...teens,
          id: "teens-first",
          name: "First",
          startTime: "09:00",
          endTime: "09:45",
          partOfDay: "Morning"
        }),
        put("electiveSets", { ...CHUGIM, ...NO_TIME })
      );
      const given = put("electiveSets", {
        ...CHUGIM,
        timeBlock: "teens-first",
        lastTimeBlock: null
      });
      await refusedEach(camp, [
        [
          "still for Bunk 2 of Main",
          [given],
          notAllowed(
            "electiveSets",
            "chugim",
            '"Chugim": Choose Who for Teens in the same change.',
            "timeBlock"
          )
        ]
      ]);
      await saved(
        camp,
        await open(camp.setup),
        given,
        put("whoRows", {
          id: "for-bunk-2",
          recurringActivity: null,
          electiveSet: "chugim",
          division: "cit",
          group: null
        })
      );
      const [chugim] = (await open(camp.setup)).electiveSets;
      assert.equal(chugim?.timeBlock, "teens-first");
    },

  "who it is for: a second row for the same division or group is left out, unsaid (Apex `SetTimeWho.rowsFor`)":
    async (camp) => {
      const before = await full(camp);
      const [forBunk2, forJuniors] = before.whoRows;
      assert.ok(forBunk2?.group === "bunk-2" && forJuniors);
      // One there already: nothing changes.
      const answer = await saved(
        camp,
        before,
        add("whoRows", { ...forJuniors, id: "again" })
      );
      assert.equal(answer.seen, before.seen);
      const forBunk1 = { ...forBunk2, id: "for-bunk-1", group: "bunk-1" };
      await saved(
        camp,
        before,
        // Twice in one save, and the same group for something else.
        add("whoRows", forBunk1),
        add("whoRows", { ...forBunk1, id: "for-bunk-1-again" }),
        add("whoRows", {
          ...forJuniors,
          id: "shabbat-for-bunk-1",
          division: null,
          group: "bunk-1"
        })
      );
      const now = await open(camp.setup);
      assert.deepEqual(idsOf(now.whoRows), [
        "for-bunk-1",
        "for-bunk-2",
        "for-juniors",
        "shabbat-for-bunk-1"
      ]);
      // One changed to say what another does goes; one put in place of one taken away stays.
      await saved(
        camp,
        now,
        put("whoRows", { ...forBunk1, group: "bunk-2" }),
        gone("whoRows", "for-juniors"),
        add("whoRows", { ...forJuniors, id: "for-juniors-now" })
      );
      assert.deepEqual(idsOf((await open(camp.setup)).whoRows), [
        "for-bunk-2",
        "for-juniors-now",
        "shabbat-for-bunk-1"
      ]);
      // Both saying nothing: the first is refused, as one alone is.
      const nobody = { ...forBunk1, id: "nobody", group: null };
      await refusedEach(camp, [
        [
          "for nobody, twice",
          [
            add("whoRows", nobody),
            add("whoRows", { ...nobody, id: "nobody-again" })
          ],
          notAllowed(
            "whoRows",
            "nobody",
            "Each row names one elective set and one division or Tzrif."
          )
        ],
        [
          "one that is there already, added by its own id",
          [add("whoRows", forBunk2)],
          { kind: "whoRows", id: "for-bunk-2", says: "alreadyThere" }
        ]
      ]);
    },

  "an activity is offered once in a set, to at least one camper (Apex `offeringsSaving`)":
    async (camp) => {
      const before = await full(camp);
      const [art] = before.offerings;
      assert.ok(art);
      const refusedFor = (
        change: Partial<typeof art>,
        words: string,
        about: string
      ): [string, RowChange[], object] => [
        words,
        [put("offerings", { ...art, ...change })],
        notAllowed("offerings", "offers-art", words, about)
      ];
      await refusedEach(camp, [
        [
          "twice",
          [add("offerings", { ...art, id: "again", minimumToRun: 0 })],
          notAllowed(
            "offerings",
            "again",
            "This activity is already offered in this elective set.",
            "activity"
          )
        ],
        refusedFor(
          { minimumToRun: 0 },
          "Must be 1 or more, or blank for no minimum.",
          "minimumToRun"
        ),
        refusedFor(
          { seats: -1 },
          "Must be 0 or more, or tick No limit.",
          "seats"
        ),
        // The rule lets this by, as today's does; the records hold no such number.
        [
          "fewer than none, with no limit",
          [put("offerings", { ...art, seats: -1, noSeatLimit: true })],
          {
            kind: "offerings",
            id: "offers-art",
            field: "seats",
            says: "requestMissing"
          }
        ]
      ]);
      await saved(
        camp,
        before,
        put("offerings", { ...art, seats: null, minimumToRun: null })
      );
    },

  "DIV-1.1: a group can't join the record that holds another alone": async (
    camp
  ) => {
    const before = await full(camp);
    const [bunk] = before.groups;
    assert.ok(bunk);
    await saved(
      camp,
      before,
      add("divisions", {
        id: "holds-cit",
        program: PROGRAM,
        name: "CIT",
        noDivision: true,
        sortOrder: null
      }),
      add("groups", { ...bunk, id: "cit", name: "CIT", division: "holds-cit" })
    );
    await refusedEach(camp, [
      [
        "moved beside it",
        [put("groups", { ...bunk, division: "holds-cit" })],
        notAllowed("groups", "bunk-1", '"Bunk 1": Pick its division.')
      ]
    ]);
  },

  "CLOSE-1.1: a second mark for the same thing and week is left out, unsaid (Apex `WeekExceptions.newMarks`)":
    async (camp) => {
      const before = await full(camp);
      const mark = (id: string, week = "week-1"): RowChange =>
        add("weekExceptions", { ...NO_MARK, id, week, group: "bunk-2" });
      const answer = await saved(camp, before, mark("again"));
      assert.equal(answer.seen, before.seen);
      await saved(
        camp,
        before,
        mark("third", "week-3"),
        mark("third-again", "week-3")
      );
      const { weekExceptions } = await open(camp.setup);
      assert.deepEqual(
        idsOf(weekExceptions.filter(({ group }) => group === "bunk-2")),
        ["off-group", "third"]
      );
    },

  "CORE-1.34, 1.37: camp words are kept as the core tidies them, or refused in its words":
    async (camp) => {
      const before = await full(camp);
      const word = (
        singular: string,
        plural: string
      ): SentRow<"campWords"> => ({
        term: "Week",
        singular,
        plural
      });
      const refusedFor = (
        row: SentRow<"campWords">,
        words: string
      ): [string, RowChange[], object] => [
        words,
        [add("campWords", row)],
        notAllowed("campWords", row.term, words)
      ];
      await refusedEach(camp, [
        refusedFor(
          word("Session", " "),
          'Give "Week" both a singular and a plural word, or clear both.'
        ),
        refusedFor(
          { term: "Group", singular: "Cabin", plural: "Cabins" },
          "This camp already has its own word for this term. Change that one instead."
        ),
        refusedFor(
          word("x".repeat(81), "Sessions"),
          "Something typed is too long. Shorten it and save again."
        ),
        refusedFor(
          word("Session", "x".repeat(81)),
          "Something typed is too long. Shorten it and save again."
        )
      ]);
      // Typed as Shoresh's own word, it is nobody's to keep; one that was the camp's goes.
      await saved(
        camp,
        before,
        add("campWords", word("week", "weeks")),
        put("campWords", { term: "Group", singular: "", plural: "" }),
        add("campWords", {
          term: "Division",
          singular: "  Edah ",
          plural: "Edot"
        })
      );
      assert.deepEqual((await open(camp.setup)).campWords, [
        { term: "Division", singular: "Edah", plural: "Edot" }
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
        notAllowed(
          "eligibilities",
          "both",
          "Name exactly one target, not both and not neither."
        )
      ],
      [
        "off for nothing",
        [add("weekExceptions", { ...NO_MARK, id: "none", week: "week-1" })],
        notAllowed(
          "weekExceptions",
          "none",
          "Choose what does not run this week."
        )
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
            timeBlock: "first"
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
          notAllowed(
            "groups",
            "bunk-1",
            '"Bunk 1": Tzrifim can move only to another division of their own program.'
          )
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
      add("electiveSets", { ...NO_TIME, id: "clubs", name: "Clubs" })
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
      ["whoRows", "electiveSet", "clubs"],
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
      await goes([gone("fixedActivities", "lunch")], {
        weekExceptions: [
          "off-activity",
          "off-group",
          "off-place",
          "off-recurring"
        ]
      });
      await goes([gone("recurringActivities", "shabbat")], {
        weekExceptions: ["off-activity", "off-group", "off-place"],
        whoRows: ["for-bunk-2"]
      });
      await goes([gone("timeBlocks", "first")], { offTimes: ["no-friday"] });
      const [chugim] = (await open(camp.setup)).electiveSets;
      // Its time went with the time block, and a set with no time has no last one.
      assert.deepEqual(chugim, { ...CHUGIM, ...NO_TIME, days: CHUGIM.days });
      await goes([gone("electiveSets", "chugim")], {
        offerings: [],
        whoRows: []
      });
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

  "a group or division named only in who something is for can't be deleted (Apex `CoverageTriggerHandler`)":
    async (camp) => {
      const all = await full(camp);
      const inUse = (kind: Kind, id: string, row: string): object => ({
        kind,
        id,
        by: "whoRows",
        row,
        says: "inUse"
      });
      const juniors = [
        gone("eligibilities", "juniors-swim"),
        gone("eligibilities", "bunk-1-art")
      ];
      await refusedEach(camp, [
        [
          "a group, by an elective set",
          [gone("groups", "bunk-2")],
          inUse("groups", "bunk-2", "for-bunk-2")
        ],
        [
          "a division, by a recurring activity",
          [
            ...juniors,
            gone("whoRows", "for-bunk-2"),
            gone("divisions", "juniors")
          ],
          inUse("divisions", "juniors", "for-juniors")
        ]
      ]);
      await saved(
        camp,
        all,
        gone("whoRows", "for-bunk-2"),
        gone("groups", "bunk-2")
      );
      assert.deepEqual(idsOf((await open(camp.setup)).groups), ["bunk-1"]);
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
      assert.equal(
        weeksFollowed.said,
        "Week 1, Week 2, Week 3 now run Monday to Saturday. Week 4 stops at the season's last day."
      );
      assert.deepEqual(await camp.schedules(), weeks);
    },

  "WEEK-2.7: two programs' days changed in one save: the weeks follow both, once":
    async (camp) => {
      const before = await startable(camp);
      const [main] = before.programs;
      assert.ok(main);
      const teens = {
        id: "teens",
        name: "Teens",
        days: ["Monday"],
        sortOrder: 2
      } satisfies SentRow<"programs">;
      await saved(camp, before, add("programs", teens));
      const { weeksFollowed } = await saved(
        camp,
        await open(camp.setup),
        put("programs", { ...main, days: ["Tuesday", "Wednesday"] }),
        put("programs", { ...teens, days: ["Thursday", "Saturday"] })
      );
      const after = await open(camp.setup);
      assert.deepEqual(
        after.programs.map(({ days }) => days),
        [
          ["Tuesday", "Wednesday"],
          ["Thursday", "Saturday"]
        ]
      );
      assert.deepEqual(
        after.weeks.map(({ startDate, endDate }) => [startDate, endDate]),
        [
          ["2026-06-30", "2026-07-04"],
          ["2026-07-07", "2026-07-11"],
          ["2026-07-14", "2026-07-18"],
          // Its Saturday is after the season's last day, and nothing runs on Fridays.
          ["2026-07-21", "2026-07-23"]
        ]
      );
      assert.ok(weeksFollowed !== null && "moved" in weeksFollowed);
      assert.equal(weeksFollowed.moved.length, 4);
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
      assert.deepEqual(held.weeksFollowed, {
        left: "dayHeld",
        week: "week-2",
        said: "The weeks were left as they are: Week 2 has a schedule on a day it would no longer have. Change them on Weeks."
      });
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
        would: 4,
        said: "The weeks were left as they are: on these days the season would have 4, not 5. Change them on Weeks."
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
      assert.ok(weeksFollowed !== null && "week" in weeksFollowed);
      assert.equal(weeksFollowed.week, "week-1");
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
          // Apex ManualDrafts.startWith: activities, then BlankWeek's time blocks and groups.
          words: "Add activities first.",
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
        ({ kind }) =>
          !/^(?:electiveSets|offerings|whoRows|campWords)$/.test(kind)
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
      gone("fixedActivities", "lunch"),
      gone("recurringActivities", "shabbat"),
      add("electiveSets", { ...CHUGIM, days: ["Saturday"] })
    );
    // On no day the week runs, it would be placed nowhere.
    assert.deepEqual(answerOf(await start(camp, "week-3")), { started: true });
    await saved(camp, await open(camp.setup), put("electiveSets", CHUGIM));
    const elective = await start(camp, "week-4");
    assert.ok("failure" in elective && elective.failure.kind === "refused");
    assert.equal(
      elective.failure.problem["words"],
      "Elective sets would have to be placed in Main's week, which a new week can't do yet."
    );
    // A special day is on its Tuesday: that day starts as any other, and comes back so (SPECIAL-1.1).
    await saved(camp, await open(camp.setup), gone("electiveSets", "chugim"));
    assert.deepEqual(answerOf(await start(camp, "week-4")), { started: true });
    // The week read says which date it replaces, and an event replaces none.
    const replaced = async (): Promise<readonly string[]> =>
      answerOf(
        await camp.records.read({
          what: "week",
          season: SEASON,
          program: PROGRAM,
          week: "week-4"
        })
      ).replacedDates;
    assert.deepEqual(await replaced(), ["2026-07-21"]);
    await saved(
      camp,
      await open(camp.setup),
      gone("specialDates", "war-on-tuesday")
    );
    assert.deepEqual(await replaced(), []);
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
        { do: "change", kind: "staffMembers", row: { ...sam, sortOrder: "x" } },
        "requestMissing",
        "row.sortOrder"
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
