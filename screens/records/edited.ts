/**
 * What a change made by hand makes of a week: the one place it is worked out, for the camp's own
 * store, which keeps it, and for a screen, which shows it before it is kept.
 *
 * - What is placed is marked changed by hand and what is left Open has no mark (LOCK-1.1), whole
 *   placements at a time (LOCK-4.1). A block it leaves as it was keeps its lock. A set time has no mark
 *   (LOCK-1.3); one taken away leaves its empty cell marked, so no build fills it (LOCK-4.6).
 * - An Undo or Redo leaves exactly the marks it names (LOCK-5.2).
 *
 * Today's: SlotSaves, GeneratedEdits and GeneratedLockCells in Apex, weekEditor/locks.js on screen.
 */
import { changedSince, refused, type Failure } from "./failure.ts";
import type {
  CampWeek,
  Day,
  HandEdit,
  Item,
  LockChange,
  MarkFound,
  Notes,
  Run
} from "./records.ts";
import {
  carriesOn,
  isSetTime,
  itemIn,
  markOf,
  marksIn,
  marksKept,
  OPEN,
  ownerOf,
  placementAt,
  saysByHand,
  saysLocked,
  slotOf,
  slotsIn,
  type Mark
} from "./slots.ts";

/** A cell, by its day and by the ids of its group and time block. */
export interface CellAt {
  readonly date: string;
  readonly group: string;
  readonly timeBlock: string;
}

/** One group's day, cell by cell. */
interface Row {
  readonly slots: readonly string[];
  readonly locks: readonly Mark[];
}

const rowIn = (day: Day, g: number): Row => ({
  slots: slotsIn(day, g),
  locks: marksIn(day, g)
});

/** Where a run is in a day, or null when its group or its time blocks, side by side, aren't there. */
export function placeOf(
  day: Day,
  { group, timeBlocks }: Pick<Run, "group" | "timeBlocks">
): { readonly g: number; readonly first: number } | null {
  const g = day.groups.findIndex(({ id }) => id === group);
  const first = day.blocks.findIndex(({ id }) => id === timeBlocks[0]);
  return g !== -1 &&
    first !== -1 &&
    timeBlocks.every((id, i) => day.blocks[first + i]?.id === id)
    ? { g, first }
    : null;
}

/** The marks once a run is made, `slots` being the row as it leaves it. */
function locksAfter(
  slots: readonly string[],
  before: readonly Mark[],
  first: number,
  run: Run
): Mark[] {
  const locks = [...before];
  if (run.leaves !== null) {
    locks.splice(first, run.leaves.length, ...run.leaves);
    return locks;
  }
  const isUntouched = (b: number): boolean =>
    run.before[b - first] === run.after[b - first];
  const markAsLeft = (b: number): void => {
    const at = placementAt(slots, b);
    if (isSetTime(at.slot)) {
      return;
    }
    for (let each = at.first; each < at.first + at.length; each += 1) {
      const isLocked = saysLocked(locks[each] ?? "") && isUntouched(each);
      locks[each] = at.slot === OPEN ? "" : markOf(isLocked, true);
    }
  };
  run.after.forEach((after, i) => {
    const was = run.before[i] ?? OPEN;
    if (was === after) {
      return;
    }
    const b = first + i;
    if (after === OPEN && isSetTime(was)) {
      locks[b] = markOf(false, true);
      return;
    }
    markAsLeft(b);
    if (carriesOn(was) && b > 0) {
      // What is left of the placement it carried on from, now shorter.
      markAsLeft(b - 1);
    }
  });
  return locks;
}

function rowAfter({ slots, locks }: Row, first: number, run: Run): Row {
  const now = slots.map((slot, b) => run.after[b - first] ?? slot);
  const next = first + run.after.length;
  for (let b = next; carriesOn(now[b] ?? OPEN); b += 1) {
    if (ownerOf(now[b - 1] ?? OPEN) === ownerOf(now[b] ?? OPEN)) {
      break;
    }
    // Someone made this longer meanwhile: nothing is left carrying on from nothing.
    now[b] = OPEN;
  }
  return { slots: now, locks: locksAfter(now, locks, first, run) };
}

