/**
 * Made-up camps with a full week of any size, 60 activities to choose from and every id as long as a real
 * one: for how big a save gets, and what it costs.
 */
import type {
  CampWeek,
  HandEdit,
  OpenedWeek,
  WholeWeekSave
} from "../../screens/records/records.ts";
import { marksIn, slotsIn } from "../../screens/records/slots.ts";
import { benchCamp } from "./made-up.ts";

export interface Size {
  readonly groups: number;
  readonly timeBlocks: number;
  readonly days: number;
}
/** More in one week than any camp we know of. */
export const LONGEST: Size = { groups: 60, timeBlocks: 10, days: 56 };
const ACTIVITIES = 60;

const many = <T>(count: number, one: (n: number) => T): T[] =>
  Array.from({ length: count }, (_, n) => one(n));
const idOf = (kind: string, n: number): string =>
  `${kind}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const dateOf = (n: number): string =>
  new Date(Date.UTC(2026, 5, 1 + n)).toISOString().slice(0, 10);
const clockOf = (minutes: number): string =>
  `${String(8 + Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function campOfSize(size: Size): CampWeek {
  const camp = benchCamp("small");
  const [group] = camp.groups;
  const [timeBlock] = camp.timeBlocks;
  const [activity] = camp.activities;
  if (!group || !timeBlock || !activity) {
    throw new Error("the small camp has nothing to copy");
  }
  const groups = many(size.groups, (n) => ({
    ...group,
    id: idOf("group000", n),
    name: `Bunk ${String(n + 1)}`,
    sortOrder: n
  }));
  const timeBlocks = many(size.timeBlocks, (n) => ({
    ...timeBlock,
    id: idOf("block000", n),
    name: `Period ${String(n + 1)}`,
    startTime: clockOf(n * 60),
    endTime: clockOf(n * 60 + 50),
    sortOrder: n
  }));
  return {
    ...camp,
    season: {
      ...camp.season,
      startDate: dateOf(0),
      endDate: dateOf(size.days - 1)
    },
    week: {
      ...camp.week,
      startDate: dateOf(0),
      endDate: dateOf(size.days - 1)
    },
    groups,
    timeBlocks,
    activities: many(ACTIVITIES, (n) => ({
      ...activity,
      id: idOf("activity", n),
      name: `Made-up activity ${String(n + 1)}`,
      sortOrder: n
    })),
    eligibilities: [],
    offTimes: [],
    leaders: [],
    offerings: [],
    weekExceptions: [],
    schedule: {
      option: null,
      notes: null,
      days: many(size.days, (d) => ({
        date: dateOf(d),
        blocks: timeBlocks.map(({ id, name, startTime, endTime }) => ({
          id,
          name,
          startTime,
          endTime
        })),
        groups: groups.map(({ id, name }) => ({ id, name })),
        items: [],
        rows: groups.map(() => ",".repeat(size.timeBlocks - 1)),
        locks: []
      }))
    }
  };
}

/** Every cell of the week filled, each `by` a different way, as one save of it whole. */
export function filled(
  opened: OpenedWeek,
  by: number,
  what: WholeWeekSave["what"] = "builtWeek"
): WholeWeekSave {
  const items = opened.activities.map(({ id, name }) => ({
    kind: "A" as const,
    id,
    name
  }));
  return {
    what,
    season: opened.season.id,
    program: opened.program.id,
    week: opened.week.id,
    seen: opened.seen,
    option: by,
    days: opened.schedule.days.map(({ date, groups, blocks }, d) => ({
      date,
      items,
      rows: groups.map((_, g) =>
        blocks
          .map((__, b) => 1 + ((d + g * 7 + b * 3 + by) % items.length))
          .join()
      )
    })),
    notes: null
  };
}

/** Every cell of the week changed by hand to the next activity, in one edit. */
export function everyCellChanged(opened: OpenedWeek): HandEdit {
  const { activities, schedule } = opened;
  const next = new Map(
    activities.map(({ id }, n) => [
      `A:${id}`,
      `A:${activities[(n + 1) % activities.length]?.id ?? ""}`
    ])
  );
  return {
    what: "handEdit",
    season: opened.season.id,
    program: opened.program.id,
    week: opened.week.id,
    seen: opened.seen,
    runs: schedule.days.flatMap((day) =>
      day.groups.map(({ id: group }, g) => {
        const before = slotsIn(day, g);
        return {
          date: day.date,
          group,
          timeBlocks: day.blocks.map(({ id }) => id),
          before,
          after: before.map((slot) => next.get(slot) ?? slot),
          locked: marksIn(day, g),
          leaves: null
        };
      })
    ),
    items: activities.map(({ id, name }) => ({ kind: "A", id, name }))
  };
}

/** Its Undo: what it placed is marked changed by hand, and isn't after. */
export const undone = (edit: HandEdit): HandEdit => ({
  ...edit,
  runs: edit.runs.map((run) => ({
    ...run,
    before: run.after,
    after: run.before,
    locked: run.locked.map(() => "2"),
    leaves: run.locked
  }))
});
