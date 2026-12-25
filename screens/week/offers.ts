/**
 * What a cell offers a person: what can go in it, by what they typed, and which locks they can turn.
 * Today's: weekEditor's editorOptions and nearNames.js, generatedSchedule/editing.js and locks.js.
 */
import type { CellAt } from "../records/edited.ts";
import type { CampWeek, LockChange } from "../records/records.ts";
import { locksIn, OPEN } from "../records/slots.ts";
import { ByHand, type Placeable } from "./by-hand.ts";
import { awayIn, placedIn } from "./cells.ts";
import { keyOf } from "./conflict.ts";
import { setName } from "./grid.ts";
import { namedNow } from "./names.ts";
import type { Spot } from "./runs.ts";
import type { Week } from "./week.ts";

/** One thing that can go in a cell. `item`: null empties it. */
export interface Offer {
  readonly item: Placeable | null;
  /** "Swim", "Chugim (4)", "Open" */
  readonly label: string;
  /** Why it isn't usual there; it can be placed all the same (GEN-9.9). */
  readonly note: string | null;
}

export interface LockChoice {
  readonly scope: "cell" | "day" | "group" | "groupDay";
  /** "Bunk 1 · Monday" */
  readonly name: string;
  /** "Lock Bunk 1 · Monday" */
  readonly label: string;
  /** Said once it is done: "Locked Bunk 1, Monday." */
  readonly done: string;
  readonly change: Pick<LockChange, "lock" | "date" | "group" | "timeBlock">;
  /** Every cell whose lock it chooses, locked already or not (`keyOf`). */
  readonly cells: readonly string[];
}

export interface CellOffers {
  readonly at: CellAt;
  /** "Bunk 1 · Monday · Period 2" */
  readonly where: string;
  /** Nothing can go in it until it is unlocked. */
  readonly locked: boolean;
  /** Whether what it holds can be moved, taken out, or made longer or shorter. */
  readonly movable: boolean;
  /** The closest to what was typed first, where nothing has just that in its name (LOCK-4.11). */
  readonly offers: readonly Offer[];
  readonly locks: readonly LockChoice[];
}

/** Names as people mean them: spaces and capitals aside. */
function loose(name: string): string {
  return name.replace(/\s+/g, "").toLowerCase();
}

/** How many letters to change, add or drop to turn one name into the other. */
function lettersApart(one: string, other: string): number {
  let row = Array.from({ length: other.length + 1 }, (_, i) => i);
  for (let i = 1; i <= one.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= other.length; j += 1) {
      next.push(
        Math.min(
          (row[j] ?? 0) + 1,
          (next[j - 1] ?? 0) + 1,
          (row[j - 1] ?? 0) + (one[i - 1] === other[j - 1] ? 0 : 1)
        )
      );
    }
    row = next;
  }
  return row[other.length] ?? 0;
}

/** At most three whose names are no more than half the typed letters away, the closest first. */
function closest<T extends { readonly name: string }>(
  typed: string,
  all: readonly T[]
): T[] {
  const most = Math.max(1, Math.floor(typed.length / 2));
  return all
    .map((one) => ({ one, apart: lettersApart(typed, loose(one.name)) }))
    .filter(({ apart }) => apart <= most)
    .sort((a, b) => a.apart - b.apart)
    .slice(0, 3)
    .map(({ one }) => one);
}

function inOrder(week: CampWeek): CampWeek["activities"] {
  return week.activities.toSorted(
    (a, b) =>
      (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) ||
      a.name.localeCompare(b.name) ||
      (a.id < b.id ? -1 : 1)
  );
}

/** Whether an activity is for a group: no rows at all is everyone (CORE-3.5). */
function isFor(week: CampWeek, activity: string, group: string): boolean {
  const rows = week.eligibilities.filter((one) => one.activity === activity);
  const division = week.groups.find(({ id }) => id === group)?.division;
  return (
    rows.length === 0 ||
    rows.some(
      (one) =>
        one.group === group ||
        (one.division !== null && one.division === division)
    )
  );
}