type BySlot = ReadonlyMap<string, Item>;
/** The first item said as each slot: read once, as a change may name many thousands. */
function bySlot(items: readonly Item[]): BySlot {
  const first = new Map<string, Item>();
  for (const one of items) {
    const slot = slotOf(one);
    if (!first.has(slot)) {
      first.set(slot, one);
    }
  }
  return first;
}

/**
 * A day being changed. Its rows and items are read once and written once, however many runs change it,
 * and a run looks only at what its own row holds: a day gone through again for each would cost the square.
 */
class OpenDay {
  readonly #day: Day;
  readonly #rows: Row[];
  /** Each group's marks before any run. */
  readonly #marks: readonly (readonly Mark[])[];
  /** How many cells each item is in, by the slot it is said as. */
  readonly #uses = new Map<string, number>();
  /** The day's items by the order they came in, and where each slot's are: a day may say one twice. */
  readonly #items = new Map<number, Item>();
  readonly #placesOf = new Map<string, number[]>();
  #next = 0;
  #isChanged = false;

  constructor(day: Day) {
    this.#day = day;
    this.#rows = day.groups.map((_, g) => rowIn(day, g));
    this.#marks = this.#rows.map(({ locks }) => locks);
    for (const one of day.items) {
      this.#add(slotOf(one), one);
    }
    for (const { slots } of this.#rows) {
      this.#count(slots, 1);
    }
  }

  #add(slot: string, item: Item): void {
    this.#items.set(this.#next, item);
    const places = this.#placesOf.get(slot) ?? [];
    places.push(this.#next);
    this.#placesOf.set(slot, places);
    this.#next += 1;
  }

  /** Those of these slots that no cell holds any more leave the day's items. */
  #dropUnused(slots: Iterable<string>): void {
    for (const slot of slots) {
      if ((this.#uses.get(slot) ?? 0) === 0) {
        this.#placesOf.get(slot)?.forEach((n) => this.#items.delete(n));
        this.#placesOf.delete(slot);
      }
    }
  }

  #count(slots: readonly string[], by: 1 | -1): void {
    for (const slot of slots) {
      const owner = ownerOf(slot);
      this.#uses.set(owner, (this.#uses.get(owner) ?? 0) + by);
    }
  }

  row(g: number): Row {
    const row = this.#rows[g];
    if (row === undefined) {
      throw new Error("the day has no such group");
    }
    return row;
  }

  marksBefore(g: number): readonly Mark[] {
    return this.#marks[g] ?? [];
  }

  /** One group's row as given. The day keeps the items some cell uses; `items` names new ones. */
  put(g: number, row: Row, items: BySlot): void {
    const was = this.row(g).slots;
    this.#count(was, -1);
    this.#count(row.slots, 1);
    this.#rows[g] = row;
    for (const slot of row.slots) {
      if (slot !== OPEN && !this.#placesOf.has(ownerOf(slot))) {
        this.#add(ownerOf(slot), items.get(slot) ?? itemIn(slot));
      }
    }
    // The first time, also what no cell held to begin with.
    this.#dropUnused(
      this.#isChanged ? was.map(ownerOf) : [...this.#placesOf.keys()]
    );
    this.#isChanged = true;
  }

  /** The day as it is now: the very one it was when nothing was put in it. */
  written(): Day {
    if (!this.#isChanged) {
      return this.#day;
    }
    const items = [...this.#items.values()];
    const numbers = new Map(
      items.map((one, i) => [slotOf(one), i + 1] as const).toReversed()
    );
    return {
      ...this.#day,
      items,
      rows: this.#rows.map(({ slots }) =>
        slots
          .map((slot) =>
            slot === OPEN || carriesOn(slot)
              ? slot.slice(0, 1)
              : String(numbers.get(slot) ?? 0)
          )
          .join(",")
      ),
      locks: marksKept(this.#rows.map(({ locks }) => locks))
    };
  }
}

/** The days with these cells' marks as given, and nothing else changed. */
export function withMarks(
  days: readonly Day[],
  cells: readonly MarkFound[]
): readonly Day[] {
  const marks = new Map(
    cells.map(({ date, group, timeBlock, mark }) => [
      [date, group, timeBlock].join("|"),
      mark
    ])
  );
  return days.map((day) => ({
    ...day,
    locks: marksKept(
      day.groups.map(({ id }, g) =>
        marksIn(day, g).map(
          (mark, b) =>
            marks.get([day.date, id, day.blocks[b]?.id ?? ""].join("|")) ?? mark
        )
      )
    )
  }));
}

