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

/** What each time block of a group's day holds. One that carries on from nothing is Open. */
export function slotsIn(day: Day, g: number): string[] {
  const cells = (day.rows[g] ?? "").split(",");
  let owner = OPEN;
  return day.blocks.map((_, b) => {
    const cell = cells[b] ?? "";
    if (cell === "^") {
      return owner && `^${owner}`;
    }
    const held = day.items[Number(cell) - 1];
    owner = held === undefined ? OPEN : slotOf(held);
    return owner;
  });
}

/** Whether each time block of a group's day is locked. */
export function locksIn(day: Day, g: number): boolean[] {
  const cells = (day.locks[g] ?? "").split(",");
  return day.blocks.map((_, b) => cells[b] === "1");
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
