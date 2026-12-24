/** What a day is called (WEEK-1.5 to 1.7): "Monday", or "Day 1" where the season numbers its days. */
import { campDays } from "../records/generate.ts";
import type { CampWeek } from "../records/records.ts";

export interface DayName {
  /** "Monday" */
  readonly long: string;
  /** "Mon" */
  readonly short: string;
  /** "Jun 29" */
  readonly date: string;
}

export function dayNamesOf(
  week: Pick<CampWeek, "season" | "program">
): (date: string) => DayName {
  const { season, program } = week;
  const { first } = campDays(program.days, season.startDate);
  return (date) => {
    // Read as UTC and said as UTC, so no browser's time zone moves it a day.
    const at = new Date(`${date}T00:00:00Z`);
    const say = (options: Intl.DateTimeFormatOptions): string =>
      at.toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
    const place = (((at.getUTCDay() - first) % 7) + 7) % 7;
    const numbered = season.numberedDays ? `Day ${String(place + 1)}` : null;
    return {
      long: numbered ?? say({ weekday: "long" }),
      short: numbered ?? say({ weekday: "short" }),
      date: say({ month: "short", day: "numeric" })
    };
  };
}