/** The days with runs made, whatever is there now. One whose cells are gone changes nothing. */
export function withRuns(
  days: readonly Day[],
  runs: readonly Run[],
  items: readonly Item[]
): readonly Day[] {
  const byDate = Map.groupBy(runs, ({ date }) => date);
  const placed = bySlot(items);
  return days.map((day) => {
    const open = new OpenDay(day);
    for (const run of byDate.get(day.date) ?? []) {
      const at = placeOf(day, run);
      if (at !== null) {
        open.put(at.g, rowAfter(open.row(at.g), at.first, run), placed);
      }
    }
    return open.written();
  });
}

/** One group's day, before a change and after it, as the core's lock gate compares them. */
export interface ChangedRow {
  readonly date: string;
  readonly group: string;
  readonly timeBlocks: readonly string[];
  readonly was: readonly string[];
  readonly now: readonly string[];
  readonly marks: readonly Mark[];
  /** A build's change: it keeps what a person changed by hand as it keeps what they locked. */
  readonly byBuild: boolean;
}

/** The marks a cell answers to: its own, and for a build all of its placement's (LOCK-4.1). */
function marksOver({ was, marks, byBuild }: ChangedRow, b: number): Mark[] {
  const { first, length } = byBuild
    ? placementAt(was, b)
    : { first: b, length: 1 };
  return marks.slice(first, first + length);
}

/** Which of a row's cells the change may not alter. */
export const keptCells = (row: ChangedRow): boolean[] =>
  row.marks.map((_, b) =>
    marksOver(row, b).some((mark) =>
      row.byBuild ? mark !== "" : saysLocked(mark)
    )
  );

type Edited =
  | {
      readonly is: "made";
      readonly days: readonly Day[];
      readonly rows: readonly ChangedRow[];
      readonly marksFound: readonly MarkFound[];
    }
  /** The week is already as it leaves it: the same change sent again (CORE-6.26). */
  | { readonly is: "already" }
  /** Its day, its group or a cell isn't as its person saw it. */
  | { readonly is: "changed"; readonly at: CellAt }
  /** No screen sends this. */
  | { readonly is: "wrong"; readonly field: string }
  | { readonly is: "notSetUp"; readonly item: Item };

/** What setup calls a record now, or undefined when it has none. */
export type SetupName = (kind: Item["kind"], id: string) => string | undefined;

/**
 * The same, for a place that holds the whole of a camp's setup at once. A week holds no special events,
 * so a place that has them says them, and a cell may be given one (the screen's drawer offers them).
 */
export function setupNameIn(
  camp: CampWeek,
  events: readonly { readonly id: string; readonly name: string }[] = []
): SetupName {
  return (kind, id) => {
    const rows = {
      A: camp.activities,
      F: camp.fixedActivities,
      R: camp.recurringActivities,
      E: camp.electiveSets,
      D: [],
      S: events,
      T: []
    }[kind];
    return rows.find((one) => one.id === id)?.name;
  };
}

/** What is wrong with a run in itself, whatever the week holds. */
function wrongIn(
  { runs }: HandEdit,
  days: readonly Day[]
): { readonly is: "wrong"; readonly field: string } | null {
  const wrong = (field: string): { is: "wrong"; field: string } => ({
    is: "wrong",
    field
  });
  if (runs.length === 0) {
    return wrong("runs");
  }
  for (const [r, run] of runs.entries()) {
    const at = `runs[${String(r)}]`;
    const { timeBlocks, before, after, locked, leaves } = run;
    if (!days.some(({ date }) => date === run.date)) {
      return wrong(`${at}.date`);
    }
    if (
      timeBlocks.length === 0 ||
      [before, after, locked, leaves ?? locked].some(
        (list) => list.length !== timeBlocks.length
      )
    ) {
      return wrong(`${at}.timeBlocks`);
    }
    for (const [name, slots] of [
      ["before", before],
      ["after", after]
    ] as const) {
      const loose = slots.findIndex(
        (slot, i) =>
          carriesOn(slot) && ownerOf(slots[i - 1] ?? OPEN) !== ownerOf(slot)
      );
      if (loose !== -1) {
        return wrong(`${at}.${name}[${String(loose)}]`);
      }
    }
  }
  return null;
}

