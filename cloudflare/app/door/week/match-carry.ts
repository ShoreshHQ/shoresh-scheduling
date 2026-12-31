/**
 * The day as setup makes it now, with everything a person or a build placed carried over whole where it
 * still fits, at the same group and time blocks (SetupMatchCarry, SetupMatchOverlay). A trip or special
 * event goes first and wins its cells (SPECIAL-1.7); the rest go in the order of the day, so the same week
 * and setup always give the same day. What can't go is left out, with why.
 */
import type { Day } from "../../../../screens/records/records.ts";
import { isSetTime, OPEN, ownerOf } from "../../../../screens/records/slots.ts";
import {
  blockOf,
  cellsOf,
  groupOf,
  type Cells,
  type Names
} from "./match-cells.ts";
import type { MatchRules } from "./match-rules.ts";

export interface Carried {
  readonly held: ReadonlyMap<string, string>;
  /** Why each cell of a placement left out can't go. */
  readonly why: ReadonlyMap<string, string>;
}

/** A trip or special event, noted by name or placed. */
const isOverlay = (slot: string): boolean => /^\^?[TS]/.test(slot);
const isElective = (slot: string): boolean => slot.startsWith("E:");

export function carriedOver(
  before: Cells,
  target: Day,
  rules: MatchRules,
  names: Names
): Carried {
  const setUp = cellsOf(target);
  const held = new Map(setUp.held);
  const why = new Map<string, string>();
  /** Elective sets setup now puts at their time, for each group: never there twice for one that day. */
  const timed = new Set(
    [...setUp.held].flatMap(([cell, slot]) =>
      isElective(ownerOf(slot)) ? [`${ownerOf(slot)}|${groupOf(cell)}`] : []
    )
  );

  /** Its group isn't in the day or at camp then, or its time blocks changed; or null. */
  const whyNotThere = (placement: readonly string[]): string | null => {
    const group = groupOf(placement[0] ?? "");
    if (!target.groups.some(({ id }) => id === group)) {
      return rules.whyNoRow(group);
    }
    const blocks = placement.map(blockOf);
    const places = blocks.map((id) =>
      target.blocks.findIndex((block) => block.id === id)
    );
    for (const [i, at] of places.entries()) {
      if (at === -1) {
        return `${names.block(blocks[i] ?? "")} is no longer set up`;
      }
      if (at !== (places[0] ?? 0) + i) {
        return `Its ${rules.words.pIn("TimeBlock")} changed`;
      }
    }
    return blocks.every((block) => rules.atCamp(group, block))
      ? null
      : "Not at camp then";
  };

  const leaveOut = (placement: readonly string[], reason: string): void => {
    for (const cell of placement) {
      why.set(cell, reason);
    }
  };

  /** What setup has under a trip gives way: the rest of its run stays, starting again after the trip. */
  const giveWay = (cell: string, covered: ReadonlySet<string>): void => {
    const under = held.get(cell) ?? OPEN;
    if (under === OPEN || isOverlay(under)) {
      return;
    }
    const item = ownerOf(under);
    let isStart = true;
    let isAnyLeft = false;
    for (const one of setUp.around(cell)) {
      const holds = ownerOf(held.get(one) ?? OPEN) === item;
      const stays = holds && !covered.has(one);
      if (stays) {
        held.set(one, `${isStart ? "" : "^"}${item}`);
        isAnyLeft = true;
      } else if (holds) {
        held.set(one, OPEN);
      }
      isStart = !stays;
    }
    if (isElective(item) && !isAnyLeft) {
      timed.delete(`${item}|${groupOf(cell)}`);
    }
  };

  const put = (placement: readonly string[]): void => {
    for (const cell of placement) {
      held.set(cell, before.at(cell));
    }
  };
  const slotAt = ([first = ""]: readonly string[]): string => before.at(first);

  for (const placement of before.placements.filter((one) =>
    isOverlay(slotAt(one))
  )) {
    const reason =
      rules.whyNotItem(slotAt(placement)) ?? whyNotThere(placement);
    if (reason !== null) {
      leaveOut(placement, reason);
      continue;
    }
    const covered = new Set(placement);
    for (const cell of placement) {
      giveWay(cell, covered);
    }
    put(placement);
  }

  const whyNotPlaced = (
    slot: string,
    placement: readonly string[]
  ): string | null => {
    if (
      isElective(slot) &&
      timed.has(`${slot}|${groupOf(placement[0] ?? "")}`)
    ) {
      return "Now at its set time";
    }
    const taken = placement
      .map((cell) => held.get(cell) ?? OPEN)
      .find((there) => there !== OPEN);
    return (
      rules.whyNotItem(slot) ??
      whyNotThere(placement) ??
      rules.whyNotRunning(slot, placement, target.date) ??
      (taken === undefined ? null : `${names.itemName(taken)} goes here`)
    );
  };

  for (const placement of before.placements) {
    const slot = slotAt(placement);
    if (slot === OPEN || isOverlay(slot)) {
      continue;
    }
    // The day has its own set times; one here says only when its group or time blocks changed.
    const reason = isSetTime(slot)
      ? whyNotThere(placement)
      : whyNotPlaced(slot, placement);
    if (reason !== null) {
      leaveOut(placement, reason);
    } else if (!isSetTime(slot)) {
      put(placement);
    }
  }
  return { held, why };
}
