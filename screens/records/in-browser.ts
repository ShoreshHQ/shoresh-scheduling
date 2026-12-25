/**
 * Camp records kept in the visitor's own browser: one made-up camp, whose built week stays in the
 * tab (`Keeping`) across a reload and goes when the tab closes. It reaches no web address and no
 * other place, and answers as a camp's own records do for what a screen uses: what a save answers,
 * the `seen` it hands back, a save from a week or setup that has moved on (`records.ts`;
 * `test/cases.ts` holds both to the same cases).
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
  type DayCells,
  type Item,
  type Notes,
  type OpenedWeek,
  type Saved,
  type WhatToRead
} from "./records.ts";
import { list, orNull, readAs, record, whole } from "./shape.ts";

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

/** A day's row in its own cells; a day with no time blocks has none. */
function cellsOf(row: string, blocks: number): string[] {
  return blocks === 0 && row === "" ? [] : row.split(",");
}

/** Whether every cell names one of the day's items, or carries on from a cell that holds one. */
function readable(cells: readonly string[], items: number): boolean {
  return cells.every((cell, b) =>
    cell === "^" ? b > 0 && cells[b - 1] !== "" : Number(cell) <= items
  );
}

/** An activity is called what setup calls it, whatever was sent. */
function named(camp: CampWeek, items: readonly Item[]): Item[] {
  const names = new Map(camp.activities.map(({ id, name }) => [id, name]));
  return items.map(({ kind, id, name }) => ({
    kind,
    id,
    name: (kind === "A" && id !== null ? names.get(id) : undefined) ?? name
  }));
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
  if (
    days.length !== week.length ||
    days.some(({ date }, d) => date !== week[d]?.date)
  ) {
    return refused("notThisWeek", { field: "days" });
  }
  const activities = new Set(camp.activities.map(({ id }) => id));
  for (const [d, { items, rows }] of days.entries()) {
    const day = week[d];
    if (day === undefined) {
      throw new Error("the week has as many days as were sent");
    }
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
  const groups = new Map(
    week.map(({ date, groups: here, blocks }) => [
      date,
      {
        groups: new Set(here.map(({ id }) => id)),
        blocks: new Set(blocks.map(({ id }) => id))
      }
    ])
  );
  const wrong = (about?.open ?? []).findIndex(
    ([date, group, block, , shortGroup = group, shortActivity]) => {
      const day = groups.get(date);
      return !(
        day?.groups.has(group) === true &&
        day.blocks.has(block) &&
        day.groups.has(shortGroup) &&
        (shortActivity === undefined || activities.has(shortActivity))
      );
    }
  );
  return wrong === -1
    ? null
    : refused("notThisWeek", { field: `notes.open[${String(wrong)}]` });
}

const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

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
      days: from.schedule.days.map(({ date, items, rows }) => ({
        date,
        items,
        rows
      }))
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
      const week = (state ??= begun(from));
      return {
        answer: structuredClone({
          ...from,
          schedule: {
            option: week.option,
            notes: week.notes,
            days: from.schedule.days.map((day, d) => ({
              ...day,
              ...week.days[d]
            }))
          },
          seen: seen(from, week)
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
      const now = (state ??= begun(from));
      const [seenSetup = "", seenWeek] = change.seen.split(".");
      const days = change.days.map((day) => ({
        ...day,
        items: named(from, day.items)
      }));
      if (
        change.option === now.option &&
        same(change.notes, now.notes) &&
        same(days, now.days)
      ) {
        // The same save again, or someone else's that made the same week: no refusal (CORE-6.26).
        return { answer: { seen: `${seenSetup}.${String(now.rev)}` } };
      }
      const about = { program: change.program, week: change.week };
      if (seenWeek !== String(now.rev)) {
        return changedSince("weekChangedSince", about);
      }
      if (seenSetup !== setupName(from)) {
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
      return { answer: { seen: seen(from, next) } };
    }
  };
}
