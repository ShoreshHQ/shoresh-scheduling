/**
 * What every place that keeps a built week checks of it alike: that its days' cells are readable,
 * that what a person or setup put in a cell stayed, and that its notes point at this week. The
 * camp's own Worker (cloudflare/src/camp-week.ts) and the records in a visitor's browser
 * (in-browser.ts) both read a week this way, so it is written once.
 */
import type { Item } from "./records.ts";
import { slotOf, slotsOf } from "./slots.ts";

/** A day's row in its own cells; a day with no time blocks has none. */
export function cellsOf(row: string, blocks: number): string[] {
  return blocks === 0 && row === "" ? [] : row.split(",");
}

/** Whether every cell names one of the day's items, or carries on from a cell that holds one. */
export function readable(cells: readonly string[], items: number): boolean {
  return cells.every((cell, b) =>
    cell === "^" ? b > 0 && cells[b - 1] !== "" : Number(cell) <= items
  );
}

/**
 * What a built week's cells hold, for telling what Generate moved. An activity is its id, called what
 * setup calls it; anything else is its id and its name, as Generate changes neither.
 */
export function builtSlots(
  cells: readonly string[],
  items: readonly Item[]
): string[] {
  return slotsOf(cells, items, (item) =>
    item.kind === "A"
      ? slotOf(item)
      : `${item.kind}:${JSON.stringify([item.id, item.name])}`
  );
}

/**
 * The first cell where something other than an activity changed, or -1: only setup and people place
 * anything but an activity, and Generate never moves it.
 */
export function movedSetTime(
  was: readonly string[],
  now: readonly string[]
): number {
  return now.findIndex(
    (slot, b) =>
      slot !== was[b] &&
      ![slot, was[b]].every((one) => /^(?:\^?A[:=]|$)/.test(one ?? ""))
  );
}

/** An activity is called what setup calls it, whatever was sent. */
export function named(
  items: readonly Item[],
  names: ReadonlyMap<unknown, string>
): Item[] {
  return items.map(({ kind, id, name }) => ({
    kind,
    id,
    name: (kind === "A" ? names.get(id) : undefined) ?? name
  }));
}

/** The ids of what a day was started with, by its date. */
export type DayIds = ReadonlyMap<
  unknown,
  { readonly groups: ReadonlySet<string>; readonly blocks: ReadonlySet<string> }
>;

/** The index of the first open cell note that isn't about this week's cells or activities, or -1. */
export function firstWrongNote(
  open: readonly (readonly [
    string,
    string,
    string,
    ...(string | undefined)[]
  ])[],
  days: DayIds,
  activities: { has: (id: string) => boolean }
): number {
  return open.findIndex(
    ([date, group, block, , shortGroup = group, shortActivity]) => {
      const day = days.get(date);
      return !(
        day?.groups.has(group) === true &&
        day.blocks.has(block) &&
        day.groups.has(shortGroup) &&
        (shortActivity === undefined || activities.has(shortActivity))
      );
    }
  );
}