/**
 * Whether a cell's mark is as the person saw it. An edit asks only whether it is locked: a cell changed
 * by hand is anyone's to change. An Undo or Redo names the marks it leaves, so it asks for the whole
 * mark: a page that can't read "changed by hand" would otherwise take it off unseen, and the next build
 * the person's change with it.
 */
const isAsSeen = (now: Mark, saw: Mark, { leaves }: Run): boolean =>
  leaves === null ? saysLocked(now) === saysLocked(saw) : now === saw;

/** The cells of an edit's run whose mark now isn't the one its person saw, each with the one it `had`. */
const notSeen = (
  { date, group, timeBlocks, locked, leaves }: Run,
  now: readonly Mark[],
  had: readonly Mark[],
  first: number
): MarkFound[] =>
  leaves === null
    ? timeBlocks.flatMap((timeBlock, i) =>
        (now[first + i] ?? "") === (locked[i] ?? "")
          ? []
          : [{ date, group, timeBlock, mark: had[first + i] ?? "" }]
      )
    : [];

/** The first cell of a run that isn't as its person saw it, or null. `row`: its group's, as it is now. */
function changedCell(
  day: Day,
  at: NonNullable<ReturnType<typeof placeOf>>,
  { slots, locks }: Row,
  run: Run
): string | null {
  const differs = run.timeBlocks.findIndex(
    (_, i) =>
      slots[at.first + i] !== run.before[i] ||
      !isAsSeen(locks[at.first + i] ?? "", run.locked[i] ?? "", run)
  );
  if (differs !== -1) {
    return run.timeBlocks[differs] ?? "";
  }
  const next = at.first + run.timeBlocks.length;
  return carriesOn(slots[next] ?? OPEN) ? (day.blocks[next]?.id ?? "") : null;
}

/** Whether the week holds just what the change leaves, its locks too. */
function isDone(days: readonly Day[], { runs, items }: HandEdit): boolean {
  // Mostly it isn't, and its own cells say so for much less than making the whole of it twice.
  const isThere = runs.every((run) => {
    const day = days.find(({ date }) => date === run.date);
    const at = day === undefined ? null : placeOf(day, run);
    if (day === undefined || at === null) {
      return false;
    }
    const slots = slotsIn(day, at.g);
    return run.after.every((after, i) => slots[at.first + i] === after);
  });
  if (!isThere) {
    return false;
  }
  const back = runs
    .toReversed()
    .map((run) => ({ ...run, after: run.before, leaves: run.locked }));
  const was = withRuns(days, back, items);
  const again = withRuns(was, runs, items);
  return days.every((day, d) => {
    const other = again[d];
    return (
      other !== undefined &&
      day.groups.every(
        (_, g) =>
          JSON.stringify(rowIn(day, g)) === JSON.stringify(rowIn(other, g))
      )
    );
  });
}

/** The items an edit places, by the names they go by here; or the first there is no more. */
function itemsFor(
  days: readonly Day[],
  { runs }: HandEdit,
  setupName: SetupName
): BySlot | { readonly is: "notSetUp"; readonly item: Item } {
  const found = new Map<string, Item>();
  const onDay = new Map(days.map((day) => [day.date, bySlot(day.items)]));
  const anywhere = bySlot(days.flatMap((day) => day.items));
  for (const { date, after, leaves } of runs) {
    for (const slot of new Set(after.map(ownerOf))) {
      if (slot === OPEN || found.has(slot)) {
        continue;
      }
      const item = itemIn(slot);
      const name = item.id === null ? undefined : setupName(item.kind, item.id);
      const known =
        onDay.get(date)?.get(slot) ??
        (name === undefined ? undefined : { ...item, name }) ??
        (isSetTime(slot) ? anywhere.get(slot) : undefined) ??
        // Undo puts back what only a file or another screen had named: nothing here knows it. Only a
        // thing named, never one with a record that is gone (Apex: "That special event was not found").
        (leaves !== null && item.id === null ? item : undefined);
      if (known === undefined) {
        return { is: "notSetUp", item };
      }
      found.set(slot, known);
    }
  }
  return found;
}

