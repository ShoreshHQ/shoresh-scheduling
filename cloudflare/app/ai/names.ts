/**
 * How a name an AI gives finds what it names (API-1.25; Apex FoundByName and AgentWeeks.namesSaid, held to
 * the same examples, RuleExamples.json).
 */
import { fold } from "../door/choices/choices-merge.ts";
import { Refused } from "./refused.ts";

/** The rows spelled exactly so; with none, those that read the same; a blank name finds none. */
export function foundByName<T>(
  rows: readonly T[],
  asked: string,
  nameOf: (row: T) => string
): readonly T[] {
  if (asked.trim() === "") {
    return [];
  }
  const exact = rows.filter((row) => nameOf(row) === asked);
  const folded = fold(asked);
  return exact.length > 0 || folded === ""
    ? exact
    : rows.filter((row) => fold(nameOf(row)) === folded);
}

/** What two or more found for one name are asked about; `things`: what they are, in the camp's word. */
export function sameNameSaid(names: readonly string[], things: string): string {
  const quoted = names.map((name) => `"${name}"`);
  const last = quoted.at(-1) ?? "";
  const unsure = ", so Shoresh can't tell which you mean. Nothing was changed.";
  return new Set(quoted).size === 1
    ? `There are ${String(quoted.length)} ${things} called ${last}${unsure}`
    : `${quoted.slice(0, -1).join(", ")} and ${last}${quoted.length === 2 ? " are both " : " are all "}${things} with that name${unsure}`;
}

/** What is there to name, said after a name that finds nothing. */
const namesSaid = (things: string, names: readonly string[]): string =>
  names.length === 0
    ? `There are no ${things} yet.`
    : `The ${things}: ${[...new Set(names)].join(", ")}.`;

/** What is looked for, in the camp's words. */
export interface Sought {
  readonly one: string;
  readonly things: string;
  /** Where it was looked for, after its name: " on that day". */
  readonly where?: string;
  /** What there is instead, when that isn't just every name. */
  readonly there?: string;
}

/** A name that finds nothing, said one way (API-1.182). */
export const notNamed = (
  asked: string,
  names: readonly string[],
  { one, things, where = "", there = namesSaid(things, names) }: Sought
): Refused =>
  new Refused(
    `There is no ${one} called "${asked.slice(0, 80)}"${where}. ${there}`
  );

/** The one row a name finds; two or more are asked about, never one picked. */
export function oneNamed<T>(
  rows: readonly T[],
  asked: string,
  nameOf: (row: T) => string,
  sought: Sought
): T {
  const [found, ...more] = foundByName(rows, asked, nameOf);
  if (found === undefined) {
    throw notNamed(asked, rows.map(nameOf), sought);
  }
  if (more.length > 0) {
    throw new Refused(
      sameNameSaid([found, ...more].map(nameOf), sought.things)
    );
  }
  return found;
}
