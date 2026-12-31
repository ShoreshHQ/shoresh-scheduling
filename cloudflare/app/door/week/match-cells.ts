/**
 * One day as "Update to match setup" compares it (SetupMatchCells, SetupMatchNames): what each cell holds
 * and the placement it is part of, a cell being its group's and time block's ids, so two days with other
 * time blocks or groups still name the same cell the same way; and what everything is called.
 */
import type { Day, Item } from "../../../../screens/records/records.ts";
import {
  carriesOn,
  itemIn,
  OPEN,
  ownerOf,
  slotOf,
  slotsIn
} from "../../../../screens/records/slots.ts";
import { rangeOf } from "../published/published-changes.ts";

export type Block = Day["blocks"][number];

export interface Cells {
  readonly held: ReadonlyMap<string, string>;
  /** Each placement's cells, and each Open cell by itself, in the order of the day. */
  readonly placements: readonly (readonly string[])[];
  /** What a cell holds: Open when the day doesn't have it. */
  readonly at: (cell: string) => string;
  /** The cells of the placement it is part of; none when the day doesn't have it. */
  readonly around: (cell: string) => readonly string[];
}

export const cellOf = (group: string, block: string): string =>
  `${group}|${block}`;
export const groupOf = (cell: string): string => cell.split("|")[0] ?? "";
export const blockOf = (cell: string): string => cell.split("|")[1] ?? "";

/** A day's cells; none for no day. */
export function cellsOf(day: Day | null): Cells {
  const held = new Map<string, string>();
  const placements: string[][] = [];
  const placementOf = new Map<string, string[]>();
  for (const [g, group] of day?.groups.entries() ?? []) {
    let placement: string[] | undefined;
    for (const [b, slot] of (day === null ? [] : slotsIn(day, g)).entries()) {
      const cell = cellOf(group.id, day?.blocks[b]?.id ?? "");
      held.set(cell, slot);
      if (placement === undefined || !carriesOn(slot)) {
        placement = [];
        placements.push(placement);
      }
      placement.push(cell);
      placementOf.set(cell, placement);
    }
  }
  return {
    held,
    placements,
    at: (cell) => held.get(cell) ?? OPEN,
    around: (cell) => placementOf.get(cell) ?? []
  };
}

const sameIds = (
  one: readonly { readonly id: string }[],
  other: readonly { readonly id: string }[]
): boolean =>
  one.length === other.length &&
  one.every(({ id }) => other.some((row) => row.id === id));

/**
 * Whether two days have the same time blocks, at the same times and in the same order, and the same
 * groups, in any order. New times alone make a day one change, so they are never left unseen.
 */
export const isSameFrame = (was: Day, now: Day): boolean =>
  was.blocks.length === now.blocks.length &&
  was.blocks.every(({ id, startTime, endTime }, b) => {
    const block = now.blocks[b];
    return (
      block?.id === id &&
      block.startTime === startTime &&
      block.endTime === endTime
    );
  }) &&
  sameIds(was.groups, now.groups);

/** What the lines and dots call things: setup's names now; what it no longer has, as it was saved. */
export interface Names {
  readonly item: (slot: string) => Item;
  readonly itemName: (slot: string) => string;
  readonly group: (id: string) => string;
  readonly block: (id: string) => string;
  /** Every time block either day has, by its start. */
  readonly blocksByTime: readonly Block[];
  /** "Period 1 – Period 2" */
  readonly range: (first: string, last: string) => string;
}

export function namesOf(
  days: readonly (Day | null)[],
  groupNames: ReadonlyMap<string, string>,
  activities: readonly { readonly id: string; readonly name: string }[]
): Names {
  // The later day's win: the last one is setup's own.
  const there = days.filter((day) => day !== null);
  const items = new Map(
    there.flatMap((day) => day.items.map((one) => [slotOf(one), one]))
  );
  const blocks = new Map(
    there.flatMap((day) => day.blocks.map((one) => [one.id, one]))
  );
  const item = (slot: string): Item => {
    const owner = ownerOf(slot);
    const found = items.get(owner) ?? itemIn(owner);
    const name =
      found.kind === "A"
        ? activities.find(({ id }) => id === found.id)?.name
        : undefined;
    return { ...found, name: name ?? found.name };
  };
  const block = (id: string): string => blocks.get(id)?.name ?? "";
  return {
    item,
    itemName: (slot) => item(slot).name,
    group: (id) => groupNames.get(id) ?? "",
    block,
    blocksByTime: [...blocks.values()].sort(
      (a, b) => a.startTime.localeCompare(b.startTime) || (a.id < b.id ? -1 : 1)
    ),
    range: (first, last) => {
      const [from, to] = [blocks.get(first), blocks.get(last)];
      return from === undefined || to === undefined ? "" : rangeOf(from, to);
    }
  };
}

/** A day on a frame's time blocks and groups holding these cells, its items as the cells first use them. */
export function dayWith(
  frame: Day,
  held: ReadonlyMap<string, string>,
  names: Names
): Day {
  const items: Item[] = [];
  const placeOf = new Map<string, number>();
  const cell = (slot: string): string => {
    if (slot === OPEN) {
      return "";
    }
    if (carriesOn(slot)) {
      return "^";
    }
    const place = placeOf.get(slot) ?? items.push(names.item(slot));
    placeOf.set(slot, place);
    return String(place);
  };
  return {
    ...frame,
    rows: frame.groups.map((group) =>
      frame.blocks
        .map((block) => cell(held.get(cellOf(group.id, block.id)) ?? OPEN))
        .join(",")
    ),
    items,
    locks: []
  };
}
