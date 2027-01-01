/**
 * What setup says of one week for whoever puts placements into it from elsewhere (ManualWeekStart,
 * SetupMatchRules): who is at camp when, and what can't be placed there and why.
 */
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import { ownerOf } from "../../../../screens/records/slots.ts";
import type { WhichWeek } from "../../../../screens/records/in-browser.ts";
import { sayDay } from "../../../../screens/setup/day-words.ts";
import { setupWordsOf, type Words } from "../shared/words.ts";

export interface WeekRules {
  readonly words: Words;
  /** Groups away the whole week. */
  readonly away: ReadonlySet<string>;
  /** Off this week by its own mark, or by its place's: then that place's name. */
  readonly closed: ReadonlyMap<string, string | null>;
  /** Whether a group is at camp in a time block, any week it is at camp in (SetTimePlan.atCamp). */
  readonly atCamp: (group: string, timeBlock: string) => boolean;
  /** Why what a slot holds can't be copied into this week at all, or null (ManualWeekStart.whyNotItem). */
  readonly whyNotItem: (slot: string) => string | null;
  readonly dayName: (date: string) => string;
}

const DELETED = "deleted from setup";

export const groupsAwayIn = (
  { weekExceptions }: SeasonSetup,
  week: string
): Set<string> =>
  new Set(
    weekExceptions
      .filter((one) => one.week === week)
      .flatMap(({ group }) => group ?? [])
  );

/** Each activity off this week; by its place alone, with that place's name. */
function closedIn(
  { weekExceptions, activities, locations }: SeasonSetup,
  week: string
): Map<string, string | null> {
  const off = weekExceptions.filter((one) => one.week === week);
  const byItself = new Set(off.map(({ activity }) => activity));
  const places = new Set(off.map(({ location }) => location));
  return new Map(
    activities.flatMap(({ id, location }): [string, string | null][] =>
      byItself.has(id)
        ? [[id, null]]
        : location !== null && places.has(location)
          ? [[id, locations.find((one) => one.id === location)?.name ?? ""]]
          : []
    )
  );
}

export function weekRules(
  setup: SeasonSetup,
  { week }: Pick<WhichWeek, "week">
): WeekRules {
  const words = setupWordsOf(setup.campWords);
  const closed = closedIn(setup, week);
  const isIn = (
    rows: readonly { readonly id: string }[],
    id: string
  ): boolean => rows.some((one) => one.id === id);
  return {
    words,
    away: groupsAwayIn(setup, week),
    closed,
    atCamp: (groupId, blockId) => {
      const group = setup.groups.find(({ id }) => id === groupId);
      const block = setup.timeBlocks.find(({ id }) => id === blockId);
      return (
        group !== undefined &&
        block !== undefined &&
        (group.availability === "AllDay" ||
          group.availability === `${block.partOfDay}Only`)
      );
    },
    whyNotItem: (slot) => {
      const owner = ownerOf(slot);
      const [kind, id] = [owner.slice(0, 1), owner.slice(2)];
      if (owner.charAt(1) !== ":" || !"SEA".includes(kind)) {
        return "not set up yet";
      }
      if (kind === "S") {
        return `a ${words.sIn("SpecialEvent")} is put on each day by hand`;
      }
      if (kind === "E") {
        return isIn(setup.electiveSets, id) ? null : DELETED;
      }
      if (!isIn(setup.activities, id)) {
        return DELETED;
      }
      return closed.has(id) ? `not running this ${words.sIn("Week")}` : null;
    },
    dayName: (date) => sayDay(setup, date)
  };
}
