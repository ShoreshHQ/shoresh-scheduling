/**
 * A season's setup, in both places it is kept: what every place must do
 * (screens/records/test/setup-cases.ts), run on records kept in the browser and on the camp's own
 * tables through the real Worker and Durable Object.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { campInThisBrowser } from "../../screens/records/camp-in-browser.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import {
  setupWordsIn,
  setupWordsRequest,
  type SetupWordsAnswer
} from "../../screens/records/setup-words.ts";
import type { Saving } from "../../screens/records/failure.ts";
import type { AskCore } from "../../screens/records/in-browser.ts";
import type {
  CampRecords,
  Change,
  OpenedWeek,
  Saved
} from "../../screens/records/records.ts";
import type {
  CampSetup,
  OpenedSetup,
  RowChange,
  SetupChange,
  SetupSaved
} from "../../screens/records/setup.ts";
import {
  locksIn,
  markOf,
  marksIn,
  slotsIn
} from "../../screens/records/slots.ts";
import { clashCases } from "../../screens/records/test/clash-cases.ts";
import { specialCases } from "../../screens/records/test/special-cases.ts";
import {
  add,
  aSeason,
  changeOf,
  EVERY_KIND,
  full,
  gone,
  open,
  put,
  SEASON,
  setupCases,
  type SetupUnderTest
} from "../../screens/records/test/setup-cases.ts";
import { setupOnTheWeb } from "../../screens/records/web.ts";
import type { LocalCamp } from "../local/camp.ts";
import { workerdsOf } from "../local/processes.ts";
import { OWNER, SCHEDULER } from "../local/server.ts";
import type { Statement } from "../local/tables.ts";
import { answerTo, generated, replyTo } from "./engine.ts";
import { startPlace, type Place } from "./place.ts";
import { setupUnderTest } from "./setup-place.ts";

/** The most a request may hold (src/requests/records-door.ts). */
const MOST_BYTES = 2 * 1024 * 1024;

const EVERY_CASE = { ...setupCases, ...clashCases, ...specialCases };
const { words } = setupWordsIn(
  [],
  answerTo(setupWordsRequest([])) as SetupWordsAnswer,
  () => assert.fail("no word is saved here")
);

const askCore: AskCore = (request) => Promise.resolve(replyTo(request));

/** A tab's storage: text under one name. */
function inBrowser(
  core: AskCore = askCore
): SetupUnderTest & { readonly records: CampRecords } {
  let text: string | null = null;
  const keeping = {
    read: () => text,
    write: (kept: string) => {
      text = kept;
    }
  };
  const opened = (): ReturnType<typeof campInThisBrowser> =>
    campInThisBrowser(keeping, core);
  let camp = opened();
  const kept = (): KeptCamp => JSON.parse(text ?? "null") as KeptCamp;
  return {
    get setup() {
      return camp.setup;
    },
    get records() {
      return camp.records;
    },
    again: () => {
      camp = opened();
      return Promise.resolve(camp.setup);
    },
    words,
    schedules: () =>
      Promise.resolve(text === null ? [] : [...kept().schedules]),
    place: (week, { id, name }) => {
      const now = kept();
      text = JSON.stringify({
        ...now,
        schedules: now.schedules.map((one) =>
          one.week === week
            ? {
                ...one,
                days: one.days.map((day, d) =>
                  d === 0
                    ? {
                        ...day,
                        items: [{ kind: "A", id, name }],
                        rows: day.rows.map((row, g) =>
                          g === 0 ? `1${row}` : row
                        )
                      }
                    : day
                )
              }
            : one
        )
      });
      camp = opened();
      return Promise.resolve();
    },
    moveUnchecked: (fixedActivity, timeBlock) => {
      const now = kept();
      text = JSON.stringify({
        ...now,
        seasons: now.seasons.map((season) => ({
          ...season,
          setup: {
            ...season.setup,
            fixedActivities: season.setup.fixedActivities.map((one) =>
              one.id === fixedActivity
                ? { ...one, timeBlock, lastTimeBlock: timeBlock }
                : one
            )
          }
        }))
      });
      camp = opened();
      return Promise.resolve();
    }
  };
}

const STARTED_WEEK =
  "a started week opens as any week does, is saved, and is refused once setup changed";

