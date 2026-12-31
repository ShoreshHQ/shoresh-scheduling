/**
 * One week's placements put into another (ManualWeekCopy, ManualWeekPlacements): each day onto the day
 * with the same weekday (a second Monday onto the second), group by group, placement by placement at
 * the same time blocks. A placement goes only whole, into Open cells where its group is at camp; any
 * other is listed with why ("Swim · Bunk 3 · Monday: not at camp then"), never guessed.
 */
import type { Day, Run } from "../../../../screens/records/records.ts";
import {
  isSetTime,
  locksIn,
  OPEN,
  ownerOf,
  placementAt,
  slotOf,
  slotsIn
} from "../../../../screens/records/slots.ts";
import { weekdayOf } from "../../../../screens/setup/weekdays.ts";
import type { WeekRules } from "./week-rules.ts";

export interface Placement {
  readonly first: number;
  readonly length: number;
  readonly slot: string;
}

/** A day being filled: what each cell holds by now. */
export interface Filling {
  readonly day: Day;
  readonly slots: string[][];
}
export const filling = (day: Day): Filling => ({
  day,
  slots: day.groups.map((_, g) => slotsIn(day, g))
});

/** A group's placements, set times aside: a week has its own. */
export function placementsIn(slots: readonly string[]): Placement[] {
  const found: Placement[] = [];
  for (let b = 0; b < slots.length; b += 1) {
    const at = placementAt(slots, b);
    b = at.first + at.length - 1;
    if (at.slot !== OPEN && !isSetTime(at.slot)) {
      found.push(at);
    }
  }
  return found;
}

/** Where a placement's time blocks are on another day, side by side, or -1. */
function firstOn(from: Day, { first, length }: Placement, to: Day): number {
  const its = from.blocks.slice(first, first + length).map(({ id }) => id);
  const at = to.blocks.findIndex(({ id }) => id === its[0]);
  return its.every((id, i) => to.blocks[at + i]?.id === id) ? at : -1;
}

/** Whether a row holds this very placement: the same time blocks, no shorter or longer. */
export function holds(
  from: Day,
  placement: Placement,
  to: Pick<Filling, "day">,
  row: readonly string[]
): boolean {
  const first = firstOn(from, placement, to.day);
  if (first === -1) {
    return false;
  }
  const there = placementAt(row, first);
  return (
    there.slot === placement.slot &&
    there.first === first &&
    there.length === placement.length
  );
}

export const nameIn = ({ items }: Day, slot: string): string =>
  items.find((item) => slotOf(item) === ownerOf(slot))?.name ?? ownerOf(slot);

export interface Placed<T> {
  readonly it: T;
  readonly date: string;
  readonly name: string;
}
/** Days in date order by weekday and which of that weekday they are: "Monday", then "Monday 2". */
export function byPlace<T>(
  days: readonly T[],
  dateOf: (day: T) => string,
  { dayName }: WeekRules
): Map<string, Placed<T>> {
  const seen = new Map<string, number>();
  return new Map(
    days.map((it) => {
      const date = dateOf(it);
      const weekday = weekdayOf(date);
      const nth = (seen.get(weekday) ?? 0) + 1;
      seen.set(weekday, nth);
      const [year = "", month = "", day = ""] = date.split("-");
      return nth === 1
        ? [weekday, { it, date, name: dayName(date) }]
        : [
            `${weekday} ${String(nth)}`,
            {
              it,
              date,
              name: `${dayName(date)} ${String(Number(month))}/${String(Number(day))}/${year}`
            }
          ];
    })
  );
}

/** What fills or clears one placement's cells. `locked`: only an Open or unlocked cell is ever changed. */
export const runOf = (
  { date, blocks, groups }: Day,
  g: number,
  { first, length, slot }: Placement,
  way: "fill" | "clear"
): Run => {
  const cells = Array.from({ length }, (_, i) => (i === 0 ? slot : `^${slot}`));
  const open = cells.map(() => OPEN);
  return {
    date,
    group: groups[g]?.id ?? "",
    timeBlocks: blocks.slice(first, first + length).map(({ id }) => id),
    before: way === "fill" ? open : cells,
    after: way === "fill" ? cells : open,
    locked: cells.map(() => ""),
    leaves: null
  };
};

/** `source` and `target` say names as lines should. What is copied is put in `target` as it goes. */
export function copyInto(
  target: readonly Filling[],
  source: readonly Day[],
  rules: WeekRules,
  {
    skipGroups = new Set(),
    skipPlaces = new Set(),
    noSuchDay = `not in this ${rules.words.sIn("Week")}`
  }: {
    readonly skipGroups?: ReadonlySet<string>;
    /** Days (as `byPlace` keys them) nothing is copied from or into. */
    readonly skipPlaces?: ReadonlySet<string>;
    readonly noSuchDay?: string;
  } = {}
): { readonly runs: Run[]; readonly leftOut: string[] } {
  const runs: Run[] = [];
  const leftOut: string[] = [];

  const whyNot = (
    from: Day,
    placement: Placement,
    { day, slots }: Filling,
    g: number
  ): string | null => {
    const why = rules.whyNotItem(placement.slot);
    if (why !== null) {
      return why;
    }
    const first = firstOn(from, placement, day);
    if (first === -1) {
      return `that day has no ${from.blocks[placement.first]?.name ?? ""}`;
    }
    const group = day.groups[g]?.id ?? "";
    const locks = locksIn(day, g);
    for (let b = first; b < first + placement.length; b += 1) {
      if (!rules.atCamp(group, day.blocks[b]?.id ?? "")) {
        return "not at camp then";
      }
      const there = slots[g]?.[b] ?? OPEN;
      if (there !== OPEN) {
        return `${nameIn(day, there)} is there`;
      }
      if (locks[b] === true) {
        return "locked empty";
      }
    }
    return null;
  };

  const copyGroup = (from: Day, sg: number, to: Placed<Filling>): void => {
    const { day, slots } = to.it;
    const group = from.groups[sg];
    if (group === undefined || skipGroups.has(group.id)) {
      return;
    }
    const g = day.groups.findIndex(({ id }) => id === group.id);
    const row = slots[g];
    for (const placement of placementsIn(slotsIn(from, sg))) {
      if (row !== undefined && holds(from, placement, to.it, row)) {
        continue;
      }
      const why =
        row === undefined
          ? `not at camp this ${rules.words.sIn("Week")}`
          : whyNot(from, placement, to.it, g);
      if (why !== null) {
        leftOut.push(
          `${nameIn(from, placement.slot)} · ${group.name} · ${to.name}: ${why}`
        );
        continue;
      }
      const first = firstOn(from, placement, day);
      const run = runOf(day, g, { ...placement, first }, "fill");
      row?.splice(first, run.after.length, ...run.after);
      runs.push(run);
    }
  };

  const from = byPlace(source, ({ date }) => date, rules);
  for (const [place, to] of byPlace(target, ({ day }) => day.date, rules)) {
    const day = from.get(place)?.it;
    from.delete(place);
    if (day !== undefined && !skipPlaces.has(place)) {
      for (const sg of day.groups.keys()) {
        copyGroup(day, sg, to);
      }
    }
  }
  for (const { it, name } of from.values()) {
    if (it.groups.some((_, g) => placementsIn(slotsIn(it, g)).length > 0)) {
      leftOut.push(`${name}: ${noSuchDay}`);
    }
  }
  return { runs, leftOut };
}
