/**
 * What is off in one week (`WeekException__c`): exactly one of a group (away), an activity, a
 * location, a fixed or a recurring activity. Today's copies: the validation rule `ExactlyOneTarget`
 * and `WeekExceptionTriggerHandler`. A row is named by a number, so its refusals are never named.
 */
import { otherSeason, sameSeason } from "./links.ts";
import type { WeekException } from "./setup.ts";
import type { SetupTerm, SetupWords } from "./words.ts";

/** `ExactlyOneTarget`. */
export const CHOOSE_ONE = "Choose what does not run this week.";

const TARGETS = [
  ["group", "Group"],
  ["activity", "Activity"],
  ["location", "Location"],
  ["fixedActivity", "FixedActivity"],
  ["recurringActivity", "RecurringActivity"]
] as const satisfies readonly (readonly [keyof WeekException, SetupTerm])[];

/**
 * Why a row is refused, as Salesforce meets it: first each target of another season than the week's
 * (the trigger, one sentence per target, the first said), then the validation rule.
 * `seasons.target`: the season of each target the row names, by field.
 */
export function weekExceptionRefusal(
  row: Omit<WeekException, "id">,
  weekSeason: string | null,
  targetSeason: (field: keyof WeekException) => string | null,
  words: SetupWords
): string | null {
  for (const [field, term] of TARGETS) {
    if (row[field] !== null && !sameSeason(weekSeason, targetSeason(field))) {
      return otherSeason(words, term, "Week");
    }
  }
  const named = TARGETS.filter(([field]) => row[field] !== null).length;
  return named === 1 ? null : CHOOSE_ONE;
}

/** A group away this week: the rows that name a group (`StartFrom.groupsAway`). */
export function groupsAway(
  rows: readonly (WeekException & { readonly week: string })[]
): { readonly week: string; readonly group: string }[] {
  return rows.flatMap(({ week, group }) =>
    group === null ? [] : [{ week, group }]
  );
}

/** A mark: what is off, and the week it is off in. */
export type Mark = Omit<WeekException, "id"> & { readonly week: string };

/** The one thing a mark names: the first of its targets, in the order a row holds them (`targetOf`). */
function targetOf(mark: Omit<WeekException, "id">): string | null {
  for (const [field] of TARGETS) {
    const id = mark[field];
    if (id !== null) {
      return id;
    }
  }
  return null;
}

/**
 * The marks a save adds: a target already marked in that week is dropped, whether the mark is saved
 * or comes earlier in the same save (one mark per target and week, `WeekExceptions.newMarks`);
 * said nowhere, as today. A row naming no target counts as one thing too, so a second is dropped
 * (the first is refused by `weekExceptionRefusal`).
 */
export function marksToAdd(
  existing: readonly Mark[],
  toAdd: readonly Mark[]
): Mark[] {
  const taken = new Set(
    existing.map((mark) => `${mark.week}|${String(targetOf(mark))}`)
  );
  return toAdd.filter((mark) => {
    const key = `${mark.week}|${String(targetOf(mark))}`;
    if (taken.has(key)) {
      return false;
    }
    taken.add(key);
    return true;
  });
}
