/** Says a day as its season does (WEEK-1.5 to WEEK-1.7; Apex `DayWords`): "Monday", or "Day 1". */
import { campFirstDay, WEEKDAYS, weekdayOf, type Weekday } from "./weekdays.ts";

interface Season {
  readonly season: {
    readonly startDate: string;
    readonly numberedDays: boolean;
  };
  readonly programs: readonly { readonly days: readonly Weekday[] }[];
}

/** `DayWords.sayWeekday`. */
export function sayWeekday({ season, programs }: Season, day: Weekday): string {
  if (!season.numberedDays) {
    return day;
  }
  const first = campFirstDay(programs, season.startDate) - 1;
  return `Day ${String(((WEEKDAYS.indexOf(day) - first + 7) % 7) + 1)}`;
}

/** `DayWords.say`. */
export const sayDay = (setup: Season, date: string): string =>
  sayWeekday(setup, weekdayOf(date));
