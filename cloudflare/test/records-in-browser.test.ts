/**
 * Camp records kept in the visitor's own browser (screens/records/in-browser.ts): the same cases
 * every place that keeps records must pass (screens/records/test/), which the camp's own Worker
 * passes too (records.test.ts, by-hand-records.test.ts), and what only this one does: what it keeps, and when it
 * can't keep anything.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { campInThisBrowser } from "../../screens/records/camp-in-browser.ts";
import {
  recordsInThisBrowser,
  type AskCore,
  type Keeping
} from "../../screens/records/in-browser.ts";
import {
  campWeek,
  type CampRecords,
  type CampWeek,
  type Day,
  type HandEdit,
  type Run
} from "../../screens/records/records.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import { oneAtATime } from "../../screens/records/one-at-a-time.ts";
import { readAs } from "../../screens/records/shape.ts";
import {
  locksIn,
  markOf,
  type Mark,
  marksIn,
  slotsIn
} from "../../screens/records/slots.ts";
import {
  cases,
  open,
  type CampUnderTest
} from "../../screens/records/test/cases.ts";
import {
  byHandCases,
  shorterBuildCases
} from "../../screens/records/test/by-hand-cases.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { generated, replyTo } from "./engine.ts";
import { weekOf } from "./place.ts";

function never(): never {
  throw new Error("there are no trial camps");
}

/** The core, which a page has in a background worker. */
const inNode: AskCore = (request) => Promise.resolve(replyTo(request));

/** What a browser's tab keeps, and what it forgets when the tab closes. */
function tab(): Keeping & { text: string | null } {
  const kept = { text: null as string | null };
  return {
    read: () => kept.text,
    write: (text) => {
      kept.text = text;
    },
    get text() {
      return kept.text;
    }
  };
}

/** A day's marks with only one group's first cells marked. */
const firstMarked = (
  { groups, blocks }: Day,
  group: number,
  marks: readonly Mark[]
): string[] =>
  groups.map((_, g) =>
    blocks.map((_b, b) => (g === group ? (marks[b] ?? "") : "")).join(",")
  );

/** The camp with one day of its week changed. */
function withDay(
  camp: CampWeek,
  d: number,
  change: (day: CampWeek["schedule"]["days"][number]) => object
): CampWeek {
  return {
    ...camp,
    schedule: {
      ...camp.schedule,
      days: camp.schedule.days.map((day, at) =>
        at === d ? { ...day, ...change(day) } : day
      )
    }
  };
}

/** The made-up camp as these records hold it; `change` is another person changing its setup. */
function made(
  keeping: Keeping = tab(),
  askCore: AskCore = inNode
): {
  camp: CampUnderTest;
  records: CampRecords;
  keeping: Keeping;
} {
  // The smallest of the trial's own camps: what these records keep is the week, not the engine's work.
  let setup: CampWeek = {
    ...(trialCamps()[0]?.camp ?? never()),
    electiveSets: [{ id: "chugim", name: "Chugim" }]
  };
  const records = recordsInThisBrowser(
    () => Promise.resolve(setup),
    keeping,
    askCore
  );
  const camp: CampUnderTest = {
    week: weekOf(setup),
    records,
    // The same records, with the reply lost on its way back, or the line never reaching them.
    repliesLost: {
      read: (what) => records.read(what),
      save: async (change) => {
        await records.save(change);
        return { failure: { kind: "noAnswer" } };
      }
    },
    unreachable: {
      read: () => Promise.resolve({ failure: { kind: "noAnswer" } }),
      save: () => Promise.resolve({ failure: { kind: "noAnswer" } })
    },
    built: generated,
    // A lock on a week nobody has built is no one's to make here: the made-up camp comes with it.
    mark: (d, group, marks) => {
      setup = withDay(setup, d, (day) => ({
        locks: firstMarked(day, group, marks)
      }));
      return Promise.resolve();
    },
    setLunch: (periods = 1) => {
      setup = {
        ...setup,
        fixedActivities: [
          { id: "lunch", name: "Lunch", location: null, sortOrder: null }
        ]
      };
      setup = withDay(setup, 0, (day) => ({
        items: [{ kind: "F", id: "lunch", name: "Lunch" }],
        rows: day.groups.map((_, g) =>
          day.blocks
            .map((_b, b) =>
              g === 0 && b === 1
                ? "1"
                : g === 0 && b > 1 && b < 1 + periods
                  ? "^"
                  : ""
            )
            .join(",")
        ),
        // The camp comes with a lock where Lunch goes, and no set time is locked (LOCK-1.3).
        locks: []
      }));
      return Promise.resolve();
    },
    changeSetup: () => {
      setup = {
        ...setup,
        activities: setup.activities.map((one) => ({
          ...one,
          name: `${one.name} <b>&amp;"`
        }))
      };
      return Promise.resolve();
    }
  };
  return { camp, records, keeping };
}

