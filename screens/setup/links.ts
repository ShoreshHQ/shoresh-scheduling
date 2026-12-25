/**
 * What links one setup row to another: both must belong to the same season. Salesforce's triggers
 * refuse a link across seasons with one sentence for every kind (`SetupSeasons.otherSeason`), said
 * in the camp's words for what is linked and what it is linked to.
 */
import type { SetupTerm, SetupWords } from "./words.ts";

/** "This location belongs to a different season than the activity." */
export function otherSeason(
  words: SetupWords,
  target: SetupTerm,
  owner: SetupTerm
): string {
  return `This ${words.sIn(target)} belongs to a different ${words.sIn("Season")} than the ${words.sIn(owner)}.`;
}

/** Whether two seasons are the same; a link whose far end isn't known is not refused (the trigger skips it). */
export function sameSeason(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  return a == null || b == null || a === b;
}
