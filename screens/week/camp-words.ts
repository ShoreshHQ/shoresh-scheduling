/**
 * The camp's words for Shoresh's terms, as a sentence needs them. The core knows them (its
 * `campWords` call, CORE-1.34 to 1.37); this asks and reads the answer.
 */
import type { CampWeek } from "../records/records.ts";

const TERMS = [
  "Activity",
  "Elective",
  "ElectiveSet",
  "FixedActivity",
  "Group",
  "RecurringActivity",
  "SpecialDay",
  "SpecialEvent",
  "TimeBlock",
  "Trip",
  "Week"
] as const;
export type Term = (typeof TERMS)[number];

export interface CampWords {
  /** On its own: "Fixed activity". */
  readonly one: (term: Term) => string;
  /** Inside a sentence: "fixed activity", or the camp's own word as it typed it. */
  readonly oneIn: (term: Term) => string;
  readonly manyIn: (term: Term) => string;
}

export function campWordsRequest(week: Pick<CampWeek, "campWords">): string {
  return JSON.stringify({
    call: "campWords",
    words: week.campWords,
    terms: TERMS
  });
}

/** The core's answer to `campWordsRequest`. */
export interface CampWordsAnswer {
  readonly said: readonly {
    readonly term: string;
    readonly singular: string;
    readonly singularInSentence: string;
    readonly pluralInSentence: string;
  }[];
}

export function campWordsIn({ said }: CampWordsAnswer): CampWords {
  const rows = new Map(said.map((row) => [row.term, row]));
  const row = (term: Term): CampWordsAnswer["said"][number] => {
    const found = rows.get(term);
    if (found === undefined) {
      throw new Error(`the core said no word for ${term}`);
    }
    return found;
  };
  return {
    one: (term) => row(term).singular,
    oneIn: (term) => row(term).singularInSentence,
    manyIn: (term) => row(term).pluralInSentence
  };
}