/** The same made-up camp kept whole in the tab, its setup too (`campInThisBrowser`). */
function madeWhole(askCore: AskCore = inNode): CampUnderTest {
  const from: CampWeek = {
    ...(trialCamps()[0]?.camp ?? never()),
    electiveSets: [{ id: "chugim", name: "Chugim" }]
  };
  const week = weekOf(from);
  const program = { program: from.program.id };
  const noTime = { timeBlock: null, lastTimeBlock: null };
  let kept: KeptCamp = {
    format: 1,
    campWords: from.campWords,
    seasons: [
      {
        revision: "made-up",
        setup: {
          ...from,
          campWords: [],
          programs: [{ ...from.program, sortOrder: null }],
          weeks: [{ ...from.week, sortOrder: null }],
          divisions: from.divisions.map((row) => ({ ...row, ...program })),
          timeBlocks: from.timeBlocks.map((row) => ({ ...row, ...program })),
          fixedActivities: [],
          recurringActivities: [],
          electiveSets: from.electiveSets.map((row) => ({
            ...row,
            ...noTime,
            days: []
          })),
          offerings: from.offerings.map((row) => ({
            ...row,
            minimumToRun: null
          })),
          whoRows: [],
          weekExceptions: from.weekExceptions.map((row) => ({
            ...row,
            week: from.week.id
          })),
          specialDays: [],
          specialEvents: [],
          specialDates: []
        }
      }
    ],
    schedules: [
      {
        season: from.season.id,
        ...program,
        week: from.week.id,
        rev: 0,
        ...from.schedule
      }
    ],
    saves: []
  };
  const opened = (): CampRecords =>
    campInThisBrowser(
      {
        read: () => JSON.stringify(kept),
        write: (text) => {
          kept = JSON.parse(text) as KeptCamp;
        }
      },
      askCore
    ).records;
  let records = opened();
  /** Another person's change, straight into what is kept. */
  const change = (
    setup: (now: KeptCamp["seasons"][number]) => object,
    day: (now: Day, d: number) => object = () => ({})
  ): Promise<void> => {
    kept = {
      ...kept,
      seasons: kept.seasons.map((one) => ({ ...one, ...setup(one) })),
      schedules: kept.schedules.map((one) => ({
        ...one,
        days: one.days.map((now, d) => ({ ...now, ...day(now, d) }))
      }))
    };
    records = opened();
    return Promise.resolve();
  };
  return {
    week,
    get records() {
      return records;
    },
    repliesLost: {
      read: (what) => records.read(what),
      save: async (sent) => {
        await records.save(sent);
        return { failure: { kind: "noAnswer" } };
      }
    },
    unreachable: {
      read: () => Promise.resolve({ failure: { kind: "noAnswer" } }),
      save: () => Promise.resolve({ failure: { kind: "noAnswer" } })
    },
    built: generated,
    mark: (d, group, marks) =>
      change(
        () => ({}),
        (day, at) => (at === d ? { locks: firstMarked(day, group, marks) } : {})
      ),
    setLunch: (periods = 1) =>
      change(
        ({ setup }) => ({
          setup: {
            ...setup,
            fixedActivities: [
              {
                ...{ id: "lunch", name: "Lunch", location: null },
                ...program,
                timeBlock: setup.timeBlocks[1]?.id ?? null,
                lastTimeBlock: setup.timeBlocks[periods]?.id ?? null,
                length: periods,
                earlyBlocks: null,
                earlyDay: null,
                sortOrder: null
              }
            ]
          }
        }),
        (day, d) =>
          d === 0
            ? {
                // The camp comes with a lock where Lunch goes, and no set time is locked (LOCK-1.3).
                locks: [],
                items: [{ kind: "F", id: "lunch", name: "Lunch" }],
                rows: day.rows.map((row, g) =>
                  g === 0
                    ? row
                        .split(",")
                        .map((cell, b) =>
                          b === 1 ? "1" : b > 1 && b < 1 + periods ? "^" : cell
                        )
                        .join(",")
                    : row
                )
              }
            : {}
      ),
    changeSetup: () =>
      change(({ setup, revision }) => ({
        revision: `${revision}-again`,
        setup: {
          ...setup,
          activities: setup.activities.map((one) => ({
            ...one,
            name: `${one.name} <b>&amp;"`
          }))
        }
      }))
  };
}