/** A hand edit made on the week as it is now, or why it can't be. */
function handEdited(
  days: readonly Day[],
  edit: HandEdit,
  setupName: SetupName
): Edited {
  const wrong = wrongIn(edit, days);
  if (wrong !== null) {
    return wrong;
  }
  if (isDone(days, edit)) {
    return { is: "already" };
  }
  const items = itemsFor(days, edit, setupName);
  const open = days.map((day) => ({ day, now: new OpenDay(day) }));
  const marksFound: MarkFound[] = [];
  for (const run of edit.runs) {
    const its = open.find(({ day }) => day.date === run.date);
    const at = its === undefined ? null : placeOf(its.day, run);
    const timeBlock =
      its === undefined || at === null
        ? (run.timeBlocks[0] ?? "")
        : changedCell(its.day, at, its.now.row(at.g), run);
    if (its === undefined || at === null || timeBlock !== null) {
      return {
        is: "changed",
        at: { date: run.date, group: run.group, timeBlock: timeBlock ?? "" }
      };
    }
    marksFound.push(
      ...notSeen(
        run,
        its.now.row(at.g).locks,
        its.now.marksBefore(at.g),
        at.first
      )
    );
    its.now.put(
      at.g,
      rowAfter(its.now.row(at.g), at.first, run),
      "is" in items ? bySlot([]) : items
    );
  }
  if ("is" in items) {
    return items;
  }
  const now = open.map((one) => one.now.written());
  const rows = new Map(
    edit.runs.map(({ date, group }) => [`${date}|${group}`, { date, group }])
  );
  return {
    is: "made",
    days: now,
    marksFound,
    rows: [...rows.values()].map(({ date, group }) => {
      const d = days.findIndex((day) => day.date === date);
      const [before, after] = [days[d], now[d]];
      const g = before?.groups.findIndex(({ id }) => id === group) ?? -1;
      if (before === undefined || after === undefined || g === -1) {
        throw new Error("every run was found in the week");
      }
      return {
        date,
        group,
        timeBlocks: before.blocks.map(({ id }) => id),
        was: slotsIn(before, g),
        now: slotsIn(after, g),
        marks: marksIn(before, g),
        byBuild: false
      };
    })
  };
}

/**
 * Whether a Lock or Unlock reaches a placement or an Open cell. Never a set time (LOCK-1.3). Locking
 * more than one cell passes over the Open ones: keeping a cell empty is always a Lock on that one
 * (LOCK-1.2).
 */
export function isReached(
  slot: string,
  { lock, timeBlock }: Pick<LockChange, "lock" | "timeBlock">
): boolean {
  return !isSetTime(slot) && (!lock || timeBlock !== null || slot !== OPEN);
}

/** The days with a Lock or Unlock made, or null when it names no cell of them. */
export function withLockChange(
  days: readonly Day[],
  change: Pick<LockChange, "lock" | "date" | "group" | "timeBlock">
): readonly Day[] | null {
  const { lock, date, group, timeBlock } = change;
  if ((date ?? group) === null || (timeBlock !== null && !(date && group))) {
    return null;
  }
  let named = 0;
  const changed = days.map((day) => {
    if (date !== null && date !== day.date) {
      return day;
    }
    const open = new OpenDay(day);
    day.groups.forEach(({ id }, g) => {
      if (group !== null && group !== id) {
        return;
      }
      const { slots, locks } = open.row(g);
      const next = [...locks];
      day.blocks.forEach((block, b) => {
        if (timeBlock !== null && timeBlock !== block.id) {
          return;
        }
        named += 1;
        const at = placementAt(slots, b);
        if (isReached(at.slot, change)) {
          for (let i = at.first; i < at.first + at.length; i += 1) {
            next[i] = markOf(lock, saysByHand(next[i] ?? ""));
          }
        }
      });
      if (next.some((mark, b) => mark !== locks[b])) {
        open.put(g, { slots, locks: next }, bySlot([]));
      }
    });
    return open.written();
  });
  return named === 0 ? null : changed;
}

/**
 * The engine's notes without its reasons for cells a person changed since: what they left Open says
 * what the week as it stands shows. The floor's counts are the build's, so a hand edit drops it; a Lock, which changes no
 * cell, keeps it (ADR 0010).
 */
