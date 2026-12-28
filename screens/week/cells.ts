/** What the cells of a week hold, as every part of the week's screen reads them. */
import { groupsHere } from "../records/generate.ts";
import type { CampWeek, Day, Item } from "../records/records.ts";
import { locksIn } from "../records/slots.ts";

/** What starts in a cell, or nothing (Open): which time block, counted from 0, and how many. */
export interface Placed {
  readonly row: number;
  readonly rows: number;
  readonly item: Item | null;
}

/** One group's day: each placement and each Open cell, in order. */
export function placedIn(day: Day, g: number): readonly Placed[] {
  const found: { row: number; rows: number; item: Item | null }[] = [];
  const cells = (day.rows[g] ?? "").split(",");
  day.blocks.forEach((_, row) => {
    const cell = cells[row] ?? "";
    const before = found.at(-1);
    if (cell === "^" && before !== undefined && before.item !== null) {
      before.rows += 1;
    } else {
      found.push({ row, rows: 1, item: day.items[Number(cell) - 1] ?? null });
    }
  });
  return found;
}

/** A cell's name in everything the core says: "date|group|time block". */
export function cellKey(day: Day, g: number, row: number): string {
  return `${day.date}|${day.groups[g]?.id ?? ""}|${day.blocks[row]?.id ?? ""}`;
}

/** Whether a person locked any of the cells this covers. */
export function isLocked(day: Day, g: number, { row, rows }: Placed): boolean {
  return locksIn(day, g)
    .slice(row, row + rows)
    .includes(true);
}

/** Whether a group with this availability is at camp in that part of the day: the core's rule. */
export type AtCamp = (
  availability: CampWeek["groups"][number]["availability"],
  partOfDay: CampWeek["timeBlocks"][number]["partOfDay"] | null
) => boolean;

/**
 * Whether a group is away from camp in a time block (by their ids). A group away this week, or no
 * longer in setup, is away in all of them: today's `checkGeneratedWeek` says so around the core's
 * own rule (force-app/main/default/lwc/engine/engine.js), and so does this.
 */
export function awayIn(
  week: CampWeek,
  atCamp: AtCamp
): (group: string, block: string) => boolean {
  const here = groupsHere(week);
  const parts = new Map(week.timeBlocks.map((one) => [one.id, one.partOfDay]));
  return (group, block) => {
    const availability = here.get(group)?.availability;
    return (
      availability === undefined ||
      !atCamp(availability, parts.get(block) ?? null)
    );
  };
}
