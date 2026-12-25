/**
 * Locations (`Location__c`) and their types: what a new one starts with, and why one is refused.
 * Today's copies: `c/newRows` (held to NewRowExamples.json), the validation rule
 * `GroupsThatFitAtLeastOne`, `LocationTypeTriggerHandler` and `LocationTriggerHandler`. A location's
 * type is the `area` of the records.
 */
import { otherSeason, sameSeason } from "./links.ts";
import { named, nameTooLong } from "./names.ts";
import type { SetupWords } from "./words.ts";

/**
 * The order of a location's save, as Salesforce meets it: the type's season (`locationTypeSeasonRefusal`,
 * a before-save trigger), then the groups that fit (`groupsThatFitRefusal`, a validation rule).
 * A location type's own name is a separate record (`locationTypeRefusal`).
 */

/** A new location fits one group (Greg, 2026-10-16). */
export const NEW_GROUPS_THAT_FIT = 1;

/**
 * Why a location's groups that fit is refused (`GroupsThatFitAtLeastOne`: blank or under 1), said
 * with the location's name, or the name it has saved (`savedName`).
 */
export function groupsThatFitRefusal(
  name: string,
  groupsThatFit: number | null,
  savedName?: string
): string | null {
  return groupsThatFit === null || groupsThatFit < 1
    ? named(savedName ?? name, "Must be 1 or more.")
    : null;
}

/**
 * Why a location type's name is refused: another type of the season has it, capitals and spaces at
 * the ends aside (`LocationTypeTriggerHandler.keyOf`). The sentence holds the name typed; a type
 * already saved is also named by the name it has (`savedName`), so a refused rename says which.
 * `others`: the season's other types.
 */
export function locationTypeRefusal(
  name: string,
  others: readonly string[],
  words: SetupWords,
  savedName?: string
): string | null {
  const tooLong = nameTooLong(name, savedName);
  if (tooLong !== null) {
    return tooLong;
  }
  const key = name.trim().toLowerCase();
  return others.some((other) => other.trim().toLowerCase() === key)
    ? named(
        savedName ?? name,
        `There is already a ${words.sIn("LocationType")} called "${name}" in this ${words.sIn("Season")}.`
      )
    : null;
}

/** A location whose type belongs to another season (`LocationTriggerHandler.beforeSave`). */
export function locationTypeSeasonRefusal(
  name: string,
  locationSeason: string,
  typeSeason: string | null,
  words: SetupWords,
  savedName?: string
): string | null {
  return sameSeason(locationSeason, typeSeason)
    ? null
    : named(savedName ?? name, otherSeason(words, "LocationType", "Location"));
}