/** Some cells of a group's day, from what they hold now. `leaves`: the locks, as an Undo names them. */
function runOn(
  day: Day,
  g: number,
  first: number,
  after: string[],
  leaves: boolean[] | null = null
): Run {
  const cells = <T>(list: readonly T[]): T[] =>
    list.slice(first, first + after.length);
  return {
    date: day.date,
    group: day.groups[g]?.id ?? "",
    timeBlocks: cells(day.blocks.map(({ id }) => id)),
    before: cells(slotsIn(day, g)),
    after,
    locked: cells(marksIn(day, g)),
    leaves: leaves?.map((one) => markOf(one, false)) ?? null
  };
}

/** A cell of a group's day, from this one on, that holds a placement of one time block, unlocked. */
function aloneIn(day: Day, g: number, from: number): number {
  const slots = slotsIn(day, g);
  const found = slots.findIndex(
    (slot, b) =>
      b >= from &&
      slot !== "" &&
      !slot.startsWith("^") &&
      slots[b + 1]?.startsWith("^") !== true &&
      locksIn(day, g)[b] !== true
  );
  assert.notEqual(found, -1, "the made-up camp has one");
  return found;
}

describe("what every place that keeps camp records does", () => {
  for (const [name, run] of Object.entries({
    ...cases,
    ...byHandCases,
    ...shorterBuildCases
  })) {
    it(name, async () => {
      await run(made().camp);
    });
    it(`a whole camp in the tab: ${name}`, () => run(madeWhole()));
  }
});

it("one at a time: one that fails is its own sender's to hear, and the next still has its turn", async () => {
  const inTurn = oneAtATime();
  const failed = inTurn(() => Promise.reject(new Error("the tab is full")));
  const next = inTurn(() => Promise.resolve("saved"));
  await assert.rejects(failed, /the tab is full/);
  assert.equal(await next, "saved");
});

