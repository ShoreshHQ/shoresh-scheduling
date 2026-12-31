/**
 * The whole week as a person chose to have it, its locks too: Start over, and a version brought back
 * into Generated Schedule. Both are the lock gate's to leave alone (LOCK-4.13), and both take the week
 * only as it was seen.
 */
import type {
  BuiltWeekSave,
  Day
} from "../../../../screens/records/records.ts";
import {
  placementAt,
  isSetTime,
  markOf,
  marksIn,
  OPEN,
  saysLocked,
  slotsIn
} from "../../../../screens/records/slots.ts";
import { builtRows, staysIn } from "../../../../screens/records/week-checks.ts";
import type { CampInTab, KeptRow, KeptWeek } from "./camp.ts";
import { refusalFromServer, UNREADABLE } from "./errors.ts";

/** Whether the week itself is as it was then: setup may have moved on. */
export const isWeekOf = (seen: string, { rev }: KeptWeek): boolean =>
  seen.split(".").at(-1) === String(rev);

/** Every placement but a set time changed by hand: a person put it there (GeneratedLockCells.markPlaced). */
export const markPlaced = (days: readonly Day[]): Day[] =>
  days.map((day) => ({
    ...day,
    locks: day.groups.map((_, g) => {
      const slots = slotsIn(day, g);
      return marksIn(day, g)
        .map((mark, b) => {
          const { slot } = placementAt(slots, b);
          if (isSetTime(slot)) {
            return "";
          }
          return slot === OPEN ? mark : markOf(saysLocked(mark), true);
        })
        .join(",");
    })
  }));

/**
 * The week with every activity and lock taken out, but for a day a special day replaces, which stays as
 * it is (its own schedule); null: someone saved it since (GeneratedStartOver, which leaves those dates
 * alone). `replaced`: the dates of those days.
 */
export const startOver = (
  camp: CampInTab,
  change: BuiltWeekSave,
  beside: readonly KeptRow[],
  replaced: ReadonlySet<string> = new Set()
): Promise<string | null> =>
  camp.records.replace(change, (now) => {
    if (!isWeekOf(change.seen, now)) {
      return null;
    }
    const made = builtRows(
      now.days,
      change.days,
      change.notes,
      new Set(),
      change.what
    );
    if (
      "failure" in made ||
      made.rows.some(
        (row) =>
          staysIn(row, null) !== null ||
          (!replaced.has(row.date) &&
            row.now.some((slot) => /^\^?A/.test(slot)))
      )
    ) {
      throw refusalFromServer(UNREADABLE);
    }
    return {
      week: {
        option: change.option,
        notes: change.notes,
        days: now.days.map((day, d) => ({
          ...day,
          ...change.days[d],
          locks: []
        }))
      },
      beside
    };
  });
