/**
 * Camp records kept in the visitor's own browser, in the tab (`Keeping`): there after a reload, gone
 * when the tab closes. It reaches no web address and no other place, and answers as a camp's own
 * records do for what a screen uses: what a save answers, the `seen` it hands back, a save from a
 * week or setup that has moved on (`test/cases.ts` holds both to the same cases).
 *
 * A tab keeps one of two things: the built week alone of a made-up camp that comes from a file, which
 * is here (`recordsInThisBrowser`), or a whole camp, its setup too, which is `camp-in-browser.ts`. They
 * are two files so that a page with no setup screen, as the preview's, doesn't carry setup's rules.
 *
 * A change by hand is worked out by edited.ts, and what is locked stays by the core's one lock gate
 * (LOCK-4.13), both as at the camp's own Worker. The core is asked in the background, so saves are
 * taken one at a time (one-at-a-time.ts).
 */
import {
  lockedAt,
  lockGateRequest,
  savedByHand,
  seenAfter,
  setupNameIn,
  type ChangedRow
} from "./edited.ts";
import { changedSince, refused, type Answer, type Failure } from "./failure.ts";
import {
  change as changeShape,
  day,
  MOST_DAYS,
  notes,
  type CampWeek,
  type Change,
  type Day,
  type DayCells,
  type HandEdit,
  type LockChange,
  type Notes,
  type OpenedWeek,
  type RecordsKeptHere,
  type Saved,
  type WhatToRead,
  type WholeWeekSave
} from "./records.ts";
import { otherProgramsIn } from "./other-programs.ts";
import { oneAtATime, type InTurn } from "./one-at-a-time.ts";
import type { Keeping } from "./setup-in-memory.ts";
import { list, orNull, readAs, record, whole } from "./shape.ts";
import {
  builtRows,
  hasLock,
  named as namedItems,
  staysIn
} from "./week-checks.ts";

export type { Keeping };

/** What changes in the week: the rest of the camp is as it came. */
const weekKept = record({
  rev: whole(1, 1_000_000_000),
  option: orNull(whole(1, 9999)),
  notes: orNull(notes),
  days: list(day, MOST_DAYS)
});
export interface State {
  readonly rev: number;
  readonly option: number | null;
  readonly notes: Notes | null;
  readonly days: readonly Day[];
}

/** Asks the core: its reply to a request, both as JSON text (core/engine/src/door.rs). */
export type AskCore = (request: string) => Promise<string>;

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

/** The locked cell of a row that the core's one lock gate says stays, or null (LOCK-4.13). */
async function keptIn(
  row: ChangedRow,
  askCore: AskCore
): Promise<number | null> {
  if (!hasLock(row)) {
    return null;
  }
  const { answer } = JSON.parse(await askCore(lockGateRequest(row))) as {
    answer?: { kept: number | null };
  };
  if (answer === undefined) {
    throw new Error("the core refused the lock gate's question");
  }
  return answer.kept;
}

/** What a day was started with, which nothing saved here changes. */
const frame = ({ date, blocks, groups }: Day): object => ({
  date,
  blocks,
  groups
});

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

/** What a week is looked for: to be opened, or to be saved over. */
export type LookFor = "read" | "save";

export type WhichWeek = Pick<WhatToRead, "season" | "program" | "week">;

/** A week the tab has: its camp as it is now, the week as it is kept, and where a newer one is put. */
export interface FoundWeek {
  readonly from: CampWeek;
  /** A short name for the setup as it is now: another one is another setup. */
  readonly setup: string;
  readonly now: State;
  readonly keep: (week: State) => void;
  /** The season's special events, which a cell may be given by hand though a week holds none. */
  readonly events?: readonly { readonly id: string; readonly name: string }[];
  /** What to ask the core of the season's other programs; null or none: `from` says all there is. */
  readonly othersAsked?: string | null;
}

const seenOf = ({ setup, now }: FoundWeek): string =>
  `${setup}.${String(now.rev)}`;

/** Someone's own change to the week as it is now (edited.ts says what it makes). */
async function saveByHand(
  { from, setup, now, keep, events }: FoundWeek,
  change: HandEdit | LockChange,
  askCore: AskCore
): Promise<Answer<Saved>> {
  const was = {
    ...now,
    setup,
    revision: String(now.rev),
    setupName: setupNameIn(from, events)
  };
  const made = savedByHand(was, change);
  if ("failure" in made) {
    return made;
  }
  for (const row of made.gate) {
    const cell = await keptIn(row, askCore);
    if (cell !== null) {
      return lockedAt(row, cell);
    }
  }
  if (made.days === was.days) {
    return {
      answer: { seen: change.seen, marksFound: [], nothingWritten: true }
    };
  }
  const { days, notes } = made;
  const next = { ...now, rev: now.rev + 1, days, notes };
  keep(next);
  return {
    answer: {
      seen: seenAfter(was, change.seen, String(next.rev)),
      marksFound: [...made.marksFound],
      nothingWritten: false
    }
  };
}

