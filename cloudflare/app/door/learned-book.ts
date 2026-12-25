/**
 * What the camp remembers, as this tab keeps it: every answer ever remembered (the ones forgotten
 * stay, in the bin, so Undo can bring them back as they were) and every event that happened to
 * them. Both are rows of the family's own kinds, so a change to several is kept all or none.
 *
 * An import that learns an answer adds a row of `ANSWERS` (`answerRow`); it never edits one: a
 * different answer replaces the record, as it does in Salesforce (repo ADR 0021, choice 9).
 */
import {
  date,
  id,
  oneOf,
  orNull,
  record,
  typed,
  yes,
  type Of
} from "../../../screens/records/shape.ts";
import type { CampInTab, KeptRow } from "./camp.ts";

export const ANSWERS = "learned";
export const EVENTS = "learnedEvents";

/** LearnedEvents: what can happen to what a camp remembers. */
export const WHAT = [
  "answered",
  "changed",
  "forgotten",
  "undone",
  "auto"
] as const;

const when = typed;
const who = {
  byYou: yes,
  /** Their first name; none for a former user. */
  byName: orNull(typed)
};

/** One ImportAnswer__c: a remembered answer, a forgotten pattern's marker, or a guess. */
export const answer = record({
  id,
  question: typed,
  answer: orNull(typed),
  shape: orNull(typed),
  fromSuggestion: yes,
  /** Changed on the learned screen, not answered in an import. */
  fromLearned: yes,
  /** "<record id>|<field>" of what an import guessed; none for an answer. */
  guess: orNull(typed),
  /** ISO time. */
  savedAt: when,
  /** The day it was saved, as the person reads it. */
  answeredOn: date,
  ...who,
  /** In the recycle bin: forgotten, and Undo can bring it back. */
  inBin: yes
});
export type Answer = Of<typeof answer>;

/** One LearnedEvent__c, never edited. */
export const event = record({
  id,
  what: oneOf(...WHAT),
  question: typed,
  answer: orNull(typed),
  shape: orNull(typed),
  fromSuggestion: yes,
  /** The remembered answer it made or acted on; none for a pattern's marker gone. */
  answerId: orNull(id),
  savedAt: when,
  answeredOn: date,
  ...who
});
export type Event = Of<typeof event>;

export type Stamp = Pick<Answer, "savedAt" | "answeredOn">;

/** When it happened, as saved and as a person reads the day (the reader's own, as Salesforce's fallback). */
export function stampOf(now: Date): Stamp {
  const two = (n: number): string => String(n).padStart(2, "0");
  return {
    savedAt: now.toISOString(),
    answeredOn: `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
  };
}

/** An answer with what an import that says no more has: as a person's own answer, saved at `stamp`. */
export const answerRow = (
  fields: Pick<Answer, "id" | "question"> & Partial<Answer>
): Answer => ({
  answer: null,
  shape: null,
  fromSuggestion: false,
  fromLearned: false,
  guess: null,
  savedAt: "2026-01-01T00:00:00.000Z",
  answeredOn: "2026-01-01",
  byYou: true,
  byName: null,
  inBin: false,
  ...fields
});

export const keptAnswer = (one: Answer): KeptRow => ({
  kind: ANSWERS,
  id: one.id,
  row: one
});
export const keptEvent = (one: Event): KeptRow => ({
  kind: EVENTS,
  id: one.id,
  row: one
});

/** Newest first: when it was saved, then the later id. */
export const newestFirst = <T extends Stamp & { readonly id: string }>(
  rows: readonly T[]
): T[] =>
  [...rows].sort(
    (a, b) =>
      (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0) ||
      (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
  );

/** The next id of a kind: after every one kept, so none is ever used twice. */
export function nextId(
  prefix: string,
  kept: readonly { id: string }[]
): string {
  const last = kept.reduce(
    (most, { id: one }) =>
      one.startsWith(prefix)
        ? Math.max(most, Number(one.slice(prefix.length)))
        : most,
    0
  );
  return `${prefix}${String(last + 1).padStart(8, "0")}`;
}

/** The camp's remembered answers and their events, read from the tab. */
export interface Book {
  readonly answers: () => Answer[];
  readonly events: () => Event[];
}
export const bookOf = (camp: CampInTab): Book => ({
  answers: () => camp.kept(ANSWERS, answer),
  events: () => camp.kept(EVENTS, event)
});
