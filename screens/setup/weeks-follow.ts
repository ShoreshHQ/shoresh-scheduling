/**
 * A season's weeks following the days its programs run, when a program's days change (WEEK-2.7,
 * repo ADR 0028): laid out as Fill in weeks lays them, each keeping its name. No week is made or
 * dropped by it, and none loses a day its schedules hold: then every week stays as it is, and why
 * is said.
 *
 * Today's copy: Apex `SeasonWeeksFollow.followProgramDays`. Its sentences are not here: this says
 * what moved, or what stopped it, as data.
 */
import type { Program, Season, Week } from "./setup.ts";
import { programDays } from "./weekdays.ts";
import { weeksOf } from "./weeks.ts";

export interface MovedWeek {
  readonly week: string;
  readonly wasStart: string;
  readonly wasEnd: string;
  readonly startDate: string;
  readonly endDate: string;
}

export type WeeksFollowed =
  | { readonly moved: readonly MovedWeek[] }
  /** On these days the season would have another number of weeks. */
  | {
      readonly left: "otherCount";
      readonly now: number;
      readonly would: number;
    }
  /** This week has a schedule on a day it would no longer have. */
  | { readonly left: "dayHeld"; readonly week: string };

/** One order for text, by its code units. */
function before(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * What the weeks do when the programs run these days; null when nothing needs to move.
 * `scheduled`: every date a week's schedules hold, of any program.
 */
export function weeksFollow(
  season: Season,
  weeks: readonly Week[],
  programs: readonly Pick<Program, "days">[],
  scheduled: () => readonly { readonly week: string; readonly date: string }[]
): WeeksFollowed | null {
  if (weeks.length === 0) {
    return null;
  }
  const ranges = weeksOf(
    season.startDate,
    season.endDate,
    programDays(programs)
  );
  if (ranges.length !== weeks.length) {
    return { left: "otherCount", now: weeks.length, would: ranges.length };
  }
  const moved = weeks
    .toSorted(
      (a, b) =>
        before(a.startDate, b.startDate) ||
        // As SOQL's ascending order: no order first.
        (a.sortOrder ?? -1) - (b.sortOrder ?? -1) ||
        before(a.id, b.id)
    )
    .flatMap(({ id, startDate, endDate }, i): MovedWeek[] => {
      const range = ranges[i];
      return range === undefined ||
        (range.start === startDate && range.end === endDate)
        ? []
        : [
            {
              week: id,
              wasStart: startDate,
              wasEnd: endDate,
              startDate: range.start,
              endDate: range.end
            }
          ];
    });
  if (moved.length === 0) {
    return null;
  }
  const to = new Map(moved.map((one) => [one.week, one]));
  const held = scheduled()
    .toSorted((a, b) => before(a.date, b.date))
    .find(({ week, date }) => {
      const now = to.get(week);
      return now !== undefined && (date < now.startDate || date > now.endDate);
    });
  return held === undefined ? { moved } : { left: "dayHeld", week: held.week };
}
