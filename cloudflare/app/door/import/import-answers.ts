/**
 * The answers a person gave to an import's questions, remembered for the camp (Apex ImportAnswers):
 * an answer already remembered the same stays as it is, a different one takes its place, and "Leave it
 * out for now" forgets it. Each comes with the event that says so.
 */
import type { CampInTab, KeptRow } from "../shared/camp.ts";
import type { Answered, ImportPlan } from "./import-plan.ts";
import {
  answerRow,
  bookOf,
  keptAnswer,
  keptEvent,
  newestFirst,
  nextId,
  stampOf,
  type Answer,
  type Event
} from "../learned/learned-book.ts";
import { eventAbout, inBin, live } from "../learned/learned-changes.ts";

/** The most kept of an answer (Answer__c), of a question's shape (Shape__c), and read at once. */
const MOST_ANSWER = 255;
const MOST_SHAPE = 64;
const MOST_READ = 5000;

/** What an import guessed is about one row, and is no answer to a question. */
const isAnswer = ({ guess }: Answer): boolean => guess === null;
export const rememberedIn = (camp: CampInTab): Answer[] =>
  live(camp.kept("learned")).filter(isAnswer);

/** ImportAnswers.forCamp: what a review asks nothing about again, newest first. */
export const answersFor = (camp: CampInTab): Record<string, unknown>[] =>
  newestFirst(rememberedIn(camp))
    .slice(0, MOST_READ)
    .map((one) => ({
      key: one.question,
      answer: one.answer,
      byYou: one.byYou,
      byName: one.byName,
      answeredOn: one.answeredOn,
      savedAt: one.savedAt,
      shape: one.shape,
      fromSuggestion: one.fromSuggestion,
      fromLearned: one.fromLearned
    }));

const shapeOf = ({ shape }: Answered): string | null => {
  const cut = (shape ?? "").trim() === "" ? null : shape;
  return cut === null ? null : cut.slice(0, MOST_SHAPE).toWellFormed();
};

/** The rows that make the camp remember what this import's person answered. */
export function answersKept(
  camp: CampInTab,
  plan: Pick<ImportPlan, "remember" | "forget" | "autoApplied">,
  clock: () => Date
): KeptRow[] {
  const book = bookOf(camp);
  const known = new Map(rememberedIn(camp).map((one) => [one.question, one]));
  // The last answer to a question is the one that holds.
  const wanted = new Map(plan.remember.map((one) => [one.question, one]));
  const answers: Answer[] = [];
  const events: Event[] = [];
  const say = (
    which: "answered" | "forgotten" | "auto",
    about: Answer,
    answerId: string | null
  ): void => {
    events.push(
      eventAbout(which, about, { book, clock }, { answerId }, events)
    );
  };

  for (const { question, answer } of plan.autoApplied) {
    say("auto", answerRow({ id: "none", question, answer }), null);
  }
  for (const question of new Set(plan.forget)) {
    const was = known.get(question);
    if (was !== undefined && !wanted.has(question)) {
      answers.push(inBin(was));
      say("forgotten", was, was.id);
    }
  }
  for (const [question, one] of wanted) {
    const answer = one.answer.slice(0, MOST_ANSWER).toWellFormed();
    const was = known.get(question);
    if (was?.answer === answer) {
      continue;
    }
    if (was !== undefined) {
      answers.push(inBin(was));
    }
    const fresh = answerRow({
      id: nextId("learned-", [...book.answers(), ...answers]),
      question,
      answer,
      shape: shapeOf(one),
      fromSuggestion: one.wasSuggested,
      ...stampOf(clock())
    });
    answers.push(fresh);
    say("answered", fresh, fresh.id);
  }
  return [...answers.map(keptAnswer), ...events.map(keptEvent)];
}
