/**
 * A whole camp kept in the visitor's own browser, in the tab: its setup, and each week of it, from one
 * place. The rules of a setup save are the same as in the camp's own tables (`setup-store.ts`), and a
 * week's as in `in-browser.ts`, which also says what a tab doesn't check.
 */
import { refused, type Answer } from "./failure.ts";
import {
  cellsIn,
  weekRecords,
  type FoundWeek,
  type WhichWeek
} from "./in-browser.ts";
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

/** One program's week of the camp kept, as the camp's own Worker gives it (`CampWeeks.read`). */
function weekIn(
  camp: InMemory,
  { season, program, week }: WhichWeek
): Answer<FoundWeek> {
  const kept = camp.season(season);
  const itsProgram = kept?.setup.programs.find(({ id }) => id === program);
  const itsWeek = kept?.setup.weeks.find(({ id }) => id === week);
  if (kept === null || itsProgram === undefined || itsWeek === undefined) {
    return refused("noSuchWeek", { program, week });
  }
  if (kept.setup.programs.length > 1) {
    // Building without knowing which places they fill would double-book them, unsaid.
    return refused("otherProgramsNotReadYet", { program });
  }
  const schedule = camp
    .schedules(season)
    .find((one) => one.program === program && one.week === week);
  if (schedule === undefined) {
    return refused("weekNotStarted", { program, week });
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
        schedule: { option, notes, days }
      } as CampWeek,
      setup: kept.revision,
      now: { rev, option, notes, days: cellsIn(days) },
      keep: (next) => {
        camp.keepWeek({
          ...schedule,
          rev: next.rev,
          option: next.option,
          notes: next.notes,
          days: days.map((day, d) => ({ ...day, ...next.days[d] }))
        });
      }
    }
  };
}

/**
 * `askCore` sends the core one request and gives back its reply's text, as `CoreAtWork.ask` does;
 * it may be a worker's.
 */
function setupRecords(
  camp: InMemory,
  askCore: (request: string) => Promise<string>
): CampSetup {
  const ask = async (request: string): Promise<Answer<unknown>> =>
    JSON.parse(await askCore(request)) as Answer<unknown>;

  /** The core answers in its own time, so all it will be asked is asked before the save begins. */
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
    work: (store: SetupStore, asked: T) => Answer<R>,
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
    // A copy: what a screen does to its own must not reach what is kept.
    return structuredClone(work(store, asked.answer));
  }

  return {
    read: (what) =>
      reply(setupToRead, what, (store, asked) => store.read(asked), null),
    uses: (of) =>
      reply(usesToRead, of, (store, asked) => store.uses(asked), null),
    save: async (change) => {
      const print = await printOf(JSON.stringify(change));
      return reply(
        setupChange,
        change,
        (store, asked) => store.save(asked, print),
        campWordsSent
      );
    },
    startWeek: (week) =>
      reply(
        weekToStart,
        week,
        (store, asked) => store.startWeek(asked),
        () => []
      )
  };
}

/** A whole camp in this tab: its setup, and each week of it, from one place. */
export function campInThisBrowser(
  keeping: Keeping,
  askCore: (request: string) => Promise<string>
): { readonly records: CampRecords; readonly setup: CampSetup } {
  const camp = new InMemory(keeping);
  return {
    records: weekRecords(() => Promise.resolve((which) => weekIn(camp, which))),
    setup: setupRecords(camp, askCore)
  };
}
