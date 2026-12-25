/**
 * How much work a change by hand is (screens/records/edited.ts), counted and not timed: a row of cells
 * is read by splitting it at its commas, so the splits are the rows read.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import { savedByHand, setupNameIn } from "../../screens/records/edited.ts";
import type {
  HandEdit,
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
