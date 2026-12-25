/**
 * What a change by hand does to the cells it touches, before anything is said or saved: rows copied,
 * changed, and compared with what they were. Today's: weekEditor/slotEdits.js and moves.js.
 */
import type { Day, Run } from "../records/records.ts";
import { carriesOn, OPEN, placementAt, slotsIn } from "../records/slots.ts";

/** A cell by where it is: the week's day, that day's group and time block, each counted from 0. */
export interface Spot {
  readonly d: number;
  readonly g: number;
  readonly b: number;
}

/** Cells next to each other that a change alters, whole placements at a time. */
export type Stretch = Pick<
  Run,
  "date" | "group" | "timeBlocks" | "before" | "after"
>;

/** Where one row differs from another, each stretch as wide as the placements it is part of. */
function stretches(
  before: readonly string[],
  after: readonly string[]
): { first: number; last: number }[] {
  const found: { first: number; last: number }[] = [];
  const isInside = (b: number): boolean =>
    carriesOn(before[b] ?? OPEN) || carriesOn(after[b] ?? OPEN);
  before.forEach((slot, b) => {
    if (slot === after[b]) {
      return;
    }
    let [first, last] = [b, b];
    while (first > 0 && isInside(first)) {
      first -= 1;
    }
    while (isInside(last + 1)) {
      last += 1;
    }
    const previous = found.at(-1);
    if (previous !== undefined && first <= previous.last + 1) {
      previous.last = Math.max(previous.last, last);
    } else {
      found.push({ first, last });
    }
  });
  return found;
}

/** The rows a change touches, copied when first asked for. */
export class ChangedRows {
  readonly #days: readonly Day[];
  readonly #rows = new Map<
    string,
    { day: Day; g: number; was: string[]; now: string[] }
  >();

  constructor(days: readonly Day[]) {
    this.#days = days;
  }

  /** One group's day, to change. */
  at({ d, g }: Pick<Spot, "d" | "g">): string[] {
    const key = `${String(d)}|${String(g)}`;
    let row = this.#rows.get(key);
    if (row === undefined) {
      const day = this.#days[d];
      if (day === undefined) {
        throw new Error("no such day in the week");
      }
      const was = slotsIn(day, g);
      row = { day, g, was, now: [...was] };
      this.#rows.set(key, row);
    }
    return row.now;
  }

  changes(): Stretch[] {
    return [...this.#rows.values()].flatMap(({ day, g, was, now }) =>
      stretches(was, now).map(({ first, last }) => ({
        date: day.date,
        group: day.groups[g]?.id ?? "",
        timeBlocks: day.blocks.slice(first, last + 1).map(({ id }) => id),
        before: was.slice(first, last + 1),
        after: now.slice(first, last + 1)
      }))
    );
  }
}

/** Leaves every placement these cells are part of Open, whole. */
export function clear(row: string[], first: number, length = 1): void {
  for (let b = first; b < first + length; b += 1) {
    const at = placementAt(row, b);
    row.fill(OPEN, at.first, at.first + at.length);
  }
}

/**
 * Puts an item from `first` on, over Open cells, for up to `length` time blocks. It stops at the end
 * of the day, a filled cell, or one `stops` names. Gives how many it took.
 */
export function fill(
  row: string[],
  first: number,
  item: string,
  length: number,
  stops: (b: number) => boolean = () => false
): number {
  let taken = 0;
  while (
    taken < length &&
    row[first + taken] === OPEN &&
    !(taken > 0 && stops(first + taken))
  ) {
    row[first + taken] = taken === 0 ? item : `^${item}`;
    taken += 1;
  }
  return taken;
}

/** The stretches that take a change back. */
export function takenBack<T extends Stretch>(changes: readonly T[]): T[] {
  return changes
    .toReversed()
    .map((one) => ({ ...one, before: one.after, after: one.before }));
}
