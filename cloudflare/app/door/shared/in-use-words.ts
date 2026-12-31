/** How a refusal to delete says what still uses a row, and what to do first (Apex InUse). */
import type { Words } from "./words.ts";

const MOST_NAMES = 20;

export const quoted = (names: readonly string[]): string =>
  [
    ...names.slice(0, MOST_NAMES).map((name) => `"${name}"`),
    ...(names.length > MOST_NAMES ? ["and more"] : [])
  ].join(", ");

/** What is wrong and what to do first, several of each as one sentence. */
export interface Use {
  readonly part: string;
  readonly fix: string;
}
export const thatOrThose = (
  words: Words,
  term: string,
  names: readonly string[]
): string =>
  names.length === 1 ? `that ${words.sIn(term)}` : `those ${words.pIn(term)}`;
