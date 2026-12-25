/**
 * The camp's words as setup's sentences need them, from the core's `campWords` call (CORE-1.34 to
 * 1.37), and the terms a camp may give a word of its own.
 */
import type { SetupTerm, SetupWords } from "../setup/words.ts";
import type { RowOf } from "./setup.ts";

/** Every one there is: a term added to `SetupTerm` must be added here. */
const TERMS = Object.keys({
  Season: true,
  Week: true,
  Program: true,
  Division: true,
  Group: true,
  TimeBlock: true,
  Activity: true,
  FixedActivity: true,
  RecurringActivity: true,
  ElectiveSet: true,
  SpecialDay: true,
  Location: true,
  LocationType: true,
  RainPlan: true,
  StaffMember: true
} satisfies Record<SetupTerm, true>);

export interface CampWordsNow {
  readonly words: SetupWords;
  readonly isTerm: (term: string) => boolean;
}

export function setupWordsRequest(
  campWords: readonly RowOf<"campWords">[]
): string {
  return JSON.stringify({
    call: "campWords",
    words: campWords,
    terms: TERMS,
    all: true
  });
}

/** The core's answer to `setupWordsRequest`. */
export interface SetupWordsAnswer {
  readonly said: readonly {
    readonly term: string;
    readonly singular: string;
    readonly plural: string;
    readonly singularInSentence: string;
    readonly pluralInSentence: string;
  }[];
  readonly all: readonly { readonly term: string }[];
}

export function setupWordsIn({ said, all }: SetupWordsAnswer): CampWordsNow {
  const rows = new Map(said.map((row) => [row.term, row]));
  const row = (term: SetupTerm): SetupWordsAnswer["said"][number] => {
    const found = rows.get(term);
    if (found === undefined) {
      throw new Error(`the core said no word for ${term}`);
    }
    return found;
  };
  const terms = new Set(all.map(({ term }) => term));
  return {
    words: {
      s: (term) => row(term).singular,
      p: (term) => row(term).plural,
      sIn: (term) => row(term).singularInSentence,
      pIn: (term) => row(term).pluralInSentence
    },
    isTerm: (term) => terms.has(term)
  };
}
