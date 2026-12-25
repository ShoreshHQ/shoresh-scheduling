/**
 * The days of the week a camp runs, and where its week starts (WEEK-1.1, WEEK-1.2). Dates are
 * `2026-07-06` text and are counted in whole days in UTC, so a daylight-saving change, a year end
 * or a leap day moves nothing.
 *
 * Today's own copies: `c/importEngine` (text.js firstDayOf, weeks.js programDays and campFirstDay)
 * and Apex `WeekCalendar.firstDayOf`. `records/generate.ts` campDays is a fourth, whose answer
 * `setup-rules.test.ts` holds equal to this one's for every set of days.
 */

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** The days a camp runs when nothing says otherwise (PROG-1.3). */
export const MONDAY_TO_FRIDAY: readonly Weekday[] = WEEKDAYS.slice(0, 5);

const DAY_MS = 86_400_000;

/** Milliseconds at midnight UTC of a `2026-07-06` date. */
export function timeOf(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

/** The `2026-07-06` text of a time. */
export function dateOf(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** The date `days` after (or before) another. */
export function addDays(date: string, days: number): string {
  return dateOf(timeOf(date) + days * DAY_MS);
}

/** Monday 0 to Sunday 6. */
export function weekdayIndex(date: string): number {
  return (new Date(timeOf(date)).getUTCDay() + 6) % 7;
}

/** "Monday", whatever the user's language. */
export function weekdayOf(date: string): Weekday {
  return WEEKDAYS[weekdayIndex(date)] ?? "Monday";
}

/**
 * The days the programs run between them, Monday first; Monday to Friday when none runs any
 * (c/importEngine programDays, SeasonWeeks.programDays).
 */
export function programDays(
  programs: readonly { readonly days: readonly Weekday[] }[]
): readonly Weekday[] {
  const runs = new Set(programs.flatMap(({ days }) => days));
  return runs.size > 0
    ? WEEKDAYS.filter((day) => runs.has(day))
    : MONDAY_TO_FRIDAY;
}

/**
 * Where a week of these days starts, 0 Monday to 6 Sunday: the first day after the longest run of
 * days off, so Sunday to Thursday starts on Sunday; the earlier of two equal runs. Every day, or
 * none, or `allDays` when there is no run of days off to start after.
 */
export function firstDayOf(days: readonly Weekday[], allDays = 0): number {
  const on = WEEKDAYS.map((day) => days.includes(day));
  let best = -1;
  let longest = 0;
  for (let i = 0; i < 7; i++) {
    let gap = 0;
    while (gap < 7 && on[i] === true && on[(i + 6 - gap) % 7] === false) {
      gap++;
    }
    if (gap > longest) {
      best = i;
      longest = gap;
    }
  }
  return best < 0 ? allDays : best;
}

/**
 * The camp's first day of the week, 1 Monday to 7 Sunday: where Fill in weeks starts its weeks
 * (c/importEngine campFirstDay). A camp running every day starts on the season's first day.
 */
export function campFirstDay(
  programs: readonly { readonly days: readonly Weekday[] }[],
  seasonStart: string
): number {
  return firstDayOf(programDays(programs), weekdayIndex(seasonStart)) + 1;
}
