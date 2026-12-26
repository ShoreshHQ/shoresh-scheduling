/**
 * How much work a change by hand is (screens/records/edited.ts), counted and not timed: a row of cells
 * is read by splitting it at its commas, so the splits are the rows read.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import { savedByHand, setupNameIn } from "../../screens/records/edited.ts";
import type {
  HandEdit,
  Item,
  LockChange,
  OpenedWeek
} from "../../screens/records/records.ts";
import { locksIn, slotsIn } from "../../screens/records/slots.ts";
import {
  campOfSize,
  everyCellChanged,
  filled,
  undone
} from "../local/long-week.ts";

/** For each thing, however many there are. */
const MOST_LOOKS = 10;

/** A week of this many groups with every cell filled, as it is kept once built. */
function builtWeek(groups: number): OpenedWeek {
  const opened = {
    ...campOfSize({ groups, timeBlocks: 10, days: 3 }),
    seen: "1.1"
  };
  const { days } = filled(opened, 1);
  return {
    ...opened,
    schedule: {
      ...opened.schedule,
      option: 1,
      days: opened.schedule.days.map((day, d) => ({ ...day, ...days[d] }))
    }
  };
}

/** The rows read to make this change of the week, and the week after it. */
function rowsReadFor(
  opened: OpenedWeek,
  change: HandEdit | LockChange
): { read: number; after: OpenedWeek } {
  const kept = {
    ...opened.schedule,
    setup: "1",
    revision: "1",
    setupName: setupNameIn(opened)
  };
  let read = 0;
  const split = Object.getOwnPropertyDescriptor(String.prototype, "split");
  assert.ok(split);
  const asItWas = split.value as (this: string, by: string) => string[];
  Object.defineProperty(String.prototype, "split", {
    ...split,
    value(this: string, by: string): string[] {
      read += by === "," ? 1 : 0;
      return asItWas.call(this, by);
    }
  });
  try {
    const made = savedByHand(kept, change);
    assert.ok("days" in made, JSON.stringify(made));
    assert.notEqual(made.days, kept.days, "something was changed");
    const { days } = made;
    return {
      read,
      after: { ...opened, schedule: { ...opened.schedule, days: [...days] } }
    };
  } finally {
    Object.defineProperty(String.prototype, "split", split);
  }
}

/** What every cell holds and whether it is locked, however the days number their activities. */
const cellsOf = ({ schedule }: OpenedWeek): object[] =>
  schedule.days.flatMap((day) =>
    day.groups.map((_, g) => [slotsIn(day, g), locksIn(day, g)])
  );

it("a change of every cell reads each group's day a few times, however many groups there are", () => {
  for (const groups of [5, 60]) {
    const opened = builtWeek(groups);
    const rows = groups * 3;
    const edit = everyCellChanged(opened);
    const { read, after } = rowsReadFor(opened, edit);
    assert.ok(read >= rows, "the rows read are counted");
    assert.ok(read <= 6 * rows, `${String(read)} for ${String(rows)} rows`);
    const back = rowsReadFor(after, undone(edit));
    assert.ok(back.read <= 6 * rows, `Undo: ${String(back.read)}`);
    assert.deepEqual(cellsOf(back.after), cellsOf(opened));
  }
});