export function notesAfter(
  notes: Notes | null,
  runs: readonly Pick<Run, "date" | "group" | "timeBlocks">[]
): Notes | null {
  if (notes === null) {
    return null;
  }
  const changed = new Set(
    runs.flatMap(({ date, group, timeBlocks }) =>
      timeBlocks.map((block) => `${date}|${group}|${block}`)
    )
  );
  return {
    ...notes,
    floor: null,
    open: notes.open.filter(
      ([date, group, block]) => !changed.has(`${date}|${group}|${block}`)
    )
  };
}

/** A week as it is kept, and what setup calls things now. */
export interface KeptWeek {
  readonly days: readonly Day[];
  readonly option: number | null;
  readonly notes: Notes | null;
  /** The two parts of its `seen`. */
  readonly setup: string;
  readonly revision: string;
  readonly setupName: SetupName;
}

/** The core's one lock gate, about one group's day: which cell stays, or null (LOCK-4.13). */
export function lockGateRequest(row: ChangedRow): string {
  return JSON.stringify({
    call: "lockGate",
    was: row.was,
    now: row.now,
    locked: keptCells(row).map((one) => (one ? "1" : ""))
  });
}

/** The refusal of a change to a cell the gate says stays. */
export function lockedAt(
  row: ChangedRow,
  cell: number
): { readonly failure: Failure } {
  const isLocked = marksOver(row, cell).some(saysLocked);
  return refused(isLocked ? "cellLocked" : "cellByHand", {
    day: row.date,
    group: row.group,
    timeBlock: row.timeBlocks[cell] ?? ""
  });
}

/**
 * What a change by hand makes of a kept week, for whichever place keeps it: why it can't be made, or
 * the days and notes to keep. `days` is the very list given when there is nothing to write: it was
 * done already. `gate` are the rows the lock gate must let through before anything is kept.
 */
export function savedByHand(
  kept: KeptWeek,
  change: HandEdit | LockChange
):
  | { readonly failure: Failure }
  | {
      readonly days: readonly Day[];
      readonly notes: Notes | null;
      readonly gate: readonly ChangedRow[];
      /** For the answer: the marks the edit's sender didn't see (Saved). */
      readonly marksFound: readonly MarkFound[];
    } {
  const { days, notes, option, revision, setupName } = kept;
  const about = { program: change.program, week: change.week };
  if (option === null) {
    return refused("notBuiltYet", about);
  }
  if (change.what === "locks") {
    const after = withLockChange(days, change);
    if (after === null) {
      return refused("notThisWeek", { field: "timeBlock" });
    }
    if (after.every((day, d) => day === days[d])) {
      return { days, notes, gate: [], marksFound: [] };
    }
    return change.seen.split(".")[1] === revision
      ? { days: after, notes, gate: [], marksFound: [] }
      : changedSince("weekChangedSince", about);
  }
  const made = handEdited(days, change, setupName);
  switch (made.is) {
    case "already":
      return { days, notes, gate: [], marksFound: [] };
    case "changed": {
      const { date, group, timeBlock } = made.at;
      return changedSince("cellChangedSince", { day: date, group, timeBlock });
    }
    case "wrong":
      return refused("notThisWeek", { field: made.field });
    case "notSetUp":
      return refused("notSetUp", {
        activity: made.item.id ?? made.item.name,
        kind: made.item.kind
      });
    case "made":
      return {
        days: made.days,
        marksFound: made.marksFound,
        notes: notesAfter(notes, change.runs),
        // An Undo or Redo is the person's own step again: only it passes a lock (LOCK-5.2).
        gate: change.runs.some(({ leaves }) => leaves === null)
          ? made.rows.filter((row) => keptCells(row).includes(true))
          : []
      };
  }
}

/**
 * The `seen` a change by hand is answered with. Unless the week and its setup were just as its sender
 * had read them, its own goes back: something else is there that they haven't seen.
 */
export function seenAfter(
  { setup, revision }: Pick<KeptWeek, "setup" | "revision">,
  seen: string,
  next: string
): string {
  return seen === `${setup}.${revision}` ? `${setup}.${next}` : seen;
}