function offersFor(
  week: CampWeek,
  group: { readonly id: string; readonly name: string },
  isFilled: boolean,
  text: string
): Offer[] {
  const typed = loose(text);
  const holds = ({ name }: { readonly name: string }): boolean =>
    loose(name).includes(typed);
  const activities = inOrder(week);
  const named = activities.filter(holds);
  const matches = named.length === 0 ? closest(typed, activities) : named;
  const offers = matches.map(({ id, name }): Offer => ({
    item: { kind: "A", id },
    label: name,
    note: isFor(week, id, group.id) ? null : `Not set up for ${group.name}`
  }));
  return [
    ...(isFilled && typed === ""
      ? [{ item: null, label: "Open", note: null }]
      : []),
    ...week.electiveSets.filter(holds).map((set): Offer => ({
      item: { kind: "E", id: set.id },
      label: setName(week, set),
      note: null
    })),
    ...offers.filter(({ note }) => note === null),
    ...offers.filter(({ note }) => note !== null)
  ];
}

/** A placement or an Open cell, as a lock weighs it. */
interface Lockable {
  readonly date: string;
  readonly group: string;
  readonly timeBlocks: readonly string[];
  readonly isOpen: boolean;
  readonly locked: boolean;
}

/**
 * The week's cells a lock can be turned on. Never a set time (LOCK-1.3). An empty cell where the
 * group is away is one only while a lock is left on it, so that it can be unlocked (LOCK-6.2).
 */
function lockables({ opened, atCamp }: Week): Lockable[] {
  const isAway = awayIn(opened, atCamp);
  return opened.schedule.days.flatMap((day) =>
    day.groups.flatMap(({ id: group }, g) => {
      const marks = locksIn(day, g);
      return placedIn(day, g).flatMap(({ row, rows, item }) => {
        const timeBlocks = day.blocks
          .slice(row, row + rows)
          .map(({ id }) => id);
        const isOpen = item === null;
        const locked = marks.slice(row, row + rows).includes(true);
        const isLeftOut = isOpen
          ? !locked && isAway(group, timeBlocks[0] ?? "")
          : item.kind === "F" || item.kind === "R";
        return isLeftOut
          ? []
          : [{ date: day.date, group, timeBlocks, isOpen, locked }];
      });
    })
  );
}

function lockChoices(
  week: Week,
  at: CellAt,
  byHand: ByHand,
  spot: Spot
): LockChoice[] {
  const { date, group, timeBlock } = at;
  const all = lockables(week);
  const offer = (
    scope: LockChoice["scope"],
    name: string,
    where: Partial<CellAt>
  ): LockChoice[] => {
    const here = all.filter(
      (one) =>
        (where.date ?? one.date) === one.date &&
        (where.group ?? one.group) === one.group &&
        (where.timeBlock === undefined ||
          one.timeBlocks.includes(where.timeBlock))
    );
    // Keeping a cell empty is always a Lock on that one cell (LOCK-1.2).
    const toLock = here.filter(({ isOpen }) => scope === "cell" || !isOpen);
    const choice = (lock: boolean, cells: readonly Lockable[]): LockChoice => ({
      scope,
      name,
      label: `${lock ? "Lock" : "Unlock"} ${name}`,
      done: `${lock ? "Locked" : "Unlocked"} ${name.split(" · ").join(", ")}.`,
      change: {
        lock,
        date: where.date ?? null,
        group: where.group ?? null,
        timeBlock: where.timeBlock ?? null
      },
      cells: cells.flatMap((one) =>
        one.timeBlocks.map((block) => keyOf({ ...one, timeBlock: block }))
      )
    });
    return [
      ...(toLock.some(({ locked }) => !locked) ? [choice(true, toLock)] : []),
      ...(here.some(({ locked }) => locked) ? [choice(false, here)] : [])
    ];
  };
  const row = byHand.rowName(spot);
  const day = week.dayName(date).long;
  return [
    ...offer("cell", byHand.cellName(spot), { date, group, timeBlock }),
    ...offer("day", day, { date }),
    ...offer("group", row.slice(0, -` · ${day}`.length), { group }),
    ...offer("groupDay", row, { date, group })
  ];
}

/** What a cell offers, or null when the week has no such cell. */
export function offersAt(
  week: Week,
  at: CellAt,
  typed = ""
): CellOffers | null {
  const byHand = new ByHand(week);
  const spot = byHand.spot(at);
  if (spot === null) {
    return null;
  }
  const named = namedNow(week.opened);
  const { slot } = byHand.placementAt(spot);
  const group = named.schedule.days[spot.d]?.groups[spot.g];
  return {
    at,
    where: byHand.cellName(spot),
    locked: byHand.isLocked(spot),
    movable: byHand.canMove(spot),
    offers:
      group === undefined ? [] : offersFor(named, group, slot !== OPEN, typed),
    locks: lockChoices(week, at, byHand, spot)
  };
}
