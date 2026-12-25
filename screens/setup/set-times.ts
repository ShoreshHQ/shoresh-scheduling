/**
 * Fixed and recurring activities: what a new one starts with, and why one is refused. Today's
 * copies: the validation rules `FixedActivity__c` and `RecurringActivity__c` (`LengthAtLeastOne`,
 * `TimeBlockRequired`, `AtLeastOneDay`), `AgentSetupNewRow.defaults`, and the table's wait for a day.
 * `setupKinds` does not hold their length, time block or days yet (the fields are on the types in
 * `setup.ts`); when it does, these rules need nothing more.
 */
import { named } from "./names.ts";
import type { FixedActivity, RecurringActivity } from "./setup.ts";
import { WEEKDAYS } from "./weekdays.ts";

/** A new fixed or recurring activity is 1 time block long; a recurring one has no day ticked. */
export const NEW_SET_TIME_LENGTH = 1;

export const LENGTH_ONE = "Must be 1 or more.";
export const CHOOSE_START = "Choose when it starts.";
export const TICK_A_DAY = "Tick at least one day.";

export interface SetTimeRefusal {
  readonly field: "length" | "timeBlock" | "days";
  readonly says: string;
}

/**
 * Every rule a fixed or recurring activity breaks, in the order of its fields, said with its name
 * (or the name it has saved). Salesforce shows one of them, in no order a camp can rely on.
 */
export function setTimeRefusals(
  item: Pick<FixedActivity, "name" | "length" | "timeBlock"> &
    Partial<Pick<RecurringActivity, "days">>,
  savedName?: string
): SetTimeRefusal[] {
  const found: SetTimeRefusal[] = [];
  const add = (field: SetTimeRefusal["field"], says: string): void => {
    found.push({ field, says: named(savedName ?? item.name, says) });
  };
  if (item.length === null || item.length < 1) {
    add("length", LENGTH_ONE);
  }
  if (item.timeBlock === null) {
    add("timeBlock", CHOOSE_START);
  }
  if (
    item.days !== undefined &&
    !WEEKDAYS.some((day) => item.days?.includes(day))
  ) {
    add("days", TICK_A_DAY);
  }
  return found;
}

/**
 * Whether a recurring activity's blank row waits for a day, saying nothing, instead of refusing with
 * "Tick at least one day." (word walk W4; the days column's `needsADay`).
 */
export function recurringWaitsForADay(days: readonly string[]): boolean {
  return !WEEKDAYS.some((day) => days.includes(day));
}