/** The setup and the weeks are one camp's, whichever place keeps it. */
async function startedWeek(camp: {
  readonly setup: CampSetup;
  readonly records: CampRecords;
}): Promise<void> {
  await camp.setup.save(aSeason(words));
  await camp.setup.save(
    changeOf(
      await open(camp.setup),
      ...EVERY_KIND.filter(({ kind }) =>
        /^(?:divisions|groups|timeBlocks|locations|activities)$/.test(kind)
      )
    )
  );
  const about = { program: "main", week: "week-1" };
  const week = { what: "week", season: SEASON, ...about } as const;
  const refusedAs = (says: string, what: object = about): object => ({
    failure: { kind: "refused", problem: { ...what, says } }
  });
  assert.deepEqual(await camp.records.read(week), refusedAs("weekNotStarted"));
  assert.deepEqual(
    await camp.records.read({ ...week, week: "week-9" }),
    refusedAs("noSuchWeek", { ...about, week: "week-9" })
  );
  assert.ok(
    "answer" in (await camp.setup.startWeek({ ...week, what: "startWeek" }))
  );
  const opened = await camp.records.read(week);
  assert.ok("answer" in opened, JSON.stringify(opened));
  assert.deepEqual(opened.answer.schedule.days[0]?.rows, [",", ","]);
  const built = generated(opened.answer, 1);
  assert.ok("answer" in (await camp.records.save(built)));
  const reopened = await camp.records.read(week);
  assert.ok("answer" in reopened);
  assert.equal(reopened.answer.schedule.option, 1);
  // Another week of the same program is its own: started, it is empty, and the built one stays.
  const next = { ...week, week: "week-2" } as const;
  assert.ok(
    "answer" in (await camp.setup.startWeek({ ...next, what: "startWeek" }))
  );
  const other = await camp.records.read(next);
  assert.ok("answer" in other, JSON.stringify(other));
  assert.equal(other.answer.schedule.option, null);
  assert.equal(other.answer.week.id, "week-2");
  assert.deepEqual(await camp.records.read(week), reopened);
  // What was built is in a schedule: a delete asks about it.
  const placed = built.days.flatMap(({ items }) => items)[0]?.id ?? "";
  assert.deepEqual(
    await camp.setup.uses({
      what: "uses",
      season: SEASON,
      kind: "activities",
      id: placed
    }),
    { answer: { schedules: 1 } }
  );
  // A bunk goes: the built week keeps its row and its name, and an older build of it is refused.
  await camp.setup.save(
    changeOf(await open(camp.setup), gone("groups", "bunk-1"))
  );
  assert.deepEqual(await camp.records.save(generated(reopened.answer, 2)), {
    failure: {
      kind: "changedSince",
      problem: { ...about, says: "setupChangedSince" }
    }
  });
  const after = await camp.records.read(week);
  assert.ok("answer" in after);
  assert.deepEqual(after.answer.schedule, reopened.answer.schedule);
  assert.equal(after.answer.groups.length, 1);
}

const SECOND_PROGRAM =
  "API-1.126: a second program made since stops no save of a week";

/** A built week saved again, a change by hand and a lock, all sent once setup has another program. */
async function savedWithASecondProgram(camp: {
  readonly setup: CampSetup;
  readonly records: CampRecords;
}): Promise<void> {
  await camp.setup.save(aSeason(words));
  await camp.setup.save(
    changeOf(
      await open(camp.setup),
      ...EVERY_KIND.filter(({ kind }) =>
        /^(?:divisions|groups|timeBlocks|locations|activities)$/.test(kind)
      )
    )
  );
  const about = { season: SEASON, program: "main", week: "week-1" };
  const read = async (): Promise<OpenedWeek> => {
    const reply = await camp.records.read({ what: "week", ...about });
    assert.ok("answer" in reply, JSON.stringify(reply));
    return reply.answer;
  };
  const sends = (built: Change, { seen, schedule }: OpenedWeek): Change[] => {
    const [day] = schedule.days;
    const [group] = day?.groups ?? [];
    assert.ok(day && group);
    const before = slotsIn(day, 0);
    return [
      built,
      {
        what: "handEdit",
        ...about,
        seen,
        runs: [
          {
            date: day.date,
            group: group.id,
            timeBlocks: day.blocks.map(({ id }) => id),
            before,
            after: before.map((_, b) =>
              b === 0 && before[0] !== "A:art" ? "A:art" : ""
            ),
            locked: marksIn(day, 0),
            leaves: null
          }
        ],
        items: [{ kind: "A", id: "art", name: "Art" }]
      },
      {
        what: "locks",
        ...about,
        seen,
        lock: true,
        date: day.date,
        group: day.groups[1]?.id ?? "",
        timeBlock: null
      }
    ];
  };
  await camp.setup.startWeek({ what: "startWeek", ...about });
  const built = generated(await read(), 1);
  // One that was never started is no week to save, whichever way it is sent.
  for (const change of sends(built, await read())) {
    assert.deepEqual(
      await camp.records.save({ ...change, week: "week-2" }),
      {
        failure: {
          kind: "refused",
          problem: { program: "main", week: "week-2", says: "noSuchWeek" }
        }
      },
      change.what
    );
  }
  assert.ok("answer" in (await camp.records.save(built)));
  const before = await read();
  await camp.setup.save(
    changeOf(
      await open(camp.setup),
      add("programs", {
        id: "teens",
        name: "Teens",
        days: ["Monday"],
        sortOrder: 2
      })
    )
  );
  const [again, byHand, locks] = sends(built, before);
  assert.ok(again && byHand && locks);
  assert.deepEqual(await camp.records.save(again), {
    answer: { seen: built.seen, marksFound: [], nothingWritten: true }
  });
  for (const change of [locks, byHand]) {
    // The second time is the same save sent again, its answer lost.
    for (const time of ["first", "again"]) {
      const reply = await camp.records.save(change);
      assert.ok(
        "answer" in reply,
        `${change.what}, ${time}: ${JSON.stringify(reply)}`
      );
    }
  }
  await camp.setup.save(
    changeOf(await open(camp.setup), gone("programs", "teens"))
  );
  const [was] = before.schedule.days;
  const [day] = (await read()).schedule.days;
  assert.ok(was && day);
  assert.notDeepEqual(slotsIn(day, 0), slotsIn(was, 0));
  assert.ok(locksIn(day, 1).includes(true), "the lock is kept");
}

const TWO_PROGRAMS =
  "PROG-4.1, 4.3: a week holds its own program's setup and what the others do in it, and is built around them";

