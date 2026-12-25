/**
 * A whole camp kept in the visitor's own browser, in the tab: its setup, and each week of it, from one
 * place. The rules of a setup save are the same as in the camp's own tables (`setup-store.ts`), and a
 * week's as in `in-browser.ts`. Both save in one line, one at a time: neither is made over the other.
 */
import { replacedIn } from "../setup/special-items.ts";
import { refused, type Answer } from "./failure.ts";
import {
  weekRecords,
  type AskCore,
  type FoundWeek,
  type LookFor,
  type WhichWeek
} from "./in-browser.ts";
import { oneAtATime, type InTurn } from "./one-at-a-time.ts";
import { setupKinds, type CampRecords, type CampWeek } from "./records.ts";
import {
  setupChange,
  setupToRead,
  usesToRead,
  weekToStart,
  type CampSetup,
  type SeasonSetup
} from "./setup.ts";
import { InMemory, type Keeping } from "./setup-in-memory.ts";
import { campWordsSent } from "./setup-plan.ts";
import { printOf, SetupStore } from "./setup-store.ts";
import {
  setupWordsIn,
  setupWordsRequest,
  wordsSaveRequest,
  type CampWord,
  type CampWordsNow,
  type SetupWordsAnswer
} from "./setup-words.ts";
import { readAs, type Shape } from "./shape.ts";

/** What a program's week needs of each kind of row (`setupKinds`): the rest of it stays behind. */
function rowsForWeek(setup: SeasonSetup, week: string): object {
  return Object.fromEntries(
    Object.entries(setupKinds).map(([kind, { fields }]) => {
      const rows: readonly object[] =
        kind === "weekExceptions"
          ? setup.weekExceptions.filter((mark) => mark.week === week)
          : setup[kind as keyof typeof setupKinds];
      return [
        kind,
        rows.map((row) =>
          Object.fromEntries(
            Object.entries(row).filter(([field]) => fields.includes(field))
          )
        )
      ];
    })
  );
}

/**
 * One program's week of the camp kept, as the camp's own Worker gives it (`CampWeeks.read`), and looks
 * for it to save over (`CampWeeks.save`): a second program stops a week being opened, never what was
 * done to it from being kept.
 */
function weekIn(
  camp: InMemory,
  { season, program, week }: WhichWeek,
  to: LookFor
): Answer<FoundWeek> {
  const kept = camp.season(season);
  const itsProgram = kept?.setup.programs.find(({ id }) => id === program);
  const itsWeek = kept?.setup.weeks.find(({ id }) => id === week);
  if (kept === null || itsProgram === undefined || itsWeek === undefined) {
    return refused("noSuchWeek", { program, week });
  }
  if (to === "read" && kept.setup.programs.length > 1) {
    // Building without knowing which places they fill would double-book them, unsaid.
    return refused("otherProgramsNotReadYet", { program });
  }
  const schedule = camp
    .schedules(season)
    .find((one) => one.program === program && one.week === week);
  if (schedule === undefined) {
    return refused(to === "read" ? "weekNotStarted" : "noSuchWeek", {
      program,
      week
    });
  }
  const { rev, option, notes, days } = schedule;
  const { id, name, startDate, endDate } = itsWeek;
  return {
    answer: {
      // Its rows were read as setup's before they were kept, so they are a week's.
      from: {
        season: kept.setup.season,
        program: {
          id: itsProgram.id,
          name: itsProgram.name,
          days: itsProgram.days
        },
        week: { id, name, startDate, endDate },
        campWords: kept.setup.campWords,
        ...rowsForWeek(kept.setup, week),
        replacedDates: replacedIn(itsWeek, kept.setup.specialDates).map(
          ({ date }) => date
        ),
        schedule: { option, notes, days }
      } as CampWeek,
      setup: kept.revision,
      events: kept.setup.specialEvents.map(({ id: event, name: called }) => ({
        id: event,
        name: called
      })),
      now: { rev, option, notes, days },
      keep: (next) => {
        camp.keepWeek({ ...schedule, ...next });
      }
    }
  };
}

/**
 * `askCore` sends the core one request and gives back its reply's text, as `CoreAtWork.ask` does;
 * it may be a worker's. What it writes waits its turn (`inTurn`) behind every other save of the camp.
 */
function setupRecords(
  camp: InMemory,
  askCore: AskCore,
  inTurn: InTurn
): CampSetup {
  const ask = async (request: string): Promise<Answer<unknown>> =>
    JSON.parse(await askCore(request)) as Answer<unknown>;

  /** The core answers in its own time, so what its words are asked for is asked before the save begins. */
  async function wordsFor(sent: readonly CampWord[]): Promise<CampWordsNow> {
    const campWords = camp.campWords();
    const reply = await ask(setupWordsRequest(campWords));
    if ("failure" in reply) {
      throw new Error("the core refused the camp's words");
    }
    const answer = reply.answer as SetupWordsAnswer;
    const asKept = await ask(wordsSaveRequest(campWords, answer, sent));
    return setupWordsIn(campWords, answer, () => asKept);
  }

  /** As at the camp's own door: what isn't a request is refused, saying which field is wrong. */
  async function reply<T, R>(
    shape: Shape<T>,
    sent: T,
    work: (store: SetupStore, asked: T) => Answer<R> | Promise<Answer<R>>,
    /** The camp words among it; null for what never says a sentence. */
    wordsSent: ((asked: T) => readonly CampWord[]) | null
  ): Promise<Answer<R>> {
    const asked = readAs(shape, sent);
    if ("failure" in asked) {
      return asked;
    }
    let words: CampWordsNow | undefined;
    try {
      words =
        wordsSent === null
          ? undefined
          : await wordsFor(wordsSent(asked.answer));
    } catch {
      return { failure: { kind: "unexplained" } };
    }
    const store = new SetupStore(camp, () => {
      if (words === undefined) {
        throw new Error("a read has no sentence to say");
      }
      return words;
    });
    try {
      // A copy: what a screen does to its own must not reach what is kept.
      return structuredClone(await work(store, asked.answer));
    } catch {
      // As at the camp's own door: nothing was kept, and the same save can be sent again.
      return { failure: { kind: "unexplained" } };
    }
  }

  return {
    read: (what) =>
      reply(setupToRead, what, (store, asked) => store.read(asked), null),
    uses: (of) =>
      reply(usesToRead, of, (store, asked) => store.uses(asked), null),
    save: async (change) => {
      // As it is now: its sender may do more with it while it waits.
      const sent = structuredClone(change);
      const print = await printOf(JSON.stringify(sent));
      return inTurn(() =>
        reply(
          setupChange,
          sent,
          (store, asked) => store.saveInTurn(asked, print, ask),
          campWordsSent
        )
      );
    },
    startWeek: (week) => {
      const sent = structuredClone(week);
      return inTurn(() =>
        reply(
          weekToStart,
          sent,
          (store, asked) => store.startWeek(asked),
          () => []
        )
      );
    }
  };
}

/** A whole camp in this tab: its setup, and each week of it, from one place. */
export function campInThisBrowser(
  keeping: Keeping,
  askCore: AskCore
): { readonly records: CampRecords; readonly setup: CampSetup } {
  const camp = new InMemory(keeping);
  const inTurn = oneAtATime();
  return {
    records: weekRecords(
      () => Promise.resolve((which, to) => weekIn(camp, which, to)),
      askCore,
      inTurn
    ),
    setup: setupRecords(camp, askCore, inTurn)
  };
}
