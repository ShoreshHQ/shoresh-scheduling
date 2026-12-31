/**
 * Changing what the camp remembers (LearnedAnswers, LearnedUndo): change, forget, bring back, and
 * forget a pattern. Each is read from the tab, decided, and kept in one step, with the event that
 * says what happened, so a refusal or a tab that keeps nothing leaves it all as it was. What may be
 * answered, and a forgotten pattern's marker, are the core's (`learnedAllows`, `forgetPattern`).
 */
import { record, typed, yes } from "../../../../screens/records/shape.ts";
import { refusalFromServer } from "../shared/errors.ts";
import {
  answerRow,
  keptAnswer,
  keptEvent,
  nextId,
  stampOf,
  type Answer,
  type Book,
  type Event
} from "./learned-book.ts";
import { answered, type Ask } from "../shared/learned-core.ts";
import type { CampInTab } from "../shared/camp.ts";
import { CAMP } from "../shared/translate.ts";

/** What the screen is told when the answer isn't one of the question's choices. */
export const CANNOT = "That answer can't be given to this question.";
const NOT_A_PATTERN = "That isn't a pattern Shoresh knows.";
/** The most an event keeps of an answer (LearnedEvents.of). */
const ANSWER_ROOM = 255;
const PATTERN = "pattern|";

export interface Changes {
  readonly camp: CampInTab;
  readonly book: Book;
  readonly ask: Ask;
  readonly clock: () => Date;
}

type Which = "answered" | "changed" | "forgotten" | "undone" | "auto";

/** LearnedEvents.of: an event about an answer, made now; `already` are events made for this same change. */
export function eventAbout(
  which: Which,
  about: Answer,
  { book, clock }: Pick<Changes, "book" | "clock">,
  keep: { readonly answerId: string | null } = { answerId: about.id },
  already: readonly Event[] = []
): Event {
  return {
    id: nextId("event-", [...book.events(), ...already]),
    what: which,
    question: about.question,
    answer: about.answer === null ? null : about.answer.slice(0, ANSWER_ROOM),
    shape: about.shape,
    fromSuggestion: about.fromSuggestion,
    answerId: keep.answerId,
    ...stampOf(clock()),
    byYou: true,
    byName: null
  };
}

export const live = (rows: readonly Answer[]): Answer[] =>
  rows.filter(({ inBin }) => !inBin);

/** The camp's answer remembered now: another camp's is none. */
const rememberedNow = (
  { book }: Pick<Changes, "book">,
  campId: unknown,
  answerId: unknown
): Answer | undefined =>
  campId === CAMP
    ? live(book.answers()).find(({ id }) => id === answerId)
    : undefined;

/** This camp's answer in the recycle bin. */
const binned = (
  { book }: Pick<Changes, "book">,
  campId: unknown,
  answerId: unknown
): Answer | undefined =>
  campId === CAMP
    ? book.answers().find(({ id, inBin }) => inBin && id === answerId)
    : undefined;

export const inBin = (one: Answer): Answer => ({ ...one, inBin: true });
const asking = (one: Answer, { book }: Pick<Changes, "book">): Answer[] =>
  live(book.answers()).filter(({ question }) => question === one.question);

/**
 * One answer changed to another of its choices: a new record for the same question, so it says who
 * changed it and when, and the old one in the bin for Undo. The new one's id, or null when the answer
 * is no longer there.
 */