const TEENS: readonly RowChange[] = [
  add("programs", {
    id: "teens",
    name: "Teens",
    days: ["Monday", "Tuesday"],
    sortOrder: 2
  }),
  add("divisions", {
    id: "teen-division",
    program: "teens",
    name: "Teen division",
    noDivision: false,
    sortOrder: 1
  }),
  ...["teen-1", "teen-2"].map((id, sortOrder) =>
    add("groups", {
      id,
      name: id,
      division: "teen-division",
      availability: "AllDay",
      sortOrder
    })
  ),
  // It cuts across Main's First, 09:00 to 09:45.
  add("timeBlocks", {
    id: "teen-early",
    program: "teens",
    name: "Early",
    startTime: "08:30",
    endTime: "09:30",
    partOfDay: "Morning",
    sortOrder: 1
  }),
  add("timeBlocks", {
    id: "teen-late",
    program: "teens",
    name: "Late",
    startTime: "14:00",
    endTime: "14:45",
    partOfDay: "Afternoon",
    sortOrder: 2
  }),
  add("recurringActivities", {
    id: "teen-swim",
    program: "teens",
    name: "Teen swim",
    days: ["Tuesday"],
    timeBlock: "teen-early",
    lastTimeBlock: "teen-early",
    length: 1,
    location: "lake",
    sortOrder: 1
  }),
  add("fixedActivities", {
    id: "teen-flag",
    program: "teens",
    name: "Teen flag",
    timeBlock: "teen-late",
    lastTimeBlock: "teen-late",
    length: 1,
    earlyBlocks: 0,
    earlyDay: null,
    location: "hall",
    sortOrder: 1
  }),
  // For Teens only: Main's week has to hear of it, or anyone could do it.
  add("eligibilities", {
    id: "teens-games",
    activity: "games",
    division: "teen-division",
    group: null
  })
];

/** Two programs share a lake two groups fit at, and a hall. */
async function twoPrograms(camp: {
  readonly setup: CampSetup;
  readonly records: CampRecords;
}): Promise<void> {
  await camp.setup.save(aSeason(words));
  await camp.setup.save(
    changeOf(
      await open(camp.setup),
      ...EVERY_KIND.filter(({ kind }) =>
        /^(?:divisions|groups|timeBlocks|locations|activities)$/.test(kind)
      )
    )
  );
  // Swim every day and nothing else, for as many as the lake fits.
  const { activities } = await open(camp.setup);
  await camp.setup.save(
    changeOf(
      await open(camp.setup),
      ...activities.map((one) => {
        const times = one.id === "swim" ? 5 : 0;
        return put("activities", {
          ...one,
          timesPerWeekMin: times,
          timesPerWeekMax: times,
          groupsAtOnce: 2
        });
      })
    )
  );
  const about = { season: SEASON, program: "main", week: "week-1" };
  const read = async (
    which: Pick<typeof about, "program" | "week"> = about
  ): Promise<OpenedWeek> => {
    const reply = await camp.records.read({ what: "week", ...about, ...which });
    assert.ok("answer" in reply, JSON.stringify(reply));
    return reply.answer;
  };
  /** Which days a group swims in Main's First. */
  const swimsFirst = (built: ReturnType<typeof generated>): string[] =>
    built.days.flatMap(({ date, items, rows }) =>
      rows.some((row) => items[Number(row.split(",")[0]) - 1]?.id === "swim")
        ? [date]
        : []
    );
  await camp.setup.startWeek({ what: "startWeek", ...about });
  const alone = await read();
  assert.deepEqual(alone.otherPrograms, []);
  assert.ok(swimsFirst(generated(alone, 1)).includes("2026-06-30"));

  const teens = { program: "teens", week: "week-1" };
  const isSetTime = ({ kind }: RowChange): boolean =>
    /^(?:fixed|recurring)Activities$/.test(kind);
  // A week with set times to lay down isn't started here yet, so theirs comes first.
  for (const rows of [
    TEENS.filter((one) => !isSetTime(one)),
    TEENS.filter(isSetTime)
  ]) {
    const made = await camp.setup.save(
      changeOf(await open(camp.setup), ...rows)
    );
    assert.ok("answer" in made, JSON.stringify(made));
    await camp.setup.startWeek({ what: "startWeek", ...about, ...teens });
  }
  const week = await read();
  const flag = {
    startTime: "14:00",
    endTime: "14:45",
    locationId: "hall",
    activityId: null,
    groups: 2,
    names: ["Teen flag"]
  };
  assert.deepEqual(week.otherPrograms, [
    { date: "2026-06-29", ...flag },
    {
      date: "2026-06-30",
      startTime: "08:30",
      endTime: "09:30",
      locationId: "lake",
      activityId: null,
      groups: 2,
      names: ["Teen swim"]
    },
    { date: "2026-06-30", ...flag }
  ]);
  // Its own setup and no other's, but for who may do what.
  const { eligibilities } = week;
  assert.deepEqual(
    { ...week, seen: "", otherPrograms: [], eligibilities: [] },
    { ...alone, seen: "", otherPrograms: [], eligibilities: [] }
  );
  assert.deepEqual(
    eligibilities.map(({ id }) => id),
    ["teens-games"]
  );
  const built = generated(week, 1);
  assert.ok(!swimsFirst(built).includes("2026-06-30"));
  assert.ok(swimsFirst(built).includes("2026-06-29"));
  assert.ok("answer" in (await camp.records.save(built)));

  // The other way round: Main holds no set time, so it is nowhere until it is published.
  const theirs = await read(teens);
  assert.deepEqual(theirs.otherPrograms, []);
  assert.deepEqual(
    [theirs.groups, theirs.timeBlocks, theirs.fixedActivities].map((rows) =>
      rows.map(({ id }) => id)
    ),
    [["teen-1", "teen-2"], ["teen-early", "teen-late"], ["teen-flag"]]
  );

  // By hand too, a week takes its own program's set times and no other's.
  const now = await read();
  const [day] = now.schedule.days;
  assert.ok(day);
  const before = slotsIn(day, 0);
  assert.deepEqual(
    await camp.records.save({
      what: "handEdit",
      ...about,
      seen: now.seen,
      runs: [
        {
          date: day.date,
          group: day.groups[0]?.id ?? "",
          timeBlocks: day.blocks.map(({ id }) => id),
          before,
          after: before.map((_slot, b) => (b === 0 ? "F:teen-flag" : "")),
          locked: marksIn(day, 0),
          leaves: null
        }
      ],
      items: [{ kind: "F", id: "teen-flag", name: "Teen flag" }]
    }),
    {
      failure: {
        kind: "refused",
        problem: {
          says: "notSetUp",
          kind: "F",
          activity: "teen-flag"
        }
      }
    }
  );
}

