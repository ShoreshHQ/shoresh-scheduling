/**
 * The camp's words as setup's sentences need them, from the core's `campWords` call (CORE-1.34 to
 * 1.37), and the terms a camp may give a word of its own.
 */
import { refused, type Answer } from "./failure.ts";
import type { RowOf } from "./setup.ts";
import { MOST_NAME, TOO_LONG } from "../setup/names.ts";
import type { SetupTerm, SetupWords } from "../setup/words.ts";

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
  SpecialEvent: true,
  Location: true,
  LocationType: true,
  RainPlan: true,
  StaffMember: true,
  Length: true
} satisfies Record<SetupTerm, true>);

export type CampWord = RowOf<"campWords">;

export interface CampWordsNow {
  readonly words: SetupWords;
  readonly isTerm: (term: string) => boolean;
  /**
   * The words sent as they are to be kept, tidied; one that is Shoresh's own word again is not
   * among them. Or why they can't be saved.
   */
  readonly asKept: (sent: readonly CampWord[]) => Answer<readonly CampWord[]>;
}

export function setupWordsRequest(campWords: readonly CampWord[]): string {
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
    readonly withArticle: string;
  }[];
  readonly all: readonly {
    readonly term: string;
    readonly modelSingular: string;
    readonly singular: string;
    readonly plural: string;
  }[];
}

/**
 * What the core is asked before camp words are saved. Each is sent with what it shows now: whether
 * the person saw that is known already, since a save of older setup is refused before this
 * (`setupChangedSince`).
 */
export function wordsSaveRequest(
  campWords: readonly CampWord[],
  { all }: SetupWordsAnswer,
  sent: readonly CampWord[]
): string {
  const shown = new Map(
    all.map(({ term, singular, plural }) => [term, `${singular} / ${plural}`])
  );
  return JSON.stringify({
    call: "campWordsSave",
    words: campWords,
    sent: sent.map((word) => ({ ...word, seen: shown.get(word.term) ?? "" }))
  });
}

/** The core's reply to `wordsSaveRequest`, read. */
function wordsAsKept(
  reply: Answer<unknown>,
  { all }: SetupWordsAnswer
): Answer<readonly CampWord[]> {
  if ("failure" in reply) {
    const { failure } = reply;
    if (failure.kind !== "refused" || failure.problem.says !== "bothWords") {
      return reply;
    }
    const term = failure.problem["term"] ?? "";
    const model = all.find((row) => row.term === term)?.modelSingular ?? term;
    // CampLabels.toRecord
    return refused("notAllowed", {
      kind: "campWords",
      id: term,
      words: `Give "${model}" both a singular and a plural word, or clear both.`
    });
  }
  const { added, changed } = reply.answer as {
    readonly added: readonly CampWord[];
    readonly changed: readonly CampWord[];
  };
  const kept = [...added, ...changed];
  const long = kept.find(
    ({ singular, plural }) =>
      Math.max(singular.length, plural.length) > MOST_NAME
  );
  return long === undefined
    ? { answer: kept }
    : refused("notAllowed", {
        kind: "campWords",
        id: long.term,
        words: TOO_LONG
      });
}

/** `ask` asks the core one request more, when words are to be saved. */
export function setupWordsIn(
  campWords: readonly CampWord[],
  answer: SetupWordsAnswer,
  ask: (request: string) => Answer<unknown>
): CampWordsNow {
  const rows = new Map(answer.said.map((row) => [row.term, row]));
  const row = (term: SetupTerm): SetupWordsAnswer["said"][number] => {
    const found = rows.get(term);
    if (found === undefined) {
      throw new Error(`the core said no word for ${term}`);
    }
    return found;
  };
  const terms = new Set(answer.all.map(({ term }) => term));
  return {
    words: {
      s: (term) => row(term).singular,
      p: (term) => row(term).plural,
      sIn: (term) => row(term).singularInSentence,
      pIn: (term) => row(term).pluralInSentence,
      aIn: (term) => row(term).withArticle
    },
    isTerm: (term) => terms.has(term),
    asKept: (sent) =>
      wordsAsKept(ask(wordsSaveRequest(campWords, answer, sent)), answer)
  };
}
