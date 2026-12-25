/**
 * What every place that keeps a built week checks of it alike, and in one order: that its days' cells
 * are readable, that its notes point at this week, and that what a person or setup put in a cell
 * stayed. The camp's own Worker (cloudflare/src/camp-week.ts) and the records in a visitor's browser
 * (in-browser.ts) both read a week this way, so it is written once.
 */
import { lockedAt, type ChangedRow } from "./edited.ts";
import { refused, type Failure } from "./failure.ts";
import type { Day, DayCells, Item, Notes, WholeWeekSave } from "./records.ts";
import { locksIn, slotOf, slotsOf } from "./slots.ts";

/** A day's row in its own cells; a day with no time blocks has none. */
function cellsOf(row: string, blocks: number): string[] {
  return blocks === 0 && row === "" ? [] : row.split(",");
}

/** Whether every cell names one of the day's items, or carries on from a cell that holds one. */
function readable(cells: readonly string[], items: number): boolean {
  return cells.every((cell, b) =>
    cell === "^" ? b > 0 && cells[b - 1] !== "" : Number(cell) <= items
  );
}

/**
 * What a built week's cells hold, for telling what Generate moved. An activity is its id, called what
 * setup calls it; anything else is its id and its name, as Generate changes neither.
 */
function builtSlots(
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
function movedSetTime(was: readonly string[], now: readonly string[]): number {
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

/** The index of the first open cell note that isn't about this week's cells or activities, or -1. */
function firstWrongNote(
  open: Notes["open"],
  days: readonly Day[],
  activities: Activities
): number {
  const cells = new Map(
    days.map(({ date, groups, blocks }) => [
      date,
      {
        groups: new Set(groups.map(({ id }) => id)),
        blocks: new Set(blocks.map(({ id }) => id))
      }
    ])
  );
  return open.findIndex(
    ([date, group, block, , shortGroup = group, shortActivity]) => {
      const day = cells.get(date);
      return !(
        day?.groups.has(group) === true &&
        day.blocks.has(block) &&
        day.groups.has(shortGroup) &&
        (shortActivity === undefined || activities.has(shortActivity))
      );
    }
  );
}

/** The camp's activities, by id. */
interface Activities {
  readonly has: (id: string) => boolean;
}

interface Refusal {
  readonly failure: Failure;
}

const notThis = (field: string): Refusal => refused("notThisWeek", { field });

/** Why what was sent for one day can't be that day, or null. */
function wrongDay(
  { groups, blocks, items: before }: Day,
  { items, rows }: DayCells,
  activities: Activities,
  what: WholeWeekSave["what"],
  at: string
): Refusal | null {
  // One no longer set up, or only noted from a file, may stay in a day that has it already, and
  // comes back with a version that has it.
  const unknown = items.find(
    ({ kind, id, name }) =>
      what === "builtWeek" &&
      kind === "A" &&
      !(id !== null && activities.has(id)) &&
      !before.some((was) => was.id === id && was.name === name)
  );
  if (unknown !== undefined) {
    return refused("notSetUp", { activity: unknown.id ?? unknown.name });
  }
  if (rows.length !== groups.length) {
    return notThis(`${at}.rows`);
  }
  const cells = rows.map((row) => cellsOf(row, blocks.length));
  const wrong = cells.findIndex(
    (row) => row.length !== blocks.length || !readable(row, items.length)
  );
  if (wrong !== -1) {
    return notThis(`${at}.rows[${String(wrong)}]`);
  }
  // Only an activity of setup is placed by Generate: any other item must be in some cell.
  const used = new Set(cells.flat());
  const unused = items.findIndex(
    ({ kind }, i) => kind !== "A" && !used.has(String(i + 1))
  );
  return unused === -1 ? null : notThis(`${at}.items[${String(unused)}]`);
}

/**
 * Why a built week can't be this week, or each group's day before it and after it. The core built it
 * from that same setup, so its rules aren't all checked again: only that it is this week's grid, that
 * it names what is there and, by `staysIn` of each row in turn, that what a person or setup put there
 * stayed.
 *
 * Several things wrong are said in this order wherever a camp is kept: the days, then each day's
 * cells and items, then the notes, then the first cell that had to stay.
 */
export function builtRows(
  days: readonly Day[],
  sent: readonly DayCells[],
  about: Notes | null,
  activities: Activities,
  what: WholeWeekSave["what"]
): Refusal | { readonly rows: readonly ChangedRow[] } {
  const pairs = days.flatMap((day, d) => {
    const those = sent[d];
    return those?.date === day.date ? [{ day, those }] : [];
  });
  if (sent.length !== days.length || pairs.length !== days.length) {
    return notThis("days");
  }
  for (const [d, { day, those }] of pairs.entries()) {
    const wrong = wrongDay(day, those, activities, what, `days[${String(d)}]`);
    if (wrong !== null) {
      return wrong;
    }
  }
  const note = firstWrongNote(about?.open ?? [], days, activities);
  if (note !== -1) {
    return notThis(`notes.open[${String(note)}]`);
  }
  return {
    rows: pairs.flatMap(({ day, those }) => {
      const slots = ({ rows, items }: DayCells, g: number): string[] =>
        builtSlots(cellsOf(rows[g] ?? "", day.blocks.length), items);
      return day.groups.map(({ id: group }, g) => ({
        date: day.date,
        group,
        timeBlocks: day.blocks.map(({ id }) => id),
        was: slots(day, g),
        now: slots(those, g),
        locked: locksIn(day, g)
      }));
    })
  };
}

/** Whether the core's lock gate has anything to say of a row. */
export const hasLock = ({ locked }: ChangedRow): boolean =>
  locked.includes(true);

/**
 * Why a built week can't have this row, or null: `kept` is the locked cell the core's gate says
 * stays (LOCK-4.13), if any, and only setup and people place anything but an activity.
 */
export function staysIn(row: ChangedRow, kept: number | null): Refusal | null {
  if (kept !== null) {
    return lockedAt(row, kept);
  }
  const moved = movedSetTime(row.was, row.now);
  return moved === -1
    ? null
    : refused("staysWhereItIs", {
        day: row.date,
        group: row.group,
        timeBlock: row.timeBlocks[moved] ?? ""
      });
}
