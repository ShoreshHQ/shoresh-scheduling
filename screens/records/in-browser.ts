/**
 * Camp records kept in the visitor's own browser, in the tab (`Keeping`): there after a reload, gone
 * when the tab closes. It reaches no web address and no other place, and answers as a camp's own
 * records do for what a screen uses: what a save answers, the `seen` it hands back, a save from a
 * week or setup that has moved on (`test/cases.ts` and `test/setup-cases.ts` hold both to the same
 * cases).
 *
 * A tab keeps one of two things: a whole camp, its setup and its weeks (`campInThisBrowser`), or the
 * built week alone of a made-up camp that comes from a file (`recordsInThisBrowser`).
 *
 * It does not keep a lock or a set time from being moved: nothing in a page that uses it can make
 * one, and the camp's own Worker asks the core's lock gate for that.
 */
import { changedSince, refused, type Answer, type Failure } from "./failure.ts";
import {
  change as changeShape,
  dayCells,
  notes,
  setupKinds,
  type CampRecords,
  type CampWeek,
  type Change,
  type Day,
  type DayCells,
  type Notes,
  type OpenedWeek,
  type Saved,
  type WhatToRead
} from "./records.ts";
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
import { list, orNull, readAs, record, whole, type Shape } from "./shape.ts";
import {
  cellsOf,
  firstWrongNote,
  movedSetTime,
  named as namedItems,
  readable,
  slotsOf
} from "./week-checks.ts";

export type { Keeping };

/** What changes in the week: the rest of the camp is as it came. */
const weekKept = record({
  rev: whole(1, 1_000_000_000),
  option: orNull(whole(1, 9999)),
  notes: orNull(notes),
  days: list(dayCells, 31)
});
interface State {
  readonly rev: number;
  readonly option: number | null;
  readonly notes: Notes | null;
  readonly days: readonly DayCells[];
}

const NO_ANSWER: { readonly failure: Failure } = {
  failure: { kind: "noAnswer" }
};

