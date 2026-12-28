/**
 * What one cell holds, said by itself so two copies of a day can be compared: `""` Open; an item
 * starting there, `A:swim` by its id or `T=Color War` by the name a file noted; or `^` and the item
 * it carries on. Two cells with the same item are the same, whatever each day numbers it.
 */
import type { Day, Item } from "./records.ts";

export const OPEN = "";

export function slotOf({
  kind,
  id,
  name
}: Pick<Item, "kind" | "id" | "name">): string {
  return id === null ? `${kind}=${name}` : `${kind}:${id}`;
}

/** The item a slot names. By an id alone, its name isn't known: it is called by its id. */
export function itemIn(slot: string): Item {
  const owner = ownerOf(slot);
  const name = owner.slice(2);
  return {
    kind: owner.slice(0, 1) as Item["kind"],
    id: owner[1] === "=" ? null : name,
    name
  };
}

export function carriesOn(slot: string): boolean {
  return slot.startsWith("^");
}

/** The item a cell belongs to, whether it starts there or carries on. */
export function ownerOf(slot: string): string {
  return carriesOn(slot) ? slot.slice(1) : slot;
}

/** Whether it holds a fixed or recurring activity. */
export function isSetTime(slot: string): boolean {
  return /^\^?[FR]/.test(slot);
}

/**
 * What each cell of a row holds, `called` saying how its items are told apart. One that carries on
 * from nothing is Open.
 */
export function slotsOf(
  cells: readonly string[],
  items: readonly Item[],
  called: (item: Item) => string = slotOf
): string[] {
  let owner = OPEN;
  return cells.map((cell) => {
    if (cell === "^") {
      return owner && `^${owner}`;
    }
    const held = items[Number(cell) - 1];
    owner = held === undefined ? OPEN : called(held);
    return owner;
  });
}

/** What each time block of a group's day holds. */
export function slotsIn(day: Day, g: number): string[] {
  const cells = (day.rows[g] ?? "").split(",");
  return slotsOf(
    day.blocks.map((_, b) => cells[b] ?? OPEN),
    day.items
  );
}

/**
 * What a person did to a cell, two things in one mark: `1` they locked it, so nothing changes it, `2`
 * they changed it by hand, `3` both, and nothing for neither. Every build keeps a cell with either
 * (Apex ScheduleGridLocks).
 */
export const MARKS = ["", "1", "2", "3"] as const;
export type Mark = (typeof MARKS)[number];

/** Only Unlock lets it change. */
export const saysLocked = (mark: Mark): boolean => mark === "1" || mark === "3";
export const saysByHand = (mark: Mark): boolean => mark === "2" || mark === "3";

export function markOf(isLocked: boolean, isByHand: boolean): Mark {
  return MARKS[isByHand ? (isLocked ? 3 : 2) : isLocked ? 1 : 0];
}

/** What either says: of two cells that are one now, or of a placement's cells together. */
export const bothMarks = (one: Mark, other: Mark): Mark =>
  markOf(
    saysLocked(one) || saysLocked(other),
    saysByHand(one) || saysByHand(other)
  );

/** The mark of each time block of a group's day. */
export function marksIn(day: Pick<Day, "blocks" | "locks">, g: number): Mark[] {
  const cells = (day.locks[g] ?? "").split(",");
  return day.blocks.map(
    (_, b) => MARKS.find((mark) => mark === cells[b]) ?? ""
  );
}

/** A day's marks as it keeps them, from each group's: none at all when no cell has one. */
export function marksKept(rows: readonly (readonly Mark[])[]): string[] {
  return rows.flat().some((mark) => mark !== "")
    ? rows.map((row) => row.join(","))
    : [];
}

/** Whether each time block of a group's day is locked. */
export function locksIn(
  day: Pick<Day, "blocks" | "locks">,
  g: number
): boolean[] {
  return marksIn(day, g).map(saysLocked);
}

/** Where the placement a cell is part of starts, and how many time blocks it runs. */
export function placementAt(
  row: readonly string[],
  b: number
): { readonly first: number; readonly length: number; readonly slot: string } {
  let first = b;
  while (first > 0 && carriesOn(row[first] ?? "")) {
    first -= 1;
  }
  const slot = row[first] ?? OPEN;
  let length = 1;
  while (slot !== OPEN && row[first + length] === `^${slot}`) {
    length += 1;
  }
  return { first, length, slot };
}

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