describe("what it refuses that the shared cases don't reach", () => {
  it("a camp with an off time that has only a day, or only a time block, isn't a camp", () => {
    const [first] = trialCamps();
    assert.ok(first);
    const [off] = first.camp.offTimes;
    assert.ok(off);
    for (const half of [
      { ...off, timeBlock: null },
      { ...off, day: null }
    ]) {
      const read = readAs(campWeek, {
        ...first.camp,
        offTimes: [half]
      });
      assert.ok("failure" in read);
    }
    assert.ok("answer" in readAs(campWeek, first.camp));
  });

  it("an item no cell uses, which only people and setup place, is not kept", async () => {
    const { camp, records } = made();
    const opened = await open(camp);
    const built = camp.built(opened, 1);
    const [first, ...rest] = built.days;
    assert.ok(first);
    const extra = { kind: "F", id: "unused", name: "Unused" } as const;
    const sent = {
      ...built,
      days: [{ ...first, items: [...first.items, extra] }, ...rest]
    };
    assert.deepEqual(await records.save(sent), {
      failure: {
        kind: "refused",
        problem: {
          says: "notThisWeek",
          field: `days[0].items[${String(first.items.length)}]`
        }
      }
    });
    assert.deepEqual(await open(camp), opened);
  });

  it("an activity is kept under the name setup gives it, whatever the save called it", async () => {
    const { camp, records } = made();
    const opened = await open(camp);
    const built = camp.built(opened, 1);
    const sent = {
      ...built,
      days: built.days.map((day) => ({
        ...day,
        items: day.items.map((item) =>
          item.kind === "A" ? { ...item, name: "Called Something Else" } : item
        )
      }))
    };
    assert.ok("answer" in (await records.save(sent)));
    const kept = await open(camp);
    const named = new Map(opened.activities.map(({ id, name }) => [id, name]));
    for (const { items } of kept.schedule.days) {
      for (const item of items.filter(({ kind }) => kind === "A")) {
        assert.equal(item.name, named.get(item.id ?? ""));
      }
    }
  });

  it("the same save sent again after an activity was renamed is still the same save", async () => {
    const { camp, records } = made();
    const built = camp.built(await open(camp), 1);
    const first = await records.save(built);
    assert.ok("answer" in first);
    await camp.changeSetup();
    const again = await records.save(built);
    assert.ok("answer" in again, JSON.stringify(again));
  });

  it("a week of another season, program or week is not here, to read or to save over, and nothing is kept", async () => {
    const { camp, records, keeping } = made();
    const opened = await open(camp);
    const built = camp.built(opened, 1);
    for (const [what, other] of [
      ["season", { season: "another" }],
      ["program", { program: "another" }],
      ["week", { week: "another" }]
    ] as const) {
      const gone = {
        failure: {
          kind: "refused",
          problem: {
            says: "noSuchWeek",
            program: other.program ?? camp.week.program,
            week: other.week ?? camp.week.week
          }
        }
      };
      assert.deepEqual(
        await records.read({ ...camp.week, ...other }),
        gone,
        `read, another ${what}`
      );
      assert.deepEqual(
        await records.save({ ...built, ...other }),
        gone,
        `save, another ${what}`
      );
    }
    assert.equal(keeping.read(), null, "nothing kept");
    assert.deepEqual(await open(camp), opened);
  });

  it("what it hands out is its own copy: changing a reply, or what was sent, changes nothing kept", async () => {
    const { camp, records } = made();
    const opened = await open(camp);
    const built = camp.built(opened, 1);
    assert.ok("answer" in (await records.save(built)));
    // A snapshot, not a reference: a copy shared with the records would change with them.
    const kept = JSON.parse(JSON.stringify(await open(camp))) as unknown;
    // A reply changed by whoever got it.
    const reply = await open(camp);
    reply.schedule.days[0]?.rows.push("spoilt");
    reply.schedule.days[0]?.items.push({ kind: "F", id: "x", name: "x" });
    assert.deepEqual(await open(camp), kept);
    // What was sent, changed by whoever sent it, after the save.
    built.days[0]?.rows.push("spoilt");
    built.days[0]?.items.push({ kind: "F", id: "x", name: "x" });
    assert.deepEqual(await open(camp), kept);
  });

  it("a save while the camp's file hasn't come is no answer, and nothing is kept", async () => {
    const { camp } = made();
    const built = camp.built(await open(camp), 1);
    const keeping = tab();
    const lost = recordsInThisBrowser(
      () => Promise.reject(new Error("the file didn't come")),
      keeping,
      inNode
    );
    assert.deepEqual(await lost.save(built), {
      failure: { kind: "noAnswer" }
    });
    assert.equal(keeping.text, null);
  });

  it("a save that isn't a save is refused whole, saying where", async () => {
    const { records } = made();
    const answer = await records.save({ nonsense: true } as never);
    assert.ok("failure" in answer);
    assert.equal(answer.failure.kind, "refused");
  });
});

