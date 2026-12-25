/**
 * "Keep theirs or use yours" (LOCK-4.4): what a person's change would do to the week as someone else
 * has left it since. Cells are told apart by their day, group and time block, never by where they
 * are, which moves when a time block is added.
 *
 * What it would send, and what it asks about, come from one comparison: every cell of someone else's
 * that it would change is shown before it is. Today's: weekEditor/conflicts.js.
 */
import type { CellAt } from "../records/edited.ts";
import type { Day } from "../records/records.ts";
import { isSetTime, OPEN, slotsIn } from "../records/slots.ts";
import { ChangedRows, clear, type Stretch } from "./runs.ts";

/** A cell someone else changed: what it holds now, and what this change would put there. */
export interface Clash extends CellAt {
  readonly theirs: string;
  readonly yours: string;
}

/** What a person chose, and what they saw in every row it touches. */
export interface Intent {
  readonly changes: readonly Stretch[];
  /** By cell (`keyOf`). */
  readonly seen: ReadonlyMap<string, string>;
}

export type Plan =
  /** A cell's day, group or time block is no longer in the week. */
  | { readonly is: "gone"; readonly at: CellAt }
  /** A time block was added between its cells. */
  | { readonly is: "apart"; readonly at: CellAt }
  /** A set time was put there. */
  | { readonly is: "setTime"; readonly at: CellAt; readonly slot: string }
  | {
      readonly is: "possible";
      readonly changes: readonly Stretch[];
      readonly clashes: readonly Clash[];
    };

export function keyOf({ date, group, timeBlock }: CellAt): string {
  return `${date}|${group}|${timeBlock}`;
}

/** The cells of a stretch, in order. */
export function cellsOf({ date, group, timeBlocks }: Stretch): CellAt[] {
  return timeBlocks.map((timeBlock) => ({ date, group, timeBlock }));
}

/** `days`: the week on the screen when the change was made. */
export function intentOf(
  days: readonly Day[],
  changes: readonly Stretch[]
): Intent {
  const seen = new Map<string, string>();
  for (const { date, group } of changes) {
    const day = days.find((one) => one.date === date);
    const g = day?.groups.findIndex(({ id }) => id === group) ?? -1;
    if (day !== undefined && g !== -1) {
      const slots = slotsIn(day, g);
      day.blocks.forEach(({ id: timeBlock }, b) => {
        seen.set(keyOf({ date, group, timeBlock }), slots[b] ?? OPEN);
      });
    }
  }
  // For an Undo or Redo, what its change left, which the screen may no longer show.
  for (const change of changes) {
    cellsOf(change).forEach((cell, i) => {
      seen.set(keyOf(cell), change.before[i] ?? OPEN);
    });
  }
  return { changes, seen };
}

/** The same choice, once the person has seen these. */
export function withSeen(intent: Intent, clashes: readonly Clash[]): Intent {
  return {
    ...intent,
    seen: new Map([
      ...intent.seen,
      ...clashes.map((one) => [keyOf(one), one.theirs] as const)
    ])
  };
}

/** The first cell of these changes the week hasn't got where they need it, or null. */
export function notThere(
  days: readonly Day[],
  changes: readonly Stretch[]
): Extract<Plan, { is: "gone" | "apart" }> | null {
  for (const change of changes) {
    const day = days.find(({ date }) => date === change.date);
    const hasGroup = day?.groups.some(({ id }) => id === change.group) === true;
    const cells = cellsOf(change);
    const at = change.timeBlocks.map((block) =>
      day !== undefined && hasGroup
        ? day.blocks.findIndex(({ id }) => id === block)
        : -1
    );
    const gone = cells[at.indexOf(-1)];
    if (gone !== undefined) {
      return { is: "gone", at: gone };
    }
    const apart = cells[at.findIndex((b, i) => b !== (at[0] ?? 0) + i)];
    if (apart !== undefined) {
      return { is: "apart", at: apart };
    }
  }
  return null;
}

/** What a person's change does to the week as it is now, anything it overlaps taken out whole. */
export function planOn(days: readonly Day[], { changes, seen }: Intent): Plan {
  const missing = notThere(days, changes);
  if (missing !== null) {
    return missing;
  }
  const rows = new ChangedRows(days);
  const own = new Set(changes.flatMap(cellsOf).map(keyOf));
  const placed = changes.map((change) => {
    const d = days.findIndex(({ date }) => date === change.date);
    const day = days[d];
    const g = day?.groups.findIndex(({ id }) => id === change.group) ?? -1;
    const first =
      day?.blocks.findIndex(({ id }) => id === change.timeBlocks[0]) ?? -1;
    return { change, row: rows.at({ d, g }), first };
  });
  for (const { change, row, first } of placed) {
    for (const [i, at] of cellsOf(change).entries()) {
      const slot = row[first + i] ?? OPEN;
      if (isSetTime(slot) && seen.get(keyOf(at)) !== slot) {
        return { is: "setTime", at, slot };
      }
    }
  }
  for (const { change, row, first } of placed) {
    clear(row, first, change.after.length);
  }
  for (const { change, row, first } of placed) {
    row.splice(first, change.after.length, ...change.after);
  }
  const found = rows.changes();
  return {
    is: "possible",
    changes: found,
    clashes: found.flatMap((change) =>
      cellsOf(change).flatMap((at, i) => {
        const [theirs, yours] = [change.before[i], change.after[i]];
        const asSeen = own.has(keyOf(at)) && seen.get(keyOf(at)) === theirs;
        return theirs === undefined ||
          yours === undefined ||
          theirs === yours ||
          asSeen
          ? []
          : [{ ...at, theirs, yours }];
      })
    )
  };
}