it("a change that names many different things looks at each a few times, made or refused", () => {
  const opened = builtWeek(60);
  let looks = 0;
  const looked = (one: Item): Item => ({
    ...one,
    get kind() {
      looks += 1;
      return one.kind;
    }
  });
  const edit = everyCellChanged(opened);
  let n = 0;
  const runs = edit.runs.map((run) => ({
    ...run,
    leaves: run.locked,
    after: run.after.map(() => `T=Thing ${String((n += 1))}`)
  }));
  const things = (called: string): Item[] =>
    Array.from({ length: n }, (_, i) =>
      looked({ kind: "T", id: null, name: `${called} ${String(i + 1)}` })
    );
  const days = opened.schedule.days.map((day) => ({
    ...day,
    items: day.items.map(looked)
  }));
  const kept = {
    ...opened.schedule,
    days,
    setup: "1",
    revision: "1",
    setupName: setupNameIn(opened)
  };
  const all = n + days.reduce((sum, { items }) => sum + items.length, 0);
  assert.ok(all > 1800);
  // Listed by the change, or none of them; and in time blocks that aren't there.
  for (const [what, change] of Object.entries({
    made: { ...edit, runs, items: things("Thing") },
    "made of names it doesn't list": { ...edit, runs, items: things("Other") },
    refused: {
      ...edit,
      runs: runs.map((run) => ({
        ...run,
        timeBlocks: run.timeBlocks.map((id) => `not ${id}`)
      })),
      items: things("Other")
    }
  })) {
    looks = 0;
    const reply = savedByHand(kept, change);
    assert.equal("days" in reply, what !== "refused", what);
    assert.ok(looks >= n, "the looks are counted");
    assert.ok(
      looks <= MOST_LOOKS * all,
      `${what}: ${String(looks)} of ${String(all)}`
    );
  }
});

it("and so does a Lock of a whole day", () => {
  for (const groups of [5, 60]) {
    const opened = builtWeek(groups);
    const { read } = rowsReadFor(opened, {
      what: "locks",
      season: opened.season.id,
      program: opened.program.id,
      week: opened.week.id,
      seen: opened.seen,
      lock: true,
      date: opened.schedule.days[1]?.date ?? "",
      group: null,
      timeBlock: null
    });
    assert.ok(read <= 6 * groups, `${String(read)} for ${String(groups)} rows`);
  }
});

it("a Lock and its Unlock leave the day as it was: its cells name the same items, and no lock is kept", () => {
  const opened = builtWeek(5);
  const [monday, ...others] = opened.schedule.days;
  assert.ok(monday);
  const first = monday.items[Number(monday.rows[0]?.split(",")[0]) - 1];
  assert.ok(first);
  // Called two things, as when it was renamed: the first is what its cells say.
  const items = [...monday.items, { ...first, name: "Its Old Name" }];
  const days = [{ ...monday, items }, ...others];
  const week = { ...opened, schedule: { ...opened.schedule, days } };
  const lock = (from: OpenedWeek, isLocked: boolean): OpenedWeek =>
    rowsReadFor(from, {
      what: "locks",
      season: opened.season.id,
      program: opened.program.id,
      week: opened.week.id,
      seen: opened.seen,
      lock: isLocked,
      date: monday.date,
      group: null,
      timeBlock: null
    }).after;
  const named = ({ schedule }: OpenedWeek): unknown[] =>
    (schedule.days[0]?.rows ?? []).map((row) =>
      row.split(",").map((n) => schedule.days[0]?.items[Number(n) - 1]?.name)
    );
  const locked = lock(week, true);
  assert.deepEqual(named(locked), named(opened));
  assert.notDeepEqual(locked.schedule.days[0]?.locks, []);
  const back = lock(locked, false);
  assert.deepEqual(named(back), named(opened));
  assert.deepEqual(back.schedule.days[0]?.locks, []);
});

it("an activity placed but not listed by the change is called as in Setup, whatever else it lists", () => {
  const opened = builtWeek(5);
  const [archery] = opened.activities;
  assert.ok(archery);
  const activities = [
    ...opened.activities,
    { ...archery, id: "kites", name: "Kites" }
  ];
  const all = everyCellChanged(opened);
  const [run] = all.runs;
  assert.ok(run);
  const { after } = rowsReadFor(
    { ...opened, activities },
    {
      ...all,
      runs: [{ ...run, after: run.after.map(() => "A:kites") }],
      items: all.items.slice(0, 1)
    }
  );
  const [day] = after.schedule.days;
  const first = Number(day?.rows[0]?.split(",")[0]);
  assert.equal(day?.items[first - 1]?.name, "Kites");
});
