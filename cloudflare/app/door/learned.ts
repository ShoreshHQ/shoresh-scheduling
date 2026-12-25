/** What Shoresh learned: the remembered answers, their history, and guesses said to be right. */
import { list, record, typed } from "../../../screens/records/shape.ts";
import { refusalFromServer } from "./errors.ts";
import type { Door } from "./calls.ts";
import type { Family } from "./door.ts";
import type { Here } from "./here.ts";
import {
  bookOf,
  newestFirst,
  type Answer,
  type Event
} from "./learned-book.ts";
import {
  change,
  CANNOT,
  eventAbout,
  forget,
  inBin,
  forgetPattern,
  restore,
  undoChange,
  type Changes
} from "./learned-changes.ts";
import { answered, askerOf, namesOf, part } from "./learned-core.ts";
import {
  aboutOf,
  forgottenBy,
  inSetupOrder,
  isGuess,
  mayLookAt,
  PREFIX,
  questionOf,
  standingOf
} from "./learned-guesses.ts";
import { keptAnswer, keptEvent } from "./learned-book.ts";
import { fullSetup } from "./setup-rows.ts";
import { CAMP } from "./translate.ts";

/** LearnedGuesses.MAX_ROWS and LearnedEvents.forCamp's limit. */
const MOST = 5000;

/** An answer as the screen reads it (LearnedAnswers.Learned). */
const learnedOf = (one: Answer): Record<string, unknown> => ({
  id: one.id,
  question: one.question,
  answer: one.answer,
  byYou: one.byYou,
  byName: one.byName,
  answeredOn: one.answeredOn,
  savedAt: one.savedAt,
  shape: one.shape,
  fromSuggestion: one.fromSuggestion,
  fromLearned: one.fromLearned
});

/** An event as the screen reads it (LearnedEvents.Event). */
const eventOf = (one: Event): Record<string, unknown> => ({ ...one });

const isThisCamp = (campId: unknown): boolean => campId === CAMP;

export const learned = (
  { camp }: Here,
  clock: () => Date = () => new Date()
): Family => {
  const book = bookOf(camp);
  const ask = askerOf(camp);
  const deps: Changes = { camp, book, ask, clock };

  /** One change at a time: each reads what is kept, asks the core, and keeps. */
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T> | T): Promise<T> => {
    const mine = last.then(work);
    last = mine.catch(() => undefined);
    return mine;
  };

  /**
   * Whether one of a pair of similar names is the camp's, which the season open on the screen says
   * (MEMO-4.4): the core's screen offers that pair two answers, not three.
   */
  const namesIn =
    (seasonOpen: boolean) =>
    async (row: Answer): Promise<"neither" | "oneIsCamps"> => {
      if (!seasonOpen || !row.question.startsWith("similar|")) {
        return "neither";
      }
      const described = await answered(
        ask,
        "learnedDescribe",
        {
          question: row.question,
          answer: row.answer ?? "",
          terms: [],
          setup: namesOf(fullSetup(await camp.setup(), camp))
        },
        record({
          group: typed,
          name: typed,
          answer: typed,
          choices: list(record({ value: typed, label: typed }), 100),
          forgotten: typed
        })
      );
      return "answer" in described && described.answer.choices.length === 2
        ? "oneIsCamps"
        : "neither";
    };

  /**
   * Every save of setup keeps, in its own step, the forgetting of the guesses it changed the field
   * of (learned-guesses.ts): no setup save can miss it, and a read writes nothing.
   */
  camp.alongSetup("learned", (save) => {
    const forgotten = forgottenBy(save, book.answers());
    const events: Event[] = [];
    for (const row of forgotten) {
      events.push(
        eventAbout("forgotten", row, deps, { answerId: row.id }, events)
      );
    }
    return [
      ...forgotten.map((row) => keptAnswer(inBin(row))),
      ...events.map(keptEvent)
    ];
  });

  /** What the camp remembers, newest first: its answers, and what was guessed about records still there. */
  async function remembered(): Promise<Answer[]> {
    const all = book.answers().filter(({ inBin: gone }) => !gone);
    // A guess kept before guesses named their record is about nothing Shoresh can find now.
    const answers = all.filter(
      (one) => !isGuess(one) && !one.question.startsWith(PREFIX)
    );
    if (!all.some(isGuess)) {
      return newestFirst(answers).slice(0, MOST);
    }
    const setup = await camp.setup();
    const guesses = await Promise.all(
      standingOf(setup, all).map(async ({ row, record }) => ({
        ...row,
        question: await questionOf(
          setup.season.id,
          record,
          aboutOf(row).field,
          (value) => part(ask, value)
        )
      }))
    );
    return newestFirst([...answers, ...guesses]).slice(0, MOST);
  }

  const answers: Door = {
    "LearnedController.getLearned": ({ campId }) =>
      isThisCamp(campId)
        ? remembered().then((rows) => rows.map(learnedOf))
        : Promise.resolve([]),
    "LearnedController.getLearnedHistory": ({ campId }) =>
      Promise.resolve(
        isThisCamp(campId)
          ? newestFirst(book.events()).slice(0, MOST).map(eventOf)
          : []
      ),
    "LearnedController.changeLearned": ({ campId, answerId, answer }) =>
      inTurn(() => change(deps, campId, answerId, answer, namesIn(false))),
    "LearnedController.changeLearnedIn": ({ seasonId, answerId, answer }) =>
      inTurn(async () => {
        const { season } = await camp.setup();
        if (seasonId !== season.id) {
          throw refusalFromServer(CANNOT);
        }
        return change(deps, CAMP, answerId, answer, namesIn(true));
      }),
    "SetupGuessesController.confirmGuess": ({ recordId, field }) =>
      inTurn(async () => {
        mayLookAt(await camp.setup(), recordId, field);
        const guess = `${String(recordId)}|${String(field)}`;
        const row = book
          .answers()
          .find((one) => !one.inBin && one.guess === guess);
        if (row !== undefined) {
          camp.keep([
            keptAnswer(inBin(row)),
            keptEvent(eventAbout("forgotten", row, deps))
          ]);
        }
        return null;
      }),
    "LearnedController.forgetLearned": ({ campId, answerId }) =>
      inTurn(() => forget(deps, campId, answerId)),
    "LearnedController.restoreLearned": ({ campId, answerId }) =>
      inTurn(() => restore(deps, campId, answerId)),
    "LearnedController.undoChangeLearned": ({ campId, newId, oldId }) =>
      inTurn(() => undoChange(deps, campId, newId, oldId)),
    "LearnedController.forgetLearnedPattern": ({
      campId,
      template,
      antecedent
    }) => inTurn(() => forgetPattern(deps, campId, template, antecedent))
  };
  return {
    answers,
    parts: {
      seasonSetup: (setup) => ({
        guesses: inSetupOrder(setup, standingOf(setup, book.answers()))
      })
    }
  };
};
