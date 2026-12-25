/**
 * A season's own rules: what it starts with, and why a new one or a change is refused (WEEK-1.3,
 * WEEK-1.8). The sentences are today's, from three places that say them differently:
 * - the Start a new season box (campSetup.js labels `seasonNameMissing`, `firstDayMissing`,
 *   `lastDayMissing`, `firstDayBad`, `lastDayBad`), which stops the button before anything is sent;
 * - Salesforce's validation rule `Season__c.EndOnOrAfterStart`;
 * - Apex `SeasonNames`, which stops a name another season of the camp has.
 */
import { date } from "../records/shape.ts";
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
 * The refusals of a season as typed, in the order the box and then Salesforce give them. The box
 * says what is blank or not a date, and nothing is sent until none is left, so the server's two
 * come only after. `others`: the names the camp's other seasons have.
 */
export function seasonRefusals(
  typed: SeasonTyped,
  others: readonly string[],
  words: SetupWords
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
  const server: SeasonRefusal[] = [];
  // ISO dates compare correctly as text.
  if (typed.endDate < typed.startDate) {
    server.push({ field: "endDate", says: "Last day is before First day." });
  }
  if (nameTaken(typed.name, others)) {
    server.push({ field: "name", says: seasonNameTaken(typed.name, words) });
  }
  return server;
}
