/**
 * Camp records kept in the visitor's own browser, in the tab (`Keeping`): there after a reload, gone
 * when the tab closes. It reaches no web address and no other place, and answers as a camp's own
 * records do for what a screen uses: what a save answers, the `seen` it hands back, a save from a
 * week or setup that has moved on (`test/cases.ts` holds both to the same cases).
 *
 * A tab keeps one of two things: the built week alone of a made-up camp that comes from a file, which
 * is here (`recordsInThisBrowser`), or a whole camp, its setup too, which is `camp-in-browser.ts`. They
 * are two files so that a page with no setup screen, as the open trial's, doesn't carry setup's rules.
 *
 * It does not keep a lock or a set time from being moved: nothing in a page that uses it can make
 * one, and the camp's own Worker asks the core's lock gate for that.
 */
import { changedSince, refused, type Answer, type Failure } from "./failure.ts";
import {
  change as changeShape,
  dayCells,
  notes,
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
import type { Keeping } from "./setup-in-memory.ts";
import { list, orNull, readAs, record, whole } from "./shape.ts";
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
export interface State {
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

export type WhichWeek = Pick<WhatToRead, "season" | "program" | "week">;

/** A week the tab has: its camp as it is now, what is built, and where a newer one is put. */
export interface FoundWeek {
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
export function weekRecords(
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

export const cellsIn = (days: readonly Day[]): DayCells[] =>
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