export async function change(
  deps: Changes,
  campId: unknown,
  answerId: unknown,
  answer: unknown,
  names: (row: Answer) => Promise<"neither" | "oneIsCamps">
): Promise<string | null> {
  const row = rememberedNow(deps, campId, answerId);
  if (row === undefined) {
    return null;
  }
  const allowed = await answered(
    deps.ask,
    "learnedAllows",
    {
      question: row.question,
      current: row.answer,
      answer: typeof answer === "string" ? answer : null,
      names: await names(row)
    },
    record({ allowed: yes })
  );
  if ("says" in allowed || !allowed.answer.allowed) {
    throw refusalFromServer(CANNOT);
  }
  // Decided with what is kept now: nothing was waited for since it was read.
  const now = rememberedNow(deps, campId, answerId);
  if (now === undefined || typeof answer !== "string") {
    return null;
  }
  const replaced: Answer = answerRow({
    id: nextId("learned-", deps.book.answers()),
    question: now.question,
    answer,
    // The question's shape stays; an answer picked here was picked without a suggestion.
    shape: now.shape,
    fromSuggestion: false,
    fromLearned: true,
    ...stampOf(deps.clock())
  });
  deps.camp.keep([
    keptAnswer(inBin(now)),
    keptAnswer(replaced),
    keptEvent(eventAbout("changed", replaced, deps))
  ]);
  return replaced.id;
}

/** Forgets one answer: the next import asks again. False when it was already gone. */
export function forget(
  deps: Changes,
  campId: unknown,
  answerId: unknown
): boolean {
  const row = rememberedNow(deps, campId, answerId);
  if (row === undefined) {
    return false;
  }
  // A forgotten pattern's marker deleted is the Undo of Forget pattern, and is kept as that.
  const event = row.question.startsWith(PATTERN)
    ? eventAbout("undone", row, deps, { answerId: null })
    : eventAbout("forgotten", row, deps);
  deps.camp.keep([keptAnswer(inBin(row)), keptEvent(event)]);
  return true;
}

/** Undo of a Forget: false when it can't come back, never over a newer answer to its question. */
export function restore(
  deps: Changes,
  campId: unknown,
  answerId: unknown
): boolean {
  const old = binned(deps, campId, answerId);
  if (old === undefined || asking(old, deps).length > 0) {
    return false;
  }
  deps.camp.keep([
    keptAnswer({ ...old, inBin: false }),
    keptEvent(eventAbout("undone", old, deps))
  ]);
  return true;
}

/**
 * Undo of a Change: the new record forgotten and the old one back. False, with nothing changed,
 * when either is not as the Change left it.
 */
export function undoChange(
  deps: Changes,
  campId: unknown,
  newId: unknown,
  oldId: unknown
): boolean {
  const old = binned(deps, campId, oldId);
  const current = rememberedNow(deps, campId, newId);
  if (old === undefined || current === undefined) {
    return false;
  }
  // The new one is out of the way: anything else holding the question keeps it.
  if (asking(old, deps).some(({ id }) => id !== current.id)) {
    return false;
  }
  deps.camp.keep([
    keptAnswer(inBin(current)),
    keptAnswer({ ...old, inBin: false }),
    keptEvent(eventAbout("undone", old, deps))
  ]);
  return true;
}

/**
 * Forgets a pattern: a marker for the camp, after which the answers saved until now no longer count
 * toward it. A marker from an earlier Forget is replaced (it stays in the bin). The new marker's id,
 * then the one it replaced.
 */
export async function forgetPattern(
  deps: Changes,
  campId: unknown,
  template: unknown,
  antecedent: unknown
): Promise<string[]> {
  const marked = await answered(
    deps.ask,
    "forgetPattern",
    { template, antecedent },
    record({ question: typed })
  );
  if ("says" in marked) {
    throw refusalFromServer(NOT_A_PATTERN);
  }
  if (campId !== CAMP) {
    throw refusalFromServer("That didn't work, and nothing was changed.");
  }
  const { question } = marked.answer;
  const before = asking({ question } as Answer, deps)[0];
  const marker: Answer = answerRow({
    id: nextId("learned-", deps.book.answers()),
    question,
    answer: "forgotten",
    ...stampOf(deps.clock())
  });
  deps.camp.keep([
    ...(before === undefined ? [] : [keptAnswer(inBin(before))]),
    keptAnswer(marker),
    keptEvent(eventAbout("forgotten", marker, deps))
  ]);
  return before === undefined ? [marker.id] : [marker.id, before.id];
}