const MIXED =
  "a season, program and week that aren't one another's: none is opened, or saved over";

/** Two seasons and two programs, each with weeks of its own, asked for in every wrong mix. */
async function mixed(camp: {
  readonly setup: CampSetup;
  readonly records: CampRecords;
}): Promise<void> {
  const NEXT = "next-season";
  const rows = EVERY_KIND.filter(({ kind }) =>
    /^(?:divisions|groups|timeBlocks|locations|activities)$/.test(kind)
  );
  await camp.setup.save(aSeason(words));
  await camp.setup.save(changeOf(await open(camp.setup), ...rows));
  // The next season is the same again, every id its own.
  const { rows: made } = aSeason(words, NEXT, "Summer 2027");
  const ids = new Set(
    [...made, ...rows].map((one) =>
      "row" in one && "id" in one.row ? one.row.id : ""
    )
  );
  const itsOwn = <T>(all: T): T =>
    JSON.parse(JSON.stringify(all), (_key, value: unknown) =>
      typeof value === "string" && value !== NEXT && ids.has(value)
        ? `next-${value}`
        : value
    ) as T;
  await camp.setup.save(itsOwn(aSeason(words, NEXT, "Summer 2027")));
  await camp.setup.save(
    changeOf(await open(camp.setup, NEXT), ...itsOwn(rows))
  );
  const ours = { season: SEASON, program: "main", week: "week-1" };
  const theirs = { season: NEXT, program: "next-main", week: "next-week-1" };
  const teens = { ...ours, program: "teens" };
  const read = async (which: typeof ours): Promise<OpenedWeek> => {
    const reply = await camp.records.read({ what: "week", ...which });
    assert.ok("answer" in reply, JSON.stringify(reply));
    return reply.answer;
  };
  for (const which of [ours, theirs]) {
    await camp.setup.startWeek({ what: "startWeek", ...which });
    assert.ok(
      "answer" in (await camp.records.save(generated(await read(which), 1)))
    );
  }
  await camp.setup.save(
    changeOf(
      await open(camp.setup),
      ...TEENS.filter(({ kind }) => !/^(?:fixed|recurring)/.test(kind))
    )
  );
  const built = generated(await read(ours), 2);
  const all = async (): Promise<object[]> => [
    await read(ours),
    await read(theirs),
    await open(camp.setup),
    await open(camp.setup, NEXT)
  ];
  const before = await all();
  const refusedAs = (says: string, { program, week }: typeof ours): object => ({
    failure: { kind: "refused", problem: { says, program, week } }
  });

  const mixes = [ours.season, theirs.season].flatMap((season) =>
    [ours.program, theirs.program].flatMap((program) =>
      [ours.week, theirs.week].map((week) => ({ season, program, week }))
    )
  );
  const wrong = mixes.filter(
    (mix) => ![ours, theirs].some((one) => isDeepStrictEqual(one, mix))
  );
  assert.equal(wrong.length, 6);
  for (const mix of [...wrong, { ...theirs, program: "teens" }]) {
    const what = JSON.stringify(mix);
    const gone = refusedAs("noSuchWeek", mix);
    assert.deepEqual(
      await camp.records.read({ what: "week", ...mix }),
      gone,
      `read ${what}`
    );
    assert.deepEqual(
      await camp.records.save({ ...built, ...mix }),
      gone,
      `save ${what}`
    );
  }
  assert.deepEqual(await all(), before);

  // A week built for one program, sent as the other's of the same season: not started, then started.
  assert.deepEqual(
    await camp.records.save({ ...built, ...teens }),
    refusedAs("noSuchWeek", teens)
  );
  await camp.setup.startWeek({ what: "startWeek", ...teens });
  const blank = await read(teens);
  assert.deepEqual(
    await camp.records.save({ ...built, ...teens, seen: blank.seen }),
    {
      failure: {
        kind: "refused",
        problem: { says: "notThisWeek", field: "days" }
      }
    }
  );
  assert.deepEqual(await read(teens), blank);
  assert.deepEqual(await all(), before);
}

const AT_ONCE =
  "a save of setup and a save of a week at the same moment: neither is made over the other";

