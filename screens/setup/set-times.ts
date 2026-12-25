/**
 * Fixed and recurring activities: what a new one starts with, and why one is refused. Today's
 * copies: the validation rules `FixedActivity__c` and `RecurringActivity__c` (`LengthAtLeastOne`,
 * `TimeBlockRequired`, `AtLeastOneDay`), `AgentSetupNewRow.defaults`, and the table's wait for a day.
 *
 * The order of one save, as Salesforce meets it: the links first (`SetTimeItemTriggerHandler.check`,
 * a before-save trigger: a time block of another program, then a location of another season), then
 * the validation rules; `setTimeRefusals` gives them in that order. After the save, the clash check
 * (`SetTimeGuard`) runs over the whole season and refuses a change that makes fixed or recurring
 * activities clash: that rule is the core's (`feat/set-times`), so a save of these must ask it,
 * once the whole save is written (not row by row), and say what it answers.
 */
import { otherSeason, sameSeason } from "./links.ts";
import { named, nameTooLong } from "./names.ts";
import type { FixedActivity, RecurringActivity } from "./setup.ts";
import { WEEKDAYS } from "./weekdays.ts";
import type { SetupWords } from "./words.ts";

/** A new fixed or recurring activity is 1 time block long; a recurring one has no day ticked. */
export const NEW_SET_TIME_LENGTH = 1;

export const LENGTH_ONE = "Must be 1 or more.";
export const CHOOSE_START = "Choose when it starts.";
export const TICK_A_DAY = "Tick at least one day.";

export interface SetTimeRefusal {
  readonly field: "name" | "length" | "timeBlock" | "days" | "location";
  readonly says: string;
}

/** What an item's time block and location belong to, as its trigger reads them (null: not known). */
export interface SetTimeLinks {
  readonly kind: "FixedActivity" | "RecurringActivity";
  readonly program: string;
  readonly programSeason: string;
  readonly timeBlockProgram: string | null;
  readonly locationSeason: string | null;
  readonly words: SetupWords;
}

/**
 * Every rule a fixed or recurring activity breaks, in the order of its fields, said with its name
 * (or the name it has saved): first its links when `links` is given (a time block of another
 * program, then a location of another season: both are said), then the validation rules, whose
 * order Salesforce does not keep (these are in the order of the fields).
 */
export function setTimeRefusals(
  item: Pick<FixedActivity, "name" | "length" | "timeBlock"> &
    Partial<Pick<RecurringActivity, "days">>,
  savedName?: string,
  links?: SetTimeLinks
): SetTimeRefusal[] {
  const found: SetTimeRefusal[] = [];
  const add = (field: SetTimeRefusal["field"], says: string): void => {
    found.push({ field, says: named(savedName ?? item.name, says) });
  };
  const tooLong = nameTooLong(item.name, savedName);
  if (tooLong !== null) {
    return [{ field: "name", says: tooLong }];
  }
  if (links !== undefined) {
    const { words, kind } = links;
    if (
      links.timeBlockProgram !== null &&
      links.timeBlockProgram !== links.program
    ) {
      add(
        "timeBlock",
        `This ${words.sIn("TimeBlock")} belongs to a different ${words.sIn("Program")} than the ${words.sIn(kind)}.`
      );
    }
    if (!sameSeason(links.programSeason, links.locationSeason)) {
      add("location", otherSeason(words, "Location", kind));
    }
  }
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

/**
 * The last time block a fixed or recurring activity covers (`SetTimeItemTriggerHandler.lastBlockOf`):
 * its own, then `length` - 1 more, cut short at the end of the day; none when it has no time block.
 * A blank length counts as 1. `day`: its program's time blocks, in the day's order.
 */
export function lastBlockCovered(
  day: readonly string[],
  { timeBlock, length }: Pick<FixedActivity, "timeBlock" | "length">
): string | null {
  const first = timeBlock === null ? -1 : day.indexOf(timeBlock);
  const blocks = length ?? 1;
  return first < 0 || blocks < 1
    ? null
    : (day[Math.min(first + blocks, day.length) - 1] ?? null);
}
