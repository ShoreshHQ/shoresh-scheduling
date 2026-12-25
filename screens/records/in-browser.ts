/**
 * Camp records kept in the visitor's own browser: one made-up camp, whose built week stays in the
 * tab (`Keeping`) across a reload and goes when the tab closes. It reaches no web address and no
 * other place, and answers as a camp's own records do for what a screen uses: what a save answers,
 * the `seen` it hands back, a save from a week or setup that has moved on (`records.ts`;
 * `test/cases.ts` holds both to the same cases).
 *
 * A change by hand is worked out by edited.ts, and what is locked stays by the core's one lock gate
 * (LOCK-4.13), both as at the camp's own Worker. The core is asked in the background, so saves are
 * taken one at a time.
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
  type BuiltWeekSave,
  type CampRecords,
  type CampWeek,
  type Change,
  type Day,
  type DayCells,
  type HandEdit,
  type Item,
  type LockChange,
  type Notes,
  type OpenedWeek,
  type Saved,
  type WhatToRead
} from "./records.ts";
import { list, orNull, readAs, record, whole } from "./shape.ts";
import { locksIn } from "./slots.ts";
import {
  builtSlots,
  cellsOf,
  firstWrongNote,
  movedSetTime,
  named as namedItems,
  readable
} from "./week-checks.ts";

/** What the tab keeps. It may throw, as a browser does when it keeps nothing. */
export interface Keeping {
  read(): string | null;
  write(text: string): void;
}

