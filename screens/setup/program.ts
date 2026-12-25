/**
 * A program's own rules: the days it runs (WEEK-1.1, PROG-1.2, PROG-1.3).
 */
import { named } from "./names.ts";
import {
  MONDAY_TO_FRIDAY,
  programDays,
  WEEKDAYS,
  type Weekday
} from "./weekdays.ts";

/**
 * A new program: on the days the camp's other programs run between them, Monday to Friday for the
 * first (PROG-1.3; campSetup.js readProgramDefaults). Days typed for one program never carry to
 * the next.
 */
export function newProgramDays(
  others: readonly { readonly days: readonly Weekday[] }[]
): readonly Weekday[] {
  return others.length > 0 ? programDays(others) : MONDAY_TO_FRIDAY;
}

/**
 * Where a new program sits: one more than how many there are (campSetup.js readProgramDefaults).
 * Another way a new row of any other kind is ordered is `nextSortOrder` (new-rows.ts).
 */
export function newProgramSortOrder(count: number): number {
  return count + 1;
}

/** PROG-1.2, Salesforce's validation rule `Program__c.AtLeastOneDay`. */
export const NO_DAY = "Choose at least one day it runs.";

/**
 * Why a program's days are refused, said with the program's name as every screen save says it
 * (ScreenErrors.withName; a program already saved is named by the name it has: `savedName`): none
 * is ticked. Camp Setup does not say it: the row waits for a
 * day (`columnKinds.js` `waitsForAdd`, word walk W4) instead, so only a program saved another way
 * (an import, an AI) meets this sentence.
 */
export function daysRefusal(
  days: readonly Weekday[],
  name = "",
  savedName?: string
): string | null {
  return WEEKDAYS.some((day) => days.includes(day))
    ? null
    : named(savedName ?? name, NO_DAY);
}

/** Whether the blank row's Add waits, with nothing said, for a day to be ticked. */
export function addWaitsForADay(days: readonly Weekday[]): boolean {
  return daysRefusal(days) !== null;
}