describe("what it keeps in the tab", () => {
  it("a built week is there for a new copy of the records, as after a reload", async () => {
    const { camp, keeping } = made();
    const before = await open(camp);
    const saved = await camp.records.save(camp.built(before, 1));
    assert.ok("answer" in saved);
    const after = made(keeping).camp;
    const again = await open(after);
    assert.equal(again.seen, saved.answer.seen);
    assert.equal(again.schedule.option, 1);
    assert.deepEqual(
      again.schedule.days.map(({ items }) => items.length > 0),
      before.schedule.days.map(() => true)
    );
  });

  it("a version put back is there after a reload, with what setup no longer has", async () => {
    const { camp, keeping } = made();
    const built = camp.built(await open(camp), 1);
    const saved = await camp.records.save({
      ...built,
      what: "restoredWeek",
      days: built.days.map((day) => ({
        ...day,
        items: [...day.items, { kind: "A", id: "gone", name: "Archery" }]
      }))
    });
    assert.ok("answer" in saved, JSON.stringify(saved));
    assert.deepEqual(await open(made(keeping).camp), await open(camp));
  });

  it("a week saved before is saved over again, with what the reload read", async () => {
    const { camp, keeping } = made();
    await camp.records.save(camp.built(await open(camp), 1));
    const reloaded = made(keeping).camp;
    const saved = await reloaded.records.save(
      reloaded.built(await open(reloaded), 2)
    );
    assert.ok("answer" in saved, JSON.stringify(saved));
  });

  it("what it can't read, or isn't this camp's, is ignored and the week starts unbuilt", async () => {
    for (const text of [
      "not json",
      "{}",
      '{"rev":1}',
      JSON.stringify({ rev: 3, option: 1, notes: null, days: [] })
    ]) {
      const { camp } = made({ read: () => text, write: () => undefined });
      const opened = await open(camp);
      assert.equal(opened.schedule.option, null, text);
    }
  });

  it("a week of the right shape for another camp's groups is ignored, and so is one whose notes name groups that aren't here", async () => {
    const [small, other] = trialCamps();
    assert.ok(small && other && trialCamps().length > 1);
    // The other camp's built week, kept by a tab, then read by the first camp's records.
    const keeping = tab();
    const there = recordsInThisBrowser(
      () => Promise.resolve(other.camp),
      keeping,
      inNode
    );
    const opened = await there.read(weekOf(other.camp));
    assert.ok("answer" in opened);
    const saved = await there.save(generated(opened.answer, 1));
    assert.ok("answer" in saved);
    assert.notEqual(keeping.text, null);
    const here = made(keeping).camp;
    assert.equal((await open(here)).schedule.option, null);
    // Notes about a group this camp hasn't: the week it was kept with is not this one.
    const own = made().camp;
    const week = await open(own);
    const built = own.built(week, 1);
    const kept = made(keeping).keeping;
    assert.ok(kept === keeping);
    const [day] = week.schedule.days;
    for (const [group, option] of [
      ["no-such-group", null],
      [day?.groups[0]?.id, 1]
    ] as const) {
      const text = JSON.stringify({
        rev: 1,
        option: 1,
        notes: {
          v: 1,
          open: [[day?.date, group, day?.blocks[0]?.id, "full"]],
          blank: [],
          floor: null,
          cut: 0
        },
        days: week.schedule.days.map((one, d) => ({ ...one, ...built.days[d] }))
      });
      const { camp } = made({ read: () => text, write: () => undefined });
      assert.equal((await open(camp)).schedule.option, option, group);
    }
  });

  it("a week changed by hand is there after a reload: a moved set time, an elective, the locks, and its Undo", async () => {
    const { camp, keeping } = made();
    await camp.setLunch();
    await camp.records.save(camp.built(await open(camp), 1));
    const week = await open(camp);
    const [set] = week.electiveSets;
    const [day] = week.schedule.days;
    assert.ok(set && day);
    const [first = "", second = ""] = slotsIn(day, 0);
    assert.equal(second, "F:lunch");
    // Lunch and what was before it change places; the elective goes to the second group.
    const other = aloneIn(day, 1, 0);
    const elective = `E:${set.id}`;
    const edit: HandEdit = {
      ...camp.week,
      what: "handEdit",
      seen: week.seen,
      runs: [
        runOn(day, 0, 0, [second, first]),
        runOn(day, 1, other, [elective])
      ],
      items: [{ kind: "E", id: set.id, name: set.name }]
    };
    const saved = await camp.records.save(edit);
    assert.ok("answer" in saved, JSON.stringify(saved));
    const before = await open(camp);
    const [changed] = before.schedule.days;
    assert.ok(changed);
    assert.deepEqual(slotsIn(changed, 0).slice(0, 2), ["F:lunch", first]);
    assert.equal(slotsIn(changed, 1)[other], elective);
    // Lunch has no mark, as anywhere; what changed places with it was changed by hand.
    assert.deepEqual(marksIn(changed, 0).slice(0, 2), ["", "2"]);

    // The camp's own file still has Lunch where it was.
    const again = made(keeping).camp;
    await again.setLunch();
    assert.deepEqual((await open(again)).schedule, before.schedule);
    const undone = await again.records.save({
      ...edit,
      seen: saved.answer.seen,
      runs: [runOn(changed, 0, 0, [first, second], [false, false])],
      items: []
    });
    assert.ok("answer" in undone, JSON.stringify(undone));
    const [back] = (await open(again)).schedule.days;
    assert.ok(back);
    assert.deepEqual(slotsIn(back, 0), slotsIn(day, 0));
    assert.deepEqual(marksIn(back, 0), marksIn(day, 0));
  });

  it("a week kept for a day started with other time blocks is ignored", async () => {
    const { camp, keeping } = made();
    await camp.records.save(camp.built(await open(camp), 1));
    const text = keeping.read() ?? "";
    assert.equal((await open(made({ ...keeping }).camp)).schedule.option, 1);
    const other = text.replace(
      /"blocks":\[\{"id":"[^"]+"/,
      '"blocks":[{"id":"x"'
    );
    assert.notEqual(other, text);
    const { camp: now } = made({ read: () => other, write: () => undefined });
    assert.equal((await open(now)).schedule.option, null);
  });

  it("the setup is not kept: a camp that changed under it is read as changed", async () => {
    const { camp } = made();
    const old = await open(camp);
    await camp.records.save(camp.built(old, 1));
    await camp.changeSetup();
    const now = await open(camp);
    assert.notEqual(now.seen.split(".")[0], old.seen.split(".")[0]);
    assert.equal(now.seen.split(".")[1], "1");
  });
});

describe("what is locked, which the core says", () => {
  it("two changes at once are both kept, however long the core takes", async () => {
    const slow: AskCore = async (request) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return inNode(request);
    };
    const { camp } = made(tab(), slow);
    await camp.records.save(camp.built(await open(camp), 1));
    const week = await open(camp);
    const [day] = week.schedule.days;
    assert.ok(day);
    const clear = (seen: string, g: number, b: number): HandEdit => ({
      ...camp.week,
      what: "handEdit",
      seen,
      runs: [runOn(day, g, b, [""])],
      items: []
    });
    // Each group has a lock elsewhere in its day, so each change is asked about.
    const firstOnly = day.blocks.map((_, b) => b === 0);
    const alone = [0, 1].map((g) => aloneIn(day, g, 1));
    const locked = await camp.records.save({
      ...clear(week.seen, 0, 0),
      runs: [0, 1].map((g) => runOn(day, g, 0, slotsIn(day, g), firstOnly))
    });
    assert.ok("answer" in locked, JSON.stringify(locked));
    const now = await open(camp);
    const [then] = now.schedule.days;
    assert.ok(then);
    const both = await Promise.all(
      alone.map((b, g) =>
        camp.records.save({
          ...clear(now.seen, g, b),
          runs: [runOn(then, g, b, [""])]
        })
      )
    );
    assert.ok(
      both.every((one) => "answer" in one),
      JSON.stringify(both)
    );
    const [after] = (await open(camp)).schedule.days;
    assert.ok(after);
    assert.deepEqual(
      alone.map((b, g) => slotsIn(after, g)[b]),
      ["", ""]
    );
  });

  it("when the core can't be asked it is no answer, nothing is kept, and the same change goes through later", async () => {
    let isThere = true;
    const { camp } = made(tab(), (request) =>
      isThere ? inNode(request) : Promise.reject(new Error("no core"))
    );
    await camp.records.save(camp.built(await open(camp), 1));
    const week = await open(camp);
    const d = week.schedule.days.findIndex(({ locks }) => locks.length > 0);
    const day = week.schedule.days[d];
    assert.ok(day, "the made-up camp comes with a lock");
    const g = day.locks.findIndex((row) => row.includes("1"));
    const b = aloneIn(day, g, 0);
    const change: HandEdit = {
      ...camp.week,
      what: "handEdit",
      seen: week.seen,
      runs: [runOn(day, g, b, [""])],
      items: []
    };
    isThere = false;
    for (const one of [change, camp.built(week, 2)]) {
      assert.deepEqual(await camp.records.save(one), {
        failure: { kind: "noAnswer" }
      });
    }
    assert.deepEqual(await open(camp), week);
    isThere = true;
    const saved = await camp.records.save(change);
    assert.ok("answer" in saved, JSON.stringify(saved));
  });
});

describe("when the browser keeps nothing", () => {
  const refusing: Keeping = {
    read: () => {
      throw new DOMException("denied", "SecurityError");
    },
    write: () => {
      throw new DOMException("full", "QuotaExceededError");
    }
  };

  it("every case still passes, as the week is held until the tab is reloaded", async () => {
    for (const run of Object.values({
      ...cases,
      ...byHandCases,
      ...shorterBuildCases
    })) {
      await run(made(refusing).camp);
    }
  });

  it("and a reload forgets the week", async () => {
    const { camp } = made(refusing);
    await camp.records.save(camp.built(await open(camp), 1));
    assert.equal((await open(camp)).schedule.option, 1);
    const reloaded = made(refusing).camp;
    assert.equal((await open(reloaded)).schedule.option, null);
  });
});

describe("its camp", () => {
  it("not coming is no answer, not a crash", async () => {
    const records = recordsInThisBrowser(
      () => Promise.reject(new Error("the file didn't come")),
      tab(),
      inNode
    );
    const { week } = made().camp;
    assert.deepEqual(await records.read(week), {
      failure: { kind: "noAnswer" }
    });
  });
});