/** What changes in the week: the rest of the camp is as it came. */
const weekKept = record({
  rev: whole(1, 1_000_000_000),
  option: orNull(whole(1, 9999)),
  notes: orNull(notes),
  days: list(day, MOST_DAYS)
});
interface State {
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

/** The refusal of a change to a cell the core's one lock gate says stays, or null (LOCK-4.13). */
async function lockedIn(
  rows: readonly ChangedRow[],
  askCore: AskCore
): Promise<Refusal | null> {
  for (const row of rows.filter(({ locked }) => locked.includes(true))) {
    const { answer } = JSON.parse(await askCore(lockGateRequest(row))) as {
      answer?: { kept: number | null };
    };
    if (answer === undefined) {
      throw new Error("the core refused the lock gate's question");
    }
    if (answer.kept !== null) {
      return lockedAt(row, answer.kept);
    }
  }
  return null;
}

/** What a build would move that stays: what is locked, and what only setup and people place. */
async function movedByBuild(
  days: readonly Day[],
  sent: readonly DayCells[],
  askCore: AskCore
): Promise<Refusal | null> {
  for (const [
    d,
    { date, blocks, groups, items, rows, locks }
  ] of days.entries()) {
    const built = sent[d];
    for (const [g, { id: group }] of groups.entries()) {
      const slots = (row: string | undefined, of: readonly Item[]): string[] =>
        builtSlots(cellsOf(row ?? "", blocks.length), of);
      const row = {
        date,
        group,
        timeBlocks: blocks.map(({ id }) => id),
        was: slots(rows[g], items),
        now: slots(built?.rows[g], built?.items ?? []),
        locked: locksIn({ blocks, locks }, g)
      };
      const locked = await lockedIn([row], askCore);
      if (locked !== null) {
        return locked;
      }
      const moved = movedSetTime(row.was, row.now);
      if (moved !== -1) {
        return refused("staysWhereItIs", {
          day: date,
          group,
          timeBlock: row.timeBlocks[moved] ?? ""
        });
      }
    }
  }
  return null;
}

/** What a day was started with, which nothing saved here changes. */
const frame = ({ date, blocks, groups }: Day): object => ({
  date,
  blocks,
  groups
});

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

/**
 * `camp` gives the made-up camp as it is, not built; it is asked for at every read and save, and
 * may fail (its file didn't come), which is no answer. So is a core that can't be asked.
 */
export function recordsInThisBrowser(
  camp: () => Promise<CampWeek>,
  keeping: Keeping,
  askCore: AskCore
): CampRecords {
  let state: State | undefined;
  /** The save under way, if any: the next one waits for it. */
  let last: Promise<unknown> = Promise.resolve();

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

  const seen = (from: CampWeek, week: State): string =>
    `${setupName(from)}.${String(week.rev)}`;

  const isThis = (
    from: CampWeek,
    { program, week }: Pick<WhatToRead, "program" | "week">
  ): boolean => from.program.id === program && from.week.id === week;

  async function got(): Promise<CampWeek | null> {
    try {
      return await camp();
    } catch {
      return null;
    }
  }

  /** Someone's own change to the week as it is now (edited.ts says what it makes). */
  async function saveByHand(
    from: CampWeek,
    change: HandEdit | LockChange
  ): Promise<Answer<Saved>> {
    const now = weekNow(from);
    const was = {
      ...now,
      setup: setupName(from),
      revision: String(now.rev),
      setupName: setupNameIn(from)
    };
    const made = savedByHand(was, change);
    if ("failure" in made) {
      return made;
    }
    const locked = await lockedIn(made.gate, askCore);
    if (locked !== null) {
      return locked;
    }
    if (made.days === was.days) {
      return { answer: { seen: change.seen } };
    }
    const { days, notes } = made;
    const next = { ...now, rev: now.rev + 1, days, notes };
    keep(next);
    return {
      answer: { seen: seenAfter(was, change.seen, String(next.rev)) }
    };
  }

  async function saveBuilt(
    from: CampWeek,
    change: BuiltWeekSave
  ): Promise<Answer<Saved>> {
    const now = weekNow(from);
    const [seenSetup = "", seenWeek] = change.seen.split(".");
    const isCurrent =
      seenSetup === setupName(from) && seenWeek === String(now.rev);
    const names = new Map(from.activities.map(({ id, name }) => [id, name]));
    const called = (days: readonly DayCells[]): DayCells[] =>
      days.map((day) => ({ ...day, items: namedItems(day.items, names) }));
    const days = called(change.days);
    const held = now.days.map(({ date, items, rows }) => ({
      date,
      items,
      rows
    }));
    if (
      change.option === now.option &&
      same(change.notes, now.notes) &&
      // Made from the camp as it is now, a new name is a change to save. Sent again after an
      // activity was renamed, it is still the same save.
      same(days, isCurrent ? held : called(held))
    ) {
      // The same save again, or someone else's that made the same week: no refusal (CORE-6.26).
      // Its sender's own `seen` goes back: what they haven't read isn't passed off as read.
      return { answer: { seen: change.seen } };
    }
    const about = { program: change.program, week: change.week };
    if (seenWeek !== String(now.rev)) {
      return changedSince("weekChangedSince", about);
    }
    if (seenSetup !== setupName(from)) {
      return changedSince("setupChangedSince", about);
    }
    const problem =
      problemWith(from, days, change.notes, now.days) ??
      (await movedByBuild(now.days, days, askCore));
    if (problem !== null) {
      return problem;
    }
    const next = {
      rev: now.rev + 1,
      option: change.option,
      notes: change.notes,
      days: now.days.map((day, d) => ({ ...day, ...days[d] }))
    };
    keep(next);
    return { answer: { seen: seen(from, next) } };
  }

  async function saveNow(change: Change): Promise<Answer<Saved>> {
    const from = await got();
    if (from === null) {
      return NO_ANSWER;
    }
    if (!isThis(from, change) || from.season.id !== change.season) {
      return refused("noSuchWeek", {
        program: change.program,
        week: change.week
      });
    }
    try {
      return await (change.what === "builtWeek"
        ? saveBuilt(from, change)
        : saveByHand(from, change));
    } catch {
      // The core couldn't be asked. Nothing is kept, and the same save can be sent again.
      return NO_ANSWER;
    }
  }

  return {
    async read(what): Promise<Answer<OpenedWeek>> {
      const from = await got();
      if (from === null) {
        return NO_ANSWER;
      }
      if (!isThis(from, what) || from.season.id !== what.season) {
        return refused("noSuchWeek", {
          program: what.program,
          week: what.week
        });
      }
      const week = weekNow(from);
      return {
        answer: structuredClone({
          ...from,
          schedule: {
            option: week.option,
            notes: week.notes,
            days: [...week.days]
          },
          seen: seen(from, week)
        })
      };
    },

    save(sent: Change): Promise<Answer<Saved>> {
      // As at the camp's own door: a save that isn't a save is refused whole, saying where.
      const checked = readAs(changeShape, sent);
      if ("failure" in checked) {
        return Promise.resolve(checked);
      }
      const reply = last.then(() => saveNow(checked.answer));
      last = reply;
      return reply;
    }
  };
}