/** Setup and a week of one camp saved together, whichever is asked first and wherever they are kept. */
async function savedAtOnce(camp: {
  readonly setup: CampSetup;
  readonly records: CampRecords;
}): Promise<void> {
  await camp.setup.save(aSeason(words));
  await camp.setup.save(
    changeOf(
      await open(camp.setup),
      ...EVERY_KIND.filter(({ kind }) =>
        /^(?:divisions|groups|timeBlocks|locations|activities)$/.test(kind)
      )
    )
  );
  const about = { season: SEASON, program: "main", week: "week-1" };
  const read = async (): Promise<OpenedWeek> => {
    const reply = await camp.records.read({ what: "week", ...about });
    assert.ok("answer" in reply, JSON.stringify(reply));
    return reply.answer;
  };
  await camp.setup.startWeek({ what: "startWeek", ...about });
  assert.ok("answer" in (await camp.records.save(generated(await read(), 1))));
  /**
   * Each group's first cell on Monday emptied, or filled. Its second is Open and locked, so the core is
   * asked about each row. `lays`: the rest of the day made so.
   */
  const byHand = (
    { seen, schedule: { days } }: OpenedWeek,
    after: string,
    lays = false
  ): Change => ({
    what: "handEdit",
    ...about,
    seen,
    runs: (days[0]?.groups ?? []).flatMap(({ id: group }, g) =>
      days.slice(0, 1).map((day) => ({
        date: day.date,
        group,
        timeBlocks: day.blocks.map(({ id }) => id),
        before: slotsIn(day, g),
        after: day.blocks.map((_, b) => (b === 0 ? after : "")),
        locked: marksIn(day, g),
        leaves: lays ? day.blocks.map((_, b) => markOf(b === 1, false)) : null
      }))
    ),
    items: after === "" ? [] : [{ kind: "A", id: "art", name: "Art" }]
  });
  assert.ok(
    "answer" in (await camp.records.save(byHand(await read(), "A:art", true)))
  );
  /** Both sent before either is answered, in this order. */
  const together = async (
    isSetupFirst: boolean,
    setupChanges: SetupChange,
    week: Change
  ): Promise<{ setup: Saving<SetupSaved>; week: Saving<Saved> }> => {
    if (isSetupFirst) {
      const setup = camp.setup.save(setupChanges);
      const saved = camp.records.save(week);
      return { setup: await setup, week: await saved };
    }
    const saved = camp.records.save(week);
    const setup = camp.setup.save(setupChanges);
    return { setup: await setup, week: await saved };
  };
  let named = 0;
  for (const isSetupFirst of [true, false]) {
    const rename = async (): Promise<{ name: string; change: SetupChange }> => {
      const now = await open(camp.setup);
      const games = now.activities.find(({ id }) => id === "games");
      assert.ok(games);
      const name = `Games ${String(++named)}`;
      return {
        name,
        change: changeOf(now, put("activities", { ...games, name }))
      };
    };
    const nameNow = async (): Promise<string | undefined> =>
      (await open(camp.setup)).activities.find(({ id }) => id === "games")
        ?.name;
    // By hand: both are kept, since a change to setup doesn't stop one (GEN-9.9).
    for (const [first, after] of [
      ["A:art", ""],
      ["", "A:art"]
    ] as const) {
      // Placed by hand, a cell is locked (LOCK-1.1): only the second is to be.
      await camp.records.save(byHand(await read(), first, true));
      const { name, change } = await rename();
      const replies = await together(
        isSetupFirst,
        change,
        byHand(await read(), after)
      );
      assert.ok("answer" in replies.setup, JSON.stringify(replies));
      assert.ok("answer" in replies.week, JSON.stringify(replies));
      const now = await read();
      const [day] = now.schedule.days;
      assert.ok(day);
      assert.equal(slotsIn(day, 0)[0], after);
      assert.equal(await nameNow(), name);
    }
    // Built: kept with the setup it was made from, or refused because that changed first.
    const before = await read();
    const { name, change } = await rename();
    const built = generated(before, before.schedule.option === 2 ? 3 : 2);
    const replies = await together(isSetupFirst, change, built);
    assert.ok("answer" in replies.setup, JSON.stringify(replies));
    assert.equal(await nameNow(), name);
    const now = await read();
    if ("answer" in replies.week) {
      assert.equal(now.schedule.option, built.option);
      assert.notEqual(
        now.seen,
        replies.week.answer.seen,
        "setup came after it"
      );
    } else {
      assert.ok("failure" in replies.week);
      assert.deepEqual(replies.week.failure, {
        kind: "changedSince",
        problem: {
          program: "main",
          week: "week-1",
          says: "setupChangedSince"
        }
      });
      assert.deepEqual(now.schedule, before.schedule);
    }
  }
  // Two saves of setup made from the same one, each asking the core whether it clashes: one is kept.
  const setup = await open(camp.setup);
  const twice = await Promise.all(
    EVERY_KIND.filter(({ kind }) => /^(?:fixed|recurring)/.test(kind)).map(
      (row) => camp.setup.save(changeOf(setup, row))
    )
  );
  assert.equal(twice.length, 2);
  assert.deepEqual(
    twice.flatMap((reply) => ("failure" in reply ? [reply.failure] : [])),
    [
      {
        kind: "changedSince",
        problem: { season: SEASON, says: "setupChangedSince" }
      }
    ]
  );
  const { fixedActivities, recurringActivities } = await open(camp.setup);
  assert.equal(fixedActivities.length + recurringActivities.length, 1);
  // The week deleted while it is saved: it is gone, and the save doesn't bring its schedule back.
  await camp.records.save(byHand(await read(), "A:art", true));
  const last = byHand(await read(), "");
  const deleted = await together(
    false,
    changeOf(await open(camp.setup), gone("weeks", "week-1")),
    last
  );
  assert.ok("answer" in deleted.setup, JSON.stringify(deleted));
  await camp.setup.save(
    changeOf(
      await open(camp.setup),
      add("weeks", {
        id: "week-1",
        name: "Week 1",
        startDate: "2026-06-29",
        endDate: "2026-07-03",
        sortOrder: 1
      })
    )
  );
  assert.deepEqual(await camp.records.read({ what: "week", ...about }), {
    failure: {
      kind: "refused",
      problem: { program: "main", week: "week-1", says: "weekNotStarted" }
    }
  });
}

