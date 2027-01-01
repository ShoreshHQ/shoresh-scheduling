/** Setup as it is now, as "Update to match setup" reads it for one week, and its words (SetupMatchRules). */
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import { ownerOf } from "../../../../screens/records/slots.ts";
import { weekdayOf } from "../../../../screens/setup/weekdays.ts";
import type { Week } from "../shared/here.ts";
import { blockOf } from "./match-cells.ts";
import { weekRules, type WeekRules } from "./week-rules.ts";

export interface MatchRules extends Pick<
  WeekRules,
  "words" | "away" | "closed" | "atCamp" | "dayName"
> {
  readonly programName: string;
  /** Why what is placed can't stay this week, wherever it is, or null. */
  readonly whyNotItem: (slot: string) => string | null;
  /** Why not on this day at these cells: when it runs leaves one out. */
  readonly whyNotRunning: (
    slot: string,
    placement: readonly string[],
    date: string
  ) => string | null;
  /** Why a group's row isn't in the week now. */
  readonly whyNoRow: (group: string) => string;
}

const DELETED = "Deleted from setup";

export function matchRules(
  setup: SeasonSetup,
  { program, week }: Week
): MatchRules {
  const { words, away, closed, atCamp, dayName } = weekRules(setup, {
    week: week.id
  });
  const activityIn = (slot: string): string | null => {
    const owner = ownerOf(slot);
    return owner.startsWith("A:") ? owner.slice(2) : null;
  };
  return {
    words,
    away,
    closed,
    atCamp,
    dayName,
    programName: program.name,
    whyNotItem: (slot) => {
      const owner = ownerOf(slot);
      if (owner.startsWith("E:")) {
        return setup.electiveSets.some(({ id }) => id === owner.slice(2))
          ? null
          : DELETED;
      }
      if (!owner.startsWith("A")) {
        // One only named has nothing to compare with.
        return ["S:", "D:"].includes(owner.slice(0, 2)) &&
          ![...setup.specialEvents, ...setup.specialDays].some(
            ({ id }) => id === owner.slice(2)
          )
          ? DELETED
          : null;
      }
      const id = activityIn(slot);
      if (id === null || !setup.activities.some((one) => one.id === id)) {
        return DELETED;
      }
      const place = closed.get(id);
      if (place === undefined) {
        return null;
      }
      return place === null
        ? `Not running this ${words.sIn("Week")}`
        : `${place} is closed this ${words.sIn("Week")}`;
    },
    whyNotRunning: (slot, placement, date) => {
      const id = activityIn(slot);
      const weekday = weekdayOf(date);
      return setup.offTimes.some(
        (one) =>
          one.activity === id &&
          one.day === weekday &&
          placement.some((cell) => blockOf(cell) === one.timeBlock)
      )
        ? "Not running then"
        : null;
    },
    whyNoRow: (group) =>
      away.has(group) && setup.groups.some(({ id }) => id === group)
        ? `Not at camp this ${words.sIn("Week")}`
        : `No longer in ${program.name}`
  };
}
