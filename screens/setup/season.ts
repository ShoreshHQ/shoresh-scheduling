/**
 * A season's own rules: what it starts with, and why a new one or a change is refused (WEEK-1.3,
 * WEEK-1.8). The sentences are today's, from three places that say them differently:
 * - the Start a new season box (campSetup.js labels `seasonNameMissing`, `firstDayMissing`,
 *   `lastDayMissing`, `firstDayBad`, `lastDayBad`), which stops the button before anything is sent;
 * - Salesforce's validation rule `Season__c.EndOnOrAfterStart`;
 * - Apex `SeasonNames`, which stops a name another season of the camp has.
 */
import { date } from "../records/shape.ts";
import { named, nameTooLong, REQUIRED_BLANK } from "./names.ts";
import type { SetupWords } from "./words.ts";

/** What a new season starts with besides what is typed (field metadata: both unticked). */
export const NEW_SEASON = {
  numberedDays: false,
  shrinkShortWeek: false
} as const;

export interface SeasonTyped {
  readonly name: string;
  readonly startDate: string;
  readonly endDate: string;
}

export interface SeasonRefusal {
  readonly field: "name" | "startDate" | "endDate";
  readonly says: string;
}

function isDate(value: string): boolean {
  try {
    date(value, "");
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether another season of the camp has the name: capitals and spaces at either end don't make a
 * name another one (SeasonNames keyOf: trimmed, lower case). Only the ends are looked at, unlike
 * the names setup flags (`looseName`), so "Summer  2026" is another name than "Summer 2026".
 */
export function nameTaken(name: string, others: readonly string[]): boolean {
  const key = name.trim().toLowerCase();
  return others.some((other) => other.trim().toLowerCase() === key);
}

/** SeasonNames: `There is already a season called "Summer 2026".` */
export function seasonNameTaken(name: string, words: SetupWords): string {
  return `There is already a ${words.sIn("Season")} called "${name.trim().slice(0, 80)}".`;
}

/**
 * What Salesforce says of a season being saved, the first thing it meets and nothing more, in its
 * own order (`ScreenSaves.refuseWhatCannotBeSaved`, then the write):
 * 1. a name another season of the camp has: said alone, before anything is written, and not
 *    named (`SeasonNames`);
 * 2. something required left blank (the name or either day);
 * 3. the last day before the first (validation rule `Season__c.EndOnOrAfterStart`).
 * 2 and 3 are said with the season's name (ScreenErrors.withName); a season already saved is named
 * by the name it has, so a refused rename takes `savedName`. `others`: the names the camp's other
 * seasons have.
 */
export function seasonSaveRefusal(
  typed: SeasonTyped,
  others: readonly string[],
  words: SetupWords,
  savedName?: string
): SeasonRefusal | null {
  if (typed.name.trim() !== "" && nameTaken(typed.name, others)) {
    return { field: "name", says: seasonNameTaken(typed.name, words) };
  }
  const says = (message: string): string =>
    named(savedName ?? typed.name, message);
  const tooLong = nameTooLong(typed.name, savedName);
  if (tooLong !== null) {
    return { field: "name", says: tooLong };
  }
  if (typed.name.trim() === "") {
    return { field: "name", says: says(REQUIRED_BLANK) };
  }
  if (typed.startDate === "") {
    return { field: "startDate", says: says(REQUIRED_BLANK) };
  }
  if (typed.endDate === "") {
    return { field: "endDate", says: says(REQUIRED_BLANK) };
  }
  // ISO dates compare correctly as text.
  return typed.endDate < typed.startDate
    ? { field: "endDate", says: says("Last day is before First day.") }
    : null;
}

/**
 * The refusals of a season as typed, in the order the box and then Salesforce give them. The box
 * says everything that is blank or not a date, and nothing is sent until none is left; only then
 * does Salesforce speak, and it says one thing (`seasonSaveRefusal`).
 */
export function seasonRefusals(
  typed: SeasonTyped,
  others: readonly string[],
  words: SetupWords,
  savedName?: string
): SeasonRefusal[] {
  const box: SeasonRefusal[] = [];
  if (typed.name.trim() === "") {
    box.push({ field: "name", says: `${words.s("Season")} name: needed.` });
  }
  if (typed.startDate === "") {
    box.push({ field: "startDate", says: "First day: needed." });
  } else if (!isDate(typed.startDate)) {
    box.push({ field: "startDate", says: "First day: not a date." });
  }
  if (typed.endDate === "") {
    box.push({ field: "endDate", says: "Last day: needed." });
  } else if (!isDate(typed.endDate)) {
    box.push({ field: "endDate", says: "Last day: not a date." });
  }
  if (box.length > 0) {
    return box;
  }
  const server = seasonSaveRefusal(typed, others, words, savedName);
  return server === null ? [] : [server];
}

/** What a screen adds to the sentence above, which an AI is not told but is given as a fix. */
export const BRING_IT_BACK = "Bring it back first.";

/**
 * Why nothing in an archived season can be changed (`ArchivedSeasons.refusal`, WEEK-1.10): every
 * insert, change or delete of a record in it is refused first, before any other check of its kind
 * that is made by a trigger, whoever makes it. A row that has a name is named by the name it has
 * saved (`savedName`; none for kinds named by a number, `UserModeWrites.nameOf`):
 * `"Pool": "Summer 2026" is archived, so it can't be changed.` A screen adds `BRING_IT_BACK`
 * (RowSavesTest.aRefusedRenameNamesTheRowByTheNameItHas). Two refusals are made before the write
 * and so before this one: an activity that is its own rain plan, and a season's name another
 * has (`ScreenSaves.refuseWhatCannotBeSaved`). The records do not say a season is archived yet, so
 * a caller that knows says it with the season's name.
 */
export function archivedRefusal(
  seasonName: string,
  savedName?: string
): string {
  const says = `"${seasonName}" is archived, so it can't be changed.`;
  return savedName === undefined ? says : named(savedName, says);
}
