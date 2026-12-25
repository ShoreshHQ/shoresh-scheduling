/**
 * A season's weeks: filled from its dates (WEEK-2.1, WEEK-2.2), and why one is refused (WEEK-1.3).
 *
 * Today's copies: `c/importEngine` weeks.js (`weeksOf`, `weeksToFill`), Apex `WeekCalendar.weeksOf`
 * and `SeasonWeeks.toFill`, the validation rule `Week__c.EndOnOrAfterStart` and
 * `WeekTriggerHandler`.
 */
import { named } from "./names.ts";
import type { SetupWords } from "./words.ts";
import {
  dateOf,
  firstDayOf,
  programDays,
  timeOf,
  weekdayIndex,
  weekdayOf,
  type Weekday
} from "./weekdays.ts";
import type { Program, Season, Week } from "./setup.ts";

const DAY_MS = 86_400_000;

export interface DateRange {
  readonly start: string;
  readonly end: string;
}

/**
 * The weeks covering the season's dates on these days: each starts on the first of the days
 * (`firstDayOf`; the season's own first day when it runs every day) and holds the days that fall in
 * the season, so short first and last weeks are kept. A season with none of the days has none.
 */
export function weeksOf(
  startDate: string,
  endDate: string,
  days: readonly Weekday[]
): DateRange[] {
  const first = timeOf(startDate);
  const end = timeOf(endDate);
  const weekStart = firstDayOf(days, weekdayIndex(startDate));
  const firstWeek =
    first - ((weekdayIndex(startDate) - weekStart + 7) % 7) * DAY_MS;
  const result: DateRange[] = [];
  for (let cursor = firstWeek; cursor <= end; cursor += 7 * DAY_MS) {
    const inWeek = [0, 1, 2, 3, 4, 5, 6]
      .map((i) => cursor + i * DAY_MS)
      .filter(
        (time) =>
          time >= first && time <= end && days.includes(weekdayOf(dateOf(time)))
      );
    const [from] = inWeek;
    const to = inWeek.at(-1);
    if (from !== undefined && to !== undefined) {
      result.push({ start: dateOf(from), end: dateOf(to) });
    }
  }
  return result;
}

export type FilledWeeks =
  | { readonly weeks: readonly Omit<Week, "id">[] }
  | { readonly refused: string };

/**
 * The weeks Fill in weeks adds to a season with none, named in the camp's word ("Week 1") and
 * numbered in order, on the days its programs run (Monday to Friday with none). Or why not:
 * Apex `SeasonWeeks.toFill`'s two refusals. Today's screens' own `weeksToFill` gives no weeks in
 * both of those cases and says nothing; see the register row for this.
 */
export function weeksToFill(
  season: Season,
  weeks: readonly Week[],
  programs: readonly Pick<Program, "days">[],
  words: SetupWords
): FilledWeeks {
  if (weeks.length > 0) {
    return {
      refused: `This ${words.sIn("Season")} already has ${words.pIn("Week")}. Add more one at a time.`
    };
  }
  const filled = weeksOf(
    season.startDate,
    season.endDate,
    programDays(programs)
  );
  if (filled.length === 0) {
    return {
      refused: `The dates of this ${words.sIn("Season")} have none of the days it runs, so there are no ${words.pIn("Week")} to fill in. Check its first and last days.`
    };
  }
  return {
    weeks: filled.map(({ start, end }, i) => ({
      name: `${words.s("Week")} ${String(i + 1)}`,
      startDate: start,
      endDate: end,
      sortOrder: i + 1
    }))
  };
}

/** "6/29/2026", as Apex's `Date.format()` says a date for an English-speaking user. */
export function dateInWords(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${String(month)}/${String(day)}/${String(year)}`;
}

export interface WeekTyped {
  readonly name: string;
  readonly startDate: string;
  readonly endDate: string;
}

/**
 * Why a week is refused, in the words it is shown with its name (WEEK-1.3): it ends before it
 * starts (validation rule `Week__c.EndOnOrAfterStart`), or another week of the season starts on
 * its day (`WeekTriggerHandler`). A week one day long is a week. `others`: the season's other
 * weeks.
 */
export function weekRefusal(
  typed: WeekTyped,
  others: readonly Pick<Week, "name" | "startDate">[],
  words: SetupWords
): string | null {
  if (typed.endDate < typed.startDate) {
    return named(typed.name, "End date is before Start date.");
  }
  const same = others.find(({ startDate }) => startDate === typed.startDate);
  if (same !== undefined) {
    return named(
      typed.name,
      `"${same.name}" already starts on ${dateInWords(typed.startDate)}. Each ${words.sIn("Week")} in a ${words.sIn("Season")} needs its own start date.`
    );
  }
  return null;
}