async function saveBuilt(
  found: FoundWeek,
  change: WholeWeekSave,
  askCore: AskCore
): Promise<Answer<Saved>> {
  const { from, setup, now, keep } = found;
  const [seenSetup = "", seenWeek] = change.seen.split(".");
  const isCurrent = seenSetup === setup && seenWeek === String(now.rev);
  const names = new Map(from.activities.map(({ id, name }) => [id, name]));
  const called = (days: readonly DayCells[]): DayCells[] =>
    days.map((day) => ({ ...day, items: namedItems(day.items, names) }));
  const days = called(change.days);
  const held = now.days.map(({ date, items, rows }) => ({ date, items, rows }));
  if (
    change.option === now.option &&
    same(change.notes, now.notes) &&
    // Made from the camp as it is now, a new name is a change to save. Sent again after an
    // activity was renamed, it is still the same save.
    same(days, isCurrent ? held : called(held))
  ) {
    // The same save again, or someone else's that made the same week: no refusal (CORE-6.26).
    // Its sender's own `seen` goes back: what they haven't read isn't passed off as read.
    return {
      answer: { seen: change.seen, marksFound: [], nothingWritten: true }
    };
  }
  const about = { program: change.program, week: change.week };
  if (seenWeek !== String(now.rev)) {
    return changedSince("weekChangedSince", about);
  }
  if (seenSetup !== setup) {
    return changedSince("setupChangedSince", about);
  }
  const made = builtRows(now.days, days, change.notes, names, change.what);
  if ("failure" in made) {
    return made;
  }
  for (const row of made.rows) {
    const stays = staysIn(row, await keptIn(row, askCore));
    if (stays !== null) {
      return stays;
    }
  }
  const next = {
    rev: now.rev + 1,
    option: change.option,
    notes: change.notes,
    days: now.days.map((day, d) => ({ ...day, ...days[d] }))
  };
  keep(next);
  return {
    answer: {
      seen: seenOf({ ...found, now: next }),
      marksFound: [],
      nothingWritten: false
    }
  };
}

/**
 * A week's records, wherever in the tab it is found: the same for a whole camp and for a file's.
 * `ready` waits for whatever has to come first; what it gives then looks at once. A save asks the
 * core between looking at a week and saving over it, so `inTurn` keeps every other save of the same
 * camp waiting until it is done.
 */
export function weekRecords(
  ready: () => Promise<(which: WhichWeek, to: LookFor) => Answer<FoundWeek>>,
  askCore: AskCore,
  inTurn: InTurn
): RecordsKeptHere {
  async function saveNow(change: Change): Promise<Answer<Saved>> {
    const found = (await ready())(change, "save");
    if ("failure" in found) {
      return found;
    }
    try {
      return await (change.what === "handEdit" || change.what === "locks"
        ? saveByHand(found.answer, change, askCore)
        : saveBuilt(found.answer, change, askCore));
    } catch (error) {
      // The core couldn't be asked. Nothing is kept, and the same save can be sent again. A core that
      // didn't start says why: a sign-in that ended, or an update.
      // Read off what was thrown: its class is of screens/week, which is above these records.
      const why = (error as { readonly failure?: Failure }).failure;
      return why?.kind === "refused" ? { failure: why } : NO_ANSWER;
    }
  }

  return {
    async read(what): Promise<Answer<OpenedWeek>> {
      const found = (await ready())(what, "read");
      if ("failure" in found) {
        return found;
      }
      const { from, now, othersAsked = null } = found.answer;
      let { otherPrograms } = from;
      if (othersAsked !== null) {
        let reply: Answer<unknown>;
        try {
          reply = JSON.parse(await askCore(othersAsked)) as typeof reply;
        } catch {
          return NO_ANSWER;
        }
        otherPrograms = otherProgramsIn(reply);
      }
      return {
        answer: structuredClone({
          ...from,
          otherPrograms,
          schedule: {
            option: now.option,
            notes: now.notes,
            days: [...now.days]
          },
          seen: seenOf(found.answer)
        })
      };
    },

    save(sent: Change): Promise<Answer<Saved>> {
      // As at the camp's own door: a save that isn't a save is refused whole, saying where.
      const checked = readAs(changeShape, sent);
      return "failure" in checked
        ? Promise.resolve(checked)
        : inTurn(() => saveNow(checked.answer));
    }
  };
}

/**
 * `camp` gives the made-up camp as it is, not built; it is asked for at every read and save, and
 * may fail (its file didn't come), which is no answer. So is a core that can't be asked.
 */
export function recordsInThisBrowser(
  camp: () => Promise<CampWeek>,
  keeping: Keeping,
  askCore: AskCore
): RecordsKeptHere {
  let state: State | undefined;

  /** What the tab kept, if it is this camp's week; otherwise the week not built. */
  function begun(from: CampWeek): State {
    const unbuilt: State = {
      rev: 0,
      option: from.schedule.option,
      notes: from.schedule.notes,
      days: from.schedule.days
    };
    try {
      const text = keeping.read();
      const read = readAs(weekKept, text === null ? null : JSON.parse(text));
      if (
        "answer" in read &&
        same(read.answer.days.map(frame), unbuilt.days.map(frame)) &&
        "rows" in
          builtRows(
            unbuilt.days,
            read.answer.days,
            read.answer.notes,
            new Set(from.activities.map(({ id }) => id)),
            // It may be one brought back, so what a save let in is never lost to a reload.
            "restoredWeek"
          )
      ) {
        return read.answer;
      }
    } catch {
      // Nothing kept, or none that can be read: the week is not built.
    }
    return unbuilt;
  }

  /** The week as it is now. Until something is saved, that is the camp's own. */
  function weekNow(from: CampWeek): State {
    const now = state ?? begun(from);
    if (now.rev > 0) {
      state = now;
    }
    return now;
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

  return weekRecords(
    async () => {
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
        const now = weekNow(from);
        return { answer: { from, setup: setupName(from), now, keep } };
      };
    },
    askCore,
    oneAtATime()
  );
}