/** A short name for the setup as it is now: another one is another setup. */
function setupName(camp: CampWeek): string {
  // The week is not the setup: what is built changes it, and that is the revision.
  const setup = { ...camp, schedule: undefined };
  let hash = 0x811c9dc5;
  for (const letter of JSON.stringify(setup)) {
    hash = Math.imul(hash ^ (letter.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

interface Refusal {
  readonly failure: Failure;
}

/** What stops these days and notes from being this camp's week, or null. */
function problemWith(
  camp: CampWeek,
  days: readonly DayCells[],
  about: Notes | null,
  before: readonly DayCells[]
): Refusal | null {
  const week = camp.schedule.days;
  const sent = week.flatMap((day, d) => {
    const those = days[d];
    return those?.date === day.date ? [{ day, ...those }] : [];
  });
  if (days.length !== week.length || sent.length !== week.length) {
    return refused("notThisWeek", { field: "days" });
  }
  const activities = new Set(camp.activities.map(({ id }) => id));
  for (const [d, { day, items, rows }] of sent.entries()) {
    const was = before[d]?.items ?? [];
    const unknown = items.find(
      ({ kind, id, name }) =>
        kind === "A" &&
        !(id !== null && activities.has(id)) &&
        !was.some((one) => one.id === id && one.name === name)
    );
    if (unknown !== undefined) {
      return refused("notSetUp", { activity: unknown.id ?? unknown.name });
    }
    if (rows.length !== day.groups.length) {
      return refused("notThisWeek", { field: `days[${String(d)}].rows` });
    }
    const used = new Set<string>();
    for (const [g, row] of rows.entries()) {
      const cells = cellsOf(row, day.blocks.length);
      if (
        cells.length !== day.blocks.length ||
        !readable(cells, items.length)
      ) {
        return refused("notThisWeek", {
          field: `days[${String(d)}].rows[${String(g)}]`
        });
      }
      cells.forEach((cell) => used.add(cell));
      // Only setup and people place anything but an activity, and Generate never moves it.
      const moved = movedSetTime(
        slotsOf(cellsOf(before[d]?.rows[g] ?? "", day.blocks.length), was),
        slotsOf(cells, items)
      );
      if (moved !== -1) {
        return refused("staysWhereItIs", {
          day: day.date,
          group: day.groups[g]?.id ?? "",
          timeBlock: day.blocks[moved]?.id ?? ""
        });
      }
    }
    // Only an activity of setup is placed by Generate: any other item must be in some cell.
    const unused = items.findIndex(
      ({ kind }, i) => kind !== "A" && !used.has(String(i + 1))
    );
    if (unused !== -1) {
      return refused("notThisWeek", {
        field: `days[${String(d)}].items[${String(unused)}]`
      });
    }
  }
  const wrong = firstWrongNote(
    about?.open ?? [],
    new Map(
      week.map(({ date, groups, blocks }) => [
        date,
        {
          groups: new Set(groups.map(({ id }) => id)),
          blocks: new Set(blocks.map(({ id }) => id))
        }
      ])
    ),
    activities
  );
  return wrong === -1
    ? null
    : refused("notThisWeek", { field: `notes.open[${String(wrong)}]` });
}

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

type WhichWeek = Pick<WhatToRead, "season" | "program" | "week">;

/** A week the tab has: its camp as it is now, what is built, and where a newer one is put. */
interface FoundWeek {
  readonly from: CampWeek;
  /** A short name for the setup as it is now: another one is another setup. */
  readonly setup: string;
  readonly now: State;
  readonly keep: (week: State) => void;
}

/**
 * A week's records, wherever in the tab it is found: the same for a whole camp and for a file's.
 * `ready` waits for whatever has to come first; what it gives then looks at once, so nothing is
 * saved between looking at a week and saving over it.
 */
function weekRecords(
  ready: () => Promise<(which: WhichWeek) => Answer<FoundWeek>>
): CampRecords {
  const seen = (setup: string, { rev }: State): string =>
    `${setup}.${String(rev)}`;
  return {
    async read(what): Promise<Answer<OpenedWeek>> {
      const found = (await ready())(what);
      if ("failure" in found) {
        return found;
      }
      const { from, setup, now } = found.answer;
      return {
        answer: structuredClone({
          ...from,
          schedule: {
            option: now.option,
            notes: now.notes,
            days: from.schedule.days.map((day, d) => ({
              ...day,
              ...now.days[d]
            }))
          },
          seen: seen(setup, now)
        })
      };
    },

    async save(sent: Change): Promise<Answer<Saved>> {
      // As at the camp's own door: a save that isn't a save is refused whole, saying where.
      const checked = readAs(changeShape, sent);
      if ("failure" in checked) {
        return checked;
      }
      const change = checked.answer;
      const found = (await ready())(change);
      if ("failure" in found) {
        return found;
      }
      const { from, setup, now, keep } = found.answer;
      const [seenSetup = "", seenWeek] = change.seen.split(".");
      const isCurrent = seenSetup === setup && seenWeek === String(now.rev);
      const names = new Map(from.activities.map(({ id, name }) => [id, name]));
      const called = (days: readonly DayCells[]): DayCells[] =>
        days.map((day) => ({ ...day, items: namedItems(day.items, names) }));
      const days = called(change.days);
      if (
        change.option === now.option &&
        same(change.notes, now.notes) &&
        // Made from the camp as it is now, a new name is a change to save. Sent again after an
        // activity was renamed, it is still the same save.
        same(days, isCurrent ? now.days : called(now.days))
      ) {
        // The same save again, or someone else's that made the same week: no refusal (CORE-6.26).
        return { answer: { seen: seen(seenSetup, now) } };
      }
      const about = { program: change.program, week: change.week };
      if (seenWeek !== String(now.rev)) {
        return changedSince("weekChangedSince", about);
      }
      if (seenSetup !== setup) {
        return changedSince("setupChangedSince", about);
      }
      const problem = problemWith(from, days, change.notes, now.days);
      if (problem !== null) {
        return problem;
      }
      const next = {
        rev: now.rev + 1,
        option: change.option,
        notes: change.notes,
        days
      };
      keep(next);
      return { answer: { seen: seen(setup, next) } };
    }
  };
}

const cellsIn = (days: readonly Day[]): DayCells[] =>
  days.map(({ date, items, rows }) => ({ date, items, rows }));

/**
 * `camp` gives the made-up camp as it is, not built; it is asked for at every read and save, and
 * may fail (its file didn't come), which is no answer.
 */
export function recordsInThisBrowser(
  camp: () => Promise<CampWeek>,
  keeping: Keeping
): CampRecords {
  let state: State | undefined;

  /** What the tab kept, if it is this camp's week; otherwise the week not built. */
  function begun(from: CampWeek): State {
    const unbuilt: State = {
      rev: 0,
      option: from.schedule.option,
      notes: from.schedule.notes,
      days: cellsIn(from.schedule.days)
    };
    try {
      const text = keeping.read();
      const read = readAs(weekKept, text === null ? null : JSON.parse(text));
      if (
        "answer" in read &&
        problemWith(from, read.answer.days, read.answer.notes, unbuilt.days) ===
          null
      ) {
        return read.answer;
      }
    } catch {
      // Nothing kept, or none that can be read: the week is not built.
    }
    return unbuilt;
  }

  function keep(week: State): void {
    state = week;
    try {
      if (week.rev > 0) {
        keeping.write(JSON.stringify(week));
      }
    } catch {
      // Kept for this page only: it is gone when the page is.
    }
  }

  return weekRecords(async () => {
    let from: CampWeek | null = null;
    try {
      from = await camp();
    } catch {
      // Its file didn't come.
    }
    return ({ season, program, week }) => {
      if (from === null) {
        return NO_ANSWER;
      }
      if (
        from.program.id !== program ||
        from.week.id !== week ||
        from.season.id !== season
      ) {
        return refused("noSuchWeek", { program, week });
      }
      const now = (state ??= begun(from));
      return { answer: { from, setup: setupName(from), now, keep } };
    };
  });
}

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
