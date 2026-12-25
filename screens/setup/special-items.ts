/**
 * Special days (`SpecialDay__c`), special events (`SpecialEvent__c`) and the days they are on
 * (`SpecialDate__c`): why a save or a delete is refused (ADR 0014). Today's copies:
 * `SpecialItemTriggerHandler`, `SpecialDateTriggerHandler`, `SpecialDates.refusal`, and the validation
 * rule `ExactlyOneItem`. A row that puts one on a day has no name, so its refusals are never named.
 */
import { sayWeekday } from "./day-words.ts";
import { named } from "./names.ts";
import { addDays, WEEKDAYS, weekdayOf, type Weekday } from "./weekdays.ts";
import type { SetupWords } from "./words.ts";

/** `ExactlyOneItem`. */
export const CHOOSE_WHAT =
  "Choose the special day or the special event to put on this day.";
const MOST_DAYS_NAMED = 20;

export type SpecialTerm = "SpecialDay" | "SpecialEvent";

interface NamedRow {
  readonly id: string;
  readonly name: string;
}
interface WeekRow extends NamedRow {
  readonly startDate: string;
  readonly endDate: string;
}
export interface OnDay {
  readonly week: string;
  readonly day: Weekday;
  readonly specialDay: string | null;
  readonly specialEvent: string | null;
}
/** What of a season these rules read. */
export interface SpecialSetup {
  readonly season: {
    readonly startDate: string;
    readonly numberedDays: boolean;
  };
  readonly programs: readonly { readonly days: readonly Weekday[] }[];
  readonly weeks: readonly WeekRow[];
  readonly specialDays: readonly NamedRow[];
  readonly specialDates: readonly (OnDay & { readonly id: string })[];
}

/** A name another of the same kind has in the season, capitals and the spaces at its ends aside. */
export function specialItemRefusal(
  term: SpecialTerm,
  name: string,
  others: readonly string[],
  words: SetupWords,
  savedName?: string
): string | null {
  const key = (one: string): string => one.trim().toLowerCase();
  return others.some((other) => key(other) === key(name))
    ? named(
        savedName ?? name,
        `There is already a ${words.sIn(term)} called "${name}" in this ${words.sIn("Season")}.`
      )
    : null;
}

/** The date in the week with this weekday, or null when the week has none (`SpecialDates.dateOf`). */
export function dateOn(
  { startDate, endDate }: Pick<WeekRow, "startDate" | "endDate">,
  day: Weekday
): string | null {
  for (let date = startDate; date <= endDate; date = addDays(date, 1)) {
    if (weekdayOf(date) === day) {
      return date;
    }
  }
  return null;
}

/** The week's dates a special day takes the place of, each with it, in order (`WeekSpecials`). */
export const replacedIn = (
  week: Pick<WeekRow, "id" | "startDate" | "endDate">,
  specialDates: readonly OnDay[]
): { readonly date: string; readonly specialDay: string }[] =>
  specialDates
    .flatMap(({ week: its, day, specialDay }) => {
      const date = its === week.id ? dateOn(week, day) : null;
      return date === null || specialDay === null ? [] : [{ date, specialDay }];
    })
    .sort((a, b) => (a.date < b.date ? -1 : 1));

/** "Week 2 · Tuesday" (`SpecialDates.onDay`). */
const onDay = (setup: SpecialSetup, { week, day }: OnDay): string =>
  `${setup.weeks.find(({ id }) => id === week)?.name ?? ""} · ${sayWeekday(setup, day)}`;

/** Why one can't be put there: the week lacks the day, or the day has a special day, or it is on it. */
export function specialDateRefusal(
  row: OnDay & { readonly id: string },
  setup: SpecialSetup,
  words: SetupWords
): string | null {
  const week = setup.weeks.find(({ id }) => id === row.week);
  if (week !== undefined && dateOn(week, row.day) === null) {
    return `"${week.name}" has no ${sayWeekday(setup, row.day)}.`;
  }
  if ((row.specialDay === null) === (row.specialEvent === null)) {
    return CHOOSE_WHAT;
  }
  const there = setup.specialDates.filter(
    ({ id, week: its, day }) =>
      id !== row.id && its === row.week && day === row.day
  );
  if (row.specialEvent !== null) {
    return there.some(({ specialEvent }) => specialEvent === row.specialEvent)
      ? `This ${words.sIn("SpecialEvent")} is already on ${onDay(setup, row)}.`
      : null;
  }
  const other = there.find(({ specialDay }) => specialDay !== null);
  const name = setup.specialDays.find(
    ({ id }) => id === other?.specialDay
  )?.name;
  return name === undefined
    ? null
    : `${onDay(setup, row)} already has the ${words.sIn("SpecialDay")} "${name}". Take it off first, or choose another day.`;
}

/** The days, in the order camp has them: by week, then Monday first. */
export function inDayOrder<T extends OnDay & { readonly id: string }>(
  rows: readonly T[],
  weeks: readonly WeekRow[]
): T[] {
  const key = ({ week, day, id }: T): string => {
    const its = weeks.find((one) => one.id === week);
    return JSON.stringify([
      its?.startDate,
      its?.name,
      week,
      WEEKDAYS.indexOf(day),
      id
    ]);
  };
  return rows
    .map((row) => ({ row, key: key(row) }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(({ row }) => row);
}

/** Why one that is on a day can't be deleted, naming the days; null when it is on none. */
export function specialItemInUse(
  term: SpecialTerm,
  id: string,
  setup: SpecialSetup,
  words: SetupWords
): string | null {
  const days = inDayOrder(
    setup.specialDates.filter(
      ({ specialDay, specialEvent }) =>
        (term === "SpecialDay" ? specialDay : specialEvent) === id
    ),
    setup.weeks
  );
  if (days.length === 0) {
    return null;
  }
  const said = [
    ...days.slice(0, MOST_DAYS_NAMED).map((row) => onDay(setup, row)),
    ...(days.length > MOST_DAYS_NAMED ? ["more"] : [])
  ];
  const last = said.pop() ?? "";
  const list = said.length === 0 ? last : `${said.join(", ")} and ${last}`;
  return `This ${words.sIn(term)} can't be deleted yet: it is on ${list}. First take it off ${days.length === 1 ? "that day" : "those days"}, then delete it.`;
}