/** The core as a page has it, in a worker, slow to say whether a save may be kept. */
const inItsOwnTime: AskCore = async (request) => {
  const isSlow = /"call":"(?:lockGate|setTimeClash)"/.test(request);
  await new Promise((resolve) => setTimeout(resolve, isSlow ? 20 : 0));
  return replyTo(request);
};

describe("setup kept in the browser", () => {
  it(STARTED_WEEK, () => startedWeek(inBrowser()));
  it(SECOND_PROGRAM, () => savedWithASecondProgram(inBrowser()));
  it(TWO_PROGRAMS, () => twoPrograms(inBrowser()));
  it(MIXED, () => mixed(inBrowser()));
  it(AT_ONCE, () => savedAtOnce(inBrowser()));
  it(`${AT_ONCE}, the core answering in its own time`, () =>
    savedAtOnce(inBrowser(inItsOwnTime)));

  for (const [name, run] of Object.entries(EVERY_CASE)) {
    it(name, () => run(inBrowser()));
  }

  it("a week started while setup is being saved starts from what is saved", async () => {
    /** The core takes its time over the next thing it is asked, and over nothing after it. */
    let isSlow = false;
    const reached = Promise.withResolvers<undefined>();
    const { setup, schedules } = inBrowser(async (request) => {
      if (isSlow) {
        isSlow = false;
        reached.resolve(undefined);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return replyTo(request);
    });
    await setup.save(aSeason(words));
    await setup.save(
      changeOf(
        await open(setup),
        ...EVERY_KIND.filter(({ kind }) =>
          /^(?:divisions|groups|timeBlocks|locations|activities)$/.test(kind)
        )
      )
    );
    const now = await open(setup);
    const [bunk] = now.groups;
    assert.ok(bunk);
    isSlow = true;
    const saving = setup.save(
      changeOf(now, add("groups", { ...bunk, id: "bunk-3", name: "Bunk 3" }))
    );
    // The save has been worked out and sent on: now it waits for the core.
    await reached.promise;
    const starting = setup.startWeek({
      what: "startWeek",
      season: SEASON,
      program: "main",
      week: "week-1"
    });
    assert.ok("answer" in (await saving));
    assert.deepEqual(await starting, { answer: { started: true } });
    const [week] = await schedules();
    assert.ok(week?.days[0]?.groups.some(({ id }) => id === "bunk-3"));
  });

  it("a tab that keeps nothing still works until it closes", async () => {
    const fails = (): never => {
      throw new Error("no storage here");
    };
    const { setup } = campInThisBrowser({ read: fails, write: fails }, askCore);
    const made = aSeason(words);
    assert.ok("answer" in (await setup.save(made)));
    assert.ok(
      "answer" in (await setup.read({ what: "setup", season: made.season }))
    );
  });

  it("only the latest saves are remembered, and what made a season always is", async () => {
    const written: string[] = [];
    const { setup } = campInThisBrowser(
      {
        read: () => null,
        write: (text) => {
          written.push(text);
        }
      },
      askCore
    );
    const made = aSeason(words);
    const first = await setup.save(made);
    const changes: SetupChange[] = [];
    for (let i = 0; i < 60; i++) {
      const now = await open(setup);
      const name = `Summer ${String(i)}`;
      const change = changeOf(now, put("seasons", { ...now.season, name }));
      changes.push(change);
      assert.ok("answer" in (await setup.save(change)));
    }
    const { saves } = JSON.parse(written.at(-1) ?? "null") as KeptCamp;
    assert.equal(saves.length, 51);
    const [oldest] = changes;
    const latest = changes.at(-1);
    assert.ok(oldest && latest);
    const before = await open(setup);
    assert.deepEqual(await setup.save(made), first);
    assert.ok("answer" in (await setup.save(latest)));
    // Forgotten, it is refused: never done twice.
    assert.deepEqual(await setup.save(oldest), {
      failure: {
        kind: "changedSince",
        problem: { season: SEASON, says: "setupChangedSince" }
      }
    });
    assert.deepEqual(await open(setup), before);
  });

  it("what a screen does to what it read never reaches what is kept", async () => {
    const { setup } = inBrowser();
    const made = aSeason(words);
    await setup.save(made);
    const what = { what: "setup", season: made.season } as const;
    const first = await setup.read(what);
    assert.ok("answer" in first);
    first.answer.weeks.length = 0;
    const second = await setup.read(what);
    assert.ok("answer" in second);
    assert.equal(second.answer.weeks.length, 4);
  });

  it("the core gives no words: nothing is saved", async () => {
    let isUp = false;
    const { setup } = campInThisBrowser(
      { read: () => null, write: () => undefined },
      (request) =>
        isUp ? askCore(request) : Promise.reject(new Error("it stopped"))
    );
    const made = aSeason(words);
    assert.deepEqual(await setup.save(made), {
      failure: { kind: "unexplained" }
    });
    assert.ok(
      "failure" in (await setup.read({ what: "setup", season: made.season }))
    );
    isUp = true;
    assert.ok("answer" in (await setup.save(made)));
  });
});

describe("setup kept in the camp's own tables", () => {
  let place: Place;
  before(async () => {
    place = await startPlace();
  });
  after(() => place.stop());

  for (const [name, run] of Object.entries(EVERY_CASE)) {
    it(name, () => run(setupUnderTest(place, words)));
  }

  const what = { what: "setup", season: SEASON } as const;
  const query = (text: string, ...values: string[]): Statement => ({
    query: text,
    values
  });
  const TABLES = [
    ...["season", "program", "week", "division", "group", "timeBlock"],
    ...["location", "activity", "eligibility", "offTime", "staffMember"],
    ...["leader", "fixedActivity", "recurringActivity", "electiveSet"],
    ...["offering", "whoRow", "weekException", "campWord", "specialDay"],
    ...["specialEvent", "specialDate", "schedule", "scheduleDay"]
  ];
  /** The tables a setup save writes: each is cut off in turn (not the schedule's, which it never writes). */
  const cutAt = [...TABLES.slice(0, -2), "setupSave"];
  /** Tables the camp's store keeps for other reasons than a setup save. */
  const NOT_SETUP = [
    "migration",
    "person",
    "__miniflare_do_name",
    // The whole camp's (kept-camp.test.ts).
    "keptCamp",
    "keptSeason",
    "keptWeek",
    "keptRow"
  ];
  /** Every row the camp has. */
  const everything = async (local: LocalCamp): Promise<unknown> =>
    (
      await local.run(
        ...[...TABLES, "setupSave"].map((table) =>
          query(`SELECT * FROM "${table}"`)
        )
      )
    ).map(({ rows }) => rows);
  const made = async (): Promise<{ local: LocalCamp; setup: OpenedSetup }> => {
    const local = place.camp();
    const setup = await full(setupUnderTest(place, words, local));
    return { local, setup };
  };

  it("cut off at any table, nothing of the save is left", async () => {
    const { local, setup } = await made();
    // A table added to the store fails here until it is named in TABLES or NOT_SETUP.
    const held = (
      await local.run(
        query(`SELECT "name" FROM "sqlite_master" WHERE "type" = 'table'`)
      )
    )[0]?.rows.map((row) => String(row["name"]));
    assert.deepEqual(
      held?.toSorted(),
      [...TABLES, "setupSave", ...NOT_SETUP].toSorted(),
      "the store has a table this test doesn't know"
    );
    // Touches every table: all of it goes, but for the words, which one more row changes.
    const deletes = changeOf(setup, gone("seasons", SEASON));
    const adds = {
      ...aSeason(words, "season-b", "Summer 2027"),
      rows: [
        ...aSeason(words, "season-b", "Summer 2027").rows,
        ...EVERY_KIND.map((change) =>
          "row" in change && change.kind === "campWords"
            ? put("campWords", { ...change.row, singular: "Cabin" })
            : change
        )
      ]
    };
    const before = await everything(local);
    let cut = 0;
    for (const table of cutAt) {
      for (const [when, change] of [
        ["INSERT", adds],
        ["DELETE", deletes]
      ] as const) {
        const isNever = when === "DELETE" && /campWord|setupSave/.test(table);
        if (isNever) {
          continue;
        }
        const on = table === "campWord" ? "UPDATE" : when;
        await local.run(
          query(`CREATE TRIGGER "breaks" AFTER ${on} ON "${table}"
                 BEGIN SELECT RAISE(ABORT, 'cut off'); END`)
        );
        assert.deepEqual(
          await local.setup.save(change),
          { failure: { kind: "unexplained" } },
          `${on} ${table}`
        );
        await local.run(query(`DROP TRIGGER "breaks"`));
        assert.deepEqual(await everything(local), before, `${on} ${table}`);
        cut += 1;
      }
    }
    // Every cut is made: both directions of every table, but the two no save ever deletes from.
    assert.equal(cut, 2 * cutAt.length - 2);
    // With nothing in the way both are done.
    assert.ok("answer" in (await local.setup.save(adds)));
    const now = await local.setup.read(what);
    assert.ok("answer" in now);
    assert.ok(
      "answer" in
        (await local.setup.save({ ...deletes, seen: now.answer.seen }))
    );
  });

  it("a week cut off while it starts leaves nothing, and starts whole when asked again", async () => {
    const local = place.camp();
    await local.setup.save(aSeason(words));
    await local.setup.save(
      changeOf(
        await open(local.setup),
        ...EVERY_KIND.filter(({ kind }) =>
          /^(?:divisions|groups|timeBlocks|locations|activities)$/.test(kind)
        )
      )
    );
    const start = {
      what: "startWeek",
      season: SEASON,
      program: "main",
      week: "week-1"
    } as const;
    const before = await everything(local);
    await local.run(
      query(`CREATE TRIGGER "breaks" AFTER INSERT ON "scheduleDay"
             WHEN NEW."date" = '2026-07-01'
             BEGIN SELECT RAISE(ABORT, 'cut off'); END`)
    );
    assert.deepEqual(await local.setup.startWeek(start), {
      failure: { kind: "unexplained" }
    });
    await local.run(query(`DROP TRIGGER "breaks"`));
    assert.deepEqual(await everything(local), before);
    assert.deepEqual(await local.setup.startWeek(start), {
      answer: { started: true }
    });
    const [days] = await local.run(query(`SELECT "date" FROM "scheduleDay"`));
    assert.equal(days?.rows.length, 5);
  });

  it("by a crash: afterwards it is the old setup or the new, and sending it again finishes it", async () => {
    const { local, setup } = await made();
    let now = setup;
    for (let round = 0; round < 4; round++) {
      const change = changeOf(
        now,
        put("seasons", { ...now.season, name: `Round ${String(round)}` }),
        add("staffMembers", {
          id: `new-${String(round)}`,
          name: "Made up",
          sortOrder: null
        })
      );
      const reply = local.setup.save(change);
      await new Promise((resolve) => setTimeout(resolve, round * 4));
      await place.crash(() => {
        workerdsOf(place.server().pid).forEach((pid) => {
          process.kill(pid, "SIGKILL");
        });
      });
      const answered = await reply;
      const read = await local.setup.read(what);
      assert.ok("answer" in read, JSON.stringify(read));
      const isNew = read.answer.season.name === `Round ${String(round)}`;
      assert.ok(isNew || !("answer" in answered), "an answered save is kept");
      assert.equal(
        read.answer.staffMembers.length,
        now.staffMembers.length + (isNew ? 1 : 0)
      );
      const again = await local.setup.save(change);
      assert.ok("answer" in again, JSON.stringify(again));
      const after = await local.setup.read(what);
      assert.ok("answer" in after);
      assert.equal(after.answer.seen, again.answer.seen);
      assert.equal(
        after.answer.staffMembers.length,
        now.staffMembers.length + 1
      );
      now = after.answer;
    }
  });

  it("the reply lost on the way: no answer, and the same save sent again is told what was done", async () => {
    const local = place.camp();
    const lost = setupOnTheWeb(place.server().url, async (address, init) => {
      await (await local.send(address, init)).arrayBuffer();
      throw new TypeError("the line dropped");
    });
    const change = aSeason(words);
    assert.deepEqual(await lost.save(change), {
      failure: { kind: "noAnswer" }
    });
    const again = await local.setup.save(change);
    const read = await local.setup.read(what);
    assert.ok("answer" in again && "answer" in read);
    assert.equal(read.answer.seen, again.answer.seen);
  });

  it(STARTED_WEEK, () => startedWeek(place.camp()));
  it(SECOND_PROGRAM, () => savedWithASecondProgram(place.camp()));
  it(TWO_PROGRAMS, () => twoPrograms(place.camp()));
  it(MIXED, () => mixed(place.camp()));
  it(AT_ONCE, () => savedAtOnce(place.camp()));

  it("only who may change the camp may change its setup, and it is kept who did", async () => {
    const local = place.camp();
    await local.run(
      query(`INSERT INTO "person" VALUES (?, 'scheduler')`, SCHEDULER)
    );
    const change = aSeason(words);
    const { url, access } = place.server();
    const ask = async (
      action: string,
      body: object,
      headers: Record<string, string>
    ): Promise<string> => {
      const response = await local.send(`${url}/setup/${action}`, {
        method: "POST",
        body: JSON.stringify(body),
        headers
      });
      return `${String(response.status)} ${/"says":"(\w+)"/.exec(await response.text())?.[1] ?? ""}`;
    };
    const as = (email: string): Record<string, string> => ({
      "cf-access-jwt-assertion": access.signIn(email)
    });
    const bodies = [
      ["read", what],
      ["uses", { what: "uses", season: SEASON, kind: "weeks", id: "week-1" }],
      ["save", change],
      [
        "start-week",
        {
          what: "startWeek",
          season: SEASON,
          program: "main",
          week: "week-1"
        }
      ]
    ] as const;
    const before = await everything(local);
    for (const [headers, says] of [
      [{ "cf-access-jwt-assertion": "" }, "403 signInNeeded"],
      [as("stranger@camp.example"), "403 notOnTheList"],
      [
        { ...as(SCHEDULER), origin: "https://elsewhere.example" },
        "403 fromAnotherSite"
      ]
    ] as const) {
      for (const [action, body] of bodies) {
        assert.equal(await ask(action, body, headers), says, action);
      }
    }
    assert.deepEqual(await everything(local), before);
    // Nobody can say they are someone else.
    assert.equal(
      await ask("save", { ...change, savedBy: OWNER }, as(SCHEDULER)),
      "400 unknownField"
    );
    assert.equal(await ask("save", change, as(SCHEDULER)), "200 ");
    const [saves] = await local.run(query(`SELECT "savedBy" FROM "setupSave"`));
    assert.deepEqual(saves?.rows, [{ savedBy: SCHEDULER }]);
  });

  it("a request as big as may be is saved whole; a bigger one is refused whole", async () => {
    const local = place.camp();
    await local.setup.save(aSeason(words));
    const setup = await open(local.setup);
    // More rows than SQLite takes values, each with as long a name as fits.
    const one = JSON.stringify(
      add("staffMembers", { id: "s0000", name: "é".repeat(80), sortOrder: 1 })
    );
    const bytes = (text: string): number =>
      new TextEncoder().encode(text).length;
    const empty = bytes(JSON.stringify(changeOf(setup)));
    const fits = Math.floor((MOST_BYTES - empty) / (bytes(one) + 1));
    const change = (count: number): SetupChange =>
      changeOf(
        setup,
        ...Array.from({ length: count }, (_, i) =>
          add("staffMembers", {
            id: `s${String(i).padStart(4, "0")}`,
            name: "é".repeat(80),
            sortOrder: 1
          })
        )
      );
    assert.ok(fits > 2000);
    assert.deepEqual(await local.setup.save(change(fits + 1)), {
      failure: { kind: "refused", problem: { says: "requestTooBig" } }
    });
    assert.deepEqual(await open(local.setup), setup);
    const saved = await local.setup.save(change(fits));
    assert.ok("answer" in saved, JSON.stringify(saved));
    const now = await open(local.setup);
    assert.equal(now.staffMembers.length, fits);
    const all = now.staffMembers.map(({ id }) => gone("staffMembers", id));
    assert.ok("answer" in (await local.setup.save(changeOf(now, ...all))));
    assert.deepEqual((await open(local.setup)).staffMembers, []);
  });
});
