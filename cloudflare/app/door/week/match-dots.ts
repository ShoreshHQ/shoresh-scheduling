/**
 * Why each cell of a week has a dot beside setup as it is now (SetupMatchDots, SetupMatchMoves): every cell
 * of a placement that would not stay as it is, and every Open cell setup now puts something in.
 */
import { OPEN } from "../../../../screens/records/slots.ts";
import { blockOf, groupOf, type Cells, type Names } from "./match-cells.ts";
import type { MatchRules } from "./match-rules.ts";

const holds = (day: Cells, other: Cells, placement: readonly string[]) =>
  placement.every((cell) => day.at(cell) === other.at(cell));

/** Placements of one day the other doesn't hold where they are, by group and what they are. */
function changed(one: Cells, other: Cells): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const placement of one.placements) {
    const [first = ""] = placement;
    const slot = one.at(first);
    if (slot !== OPEN && !holds(other, one, placement)) {
      const key = `${groupOf(first)}|${slot}`;
      found.set(key, [...(found.get(key) ?? []), first]);
    }
  }
  return found;
}

/** Where each placement went in its group's day: what is gone paired, in order, with what is new. */
function moves(before: Cells, after: Cells): Map<string, string> {
  const come = changed(after, before);
  return new Map(
    [...changed(before, after)].flatMap(([key, from]) =>
      from.flatMap((first, i): [string, string][] => {
        const to = come.get(key)?.[i];
        return to === undefined ? [] : [[first, to]];
      })
    )
  );
}

/** `carried`: why what was left out of the day now can't go. `isDay`: whether the week still has the day. */
export function dotsOn(
  before: Cells,
  after: Cells,
  carried: ReadonlyMap<string, string>,
  { rules, names, isDay }: { rules: MatchRules; names: Names; isDay: boolean }
): ReadonlyMap<string, string> {
  const movedTo = moves(before, after);
  const arrivals = new Set(movedTo.values());
  const moved = (slot: string, to: string): string =>
    `${names.itemName(slot)} moved to ${names.block(blockOf(to))}`;

  const whyFor = (placement: readonly string[]): string | null => {
    const [first = ""] = placement;
    const slot = before.at(first);
    if (slot === OPEN) {
      const there = after.at(first);
      const [start = ""] = after.around(first);
      if (there === OPEN) {
        return null;
      }
      return arrivals.has(start)
        ? moved(there, start)
        : `${names.itemName(there)} goes here`;
    }
    if (!isDay) {
      return `Not a day of ${rules.programName} now`;
    }
    if (holds(after, before, placement)) {
      return null;
    }
    const to = movedTo.get(first);
    return (
      carried.get(first) ??
      (to === undefined || to === first
        ? `${names.itemName(slot)} is no longer set up here`
        : moved(slot, to))
    );
  };

  return new Map(
    before.placements.flatMap((placement) => {
      const why = whyFor(placement);
      return why === null
        ? []
        : placement.map((cell): [string, string] => [cell, why]);
    })
  );
}
