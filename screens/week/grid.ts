/**
 * One day of a week as its grid shows it: names across the top, times down the side, one cell for
 * each placement. The same rules as today's Daily View (force-app/main/default/lwc/scheduleViews and
 * scheduleGrid, a grid that can't be edited); how a cell looks is each page's own.
 */
import type { CampWeek, Day, Item } from "../records/records.ts";
import type { CampWords, Term } from "./camp-words.ts";
import type { DayName } from "./days.ts";

export interface ShownColumn {
  /** "Bunk 1", or "Bunk 1 (Seniors)" where two groups share a name (DIV-1.4). */
  readonly label: string;
  /** Those two apart, for a narrow heading; null when the name says enough. */
  readonly twin: { readonly name: string; readonly division: string } | null;
  /** No longer in setup. */
  readonly removed: boolean;
}

export interface ShownRow {
  /** "9:00–9:45" */
  readonly time: string;
  /** What a screen reader hears: "Period 1, 9:00 AM – 9:45 AM". */
  readonly said: string;
  /** No longer in setup. */
  readonly removed: boolean;
  /** Every group has the same set time in it (Lunch): one low cell across them all. */
  readonly slim: boolean;
}

export type CellKind =
  | "activity"
  /** A fixed or recurring activity. */
  | "setTime"
  | "elective"
  | "event"
  /** Noted from a file by its name only. */
  | "notSetUp"
  | "open"
  /** The group isn't at camp then. */
  | "away"
  /** Kept empty on purpose. */
  | "lockedEmpty";

export interface ShownCell {
  /** Where it starts, counted from 0, and how many it covers. */
  readonly row: number;
  readonly rows: number;
  readonly column: number;
  readonly columns: number;
  readonly kind: CellKind;
  readonly text: string;
  /** More than the text, for the pointer: "Lunch: Fixed activity". */
  readonly title: string;
  /** Said after the text by a screen reader; null when there is nothing to add. */
  readonly note: string | null;
  /** A person locked it. */
  readonly locked: boolean;
  readonly removed: boolean;
  /** The same for each cell of one activity; null for anything else. */
  readonly activity: string | null;
}

export interface ShownDay {
  readonly date: string;
  readonly name: DayName;
  readonly columns: readonly ShownColumn[];
  readonly rows: readonly ShownRow[];
  readonly cells: readonly ShownCell[];
}

/** Whether a group with this availability is at camp in that part of the day: the core's rule. */
export type AtCamp = (
  availability: CampWeek["groups"][number]["availability"],
  partOfDay: CampWeek["timeBlocks"][number]["partOfDay"]
) => boolean;

const TERM_OF: Readonly<Record<Item["kind"], Term>> = {
  A: "Activity",
  F: "FixedActivity",
  R: "RecurringActivity",
  E: "ElectiveSet",
  D: "SpecialDay",
  S: "SpecialEvent",
  T: "Trip"
};

function clock(time: string): {
  readonly short: string;
  readonly half: string;
} {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return {
    short: `${String(hours % 12 || 12)}:${String(minutes).padStart(2, "0")}`,
    half: hours < 12 ? "AM" : "PM"
  };
}

function rowOf(block: Day["blocks"][number], removed: boolean): ShownRow {
  const [from, to] = [clock(block.startTime), clock(block.endTime)];
  const range = `${from.short} ${from.half} – ${to.short} ${to.half}`;
  // A block saved without a name is named by its times: said once.
  const said = block.name === range ? range : `${block.name}, ${range}`;
  return {
    time: `${from.short}–${to.short}`,
    said: removed ? `${said} (removed)` : said,
    removed,
    slim: false
  };
}

/** Each group's name in the week, with its division where two share one. */
function columnNames(week: CampWeek): Map<string, ShownColumn["twin"]> {
  const names = new Map<string, string>();
  for (const { id, name } of week.schedule.days.flatMap((day) => day.groups)) {
    names.set(id, names.get(id) ?? name);
  }
  const divisions = new Map(week.divisions.map((one) => [one.id, one]));
  const divisionOf = new Map(
    week.groups.map(({ id, division }) => [id, divisions.get(division)])
  );
  const all = [...names.values()];
  return new Map(
    [...names].map(([id, name]) => {
      const division = divisionOf.get(id);
      const shared = all.filter((one) => one === name).length > 1;
      return [
        id,
        shared && division !== undefined && !division.noDivision
          ? { name, division: division.name }
          : null
      ];
    })
  );
}

/** Each group as every line about it names it, by id. */
export function groupNames(week: CampWeek): Map<string, string> {
  return new Map(
    [...columnNames(week)].flatMap(([id, twin]) =>
      twin === null ? [] : [[id, `${twin.name} (${twin.division})`]]
    )
  );
}

/** What is placed in one group's day: each placement or Open cell, where it starts and its length. */
function placed(
  day: Day,
  g: number
): {
  readonly row: number;
  readonly rows: number;
  readonly item: Item | null;
}[] {
  const found: { row: number; rows: number; item: Item | null }[] = [];
  const cells = (day.rows[g] ?? "").split(",");
  day.blocks.forEach((_, row) => {
    const cell = cells[row] ?? "";
    const before = found.at(-1);
    if (cell === "^" && before !== undefined && before.item !== null) {
      before.rows += 1;
    } else {
      found.push({ row, rows: 1, item: day.items[Number(cell) - 1] ?? null });
    }
  });
  return found;
}

type Look = Pick<
  ShownCell,
  "kind" | "text" | "title" | "note" | "removed" | "activity"
>;

function lookOf(
  item: Item,
  words: CampWords,
  isSetUp: (item: Item) => boolean
): Look {
  const { id, kind, name: text } = item;
  const what = words.one(TERM_OF[kind]);
  const shown = { text, title: `${text}: ${what}`, activity: null };
  if (id === null && !["A", "F", "R"].includes(kind)) {
    return {
      ...shown,
      kind: "notSetUp",
      title: `${shown.title}, not set up in Shoresh yet`,
      note: "not set up yet",
      removed: false
    };
  }
  const removed = !isSetUp(item);
  const rest = { ...shown, removed, note: removed ? "(removed)" : null };
  switch (kind) {
    case "S":
      return { ...rest, kind: "event" };
    case "E":
      return { ...rest, kind: "elective" };
    case "F":
    case "R":
      return { ...rest, kind: "setTime" };
    case "A":
      return { ...rest, kind: "activity", title: text, activity: id ?? text };
    case "D":
    case "T":
      return { ...rest, kind: "activity" };
  }
}

const EMPTY = { note: null, removed: false, activity: null };
const OPEN: Look = { ...EMPTY, kind: "open", text: "Open", title: "Open" };
const LOCKED_EMPTY: Look = {
  ...EMPTY,
  kind: "lockedEmpty",
  text: "Locked empty",
  title: "Locked empty"
};

function sameLook(a: ShownCell, b: ShownCell): boolean {
  return (
    a.text === b.text &&
    a.title === b.title &&
    a.locked === b.locked &&
    a.removed === b.removed
  );
}

/** Whether a row is one set time for every group and nothing else. */
function isSlim(row: number, columns: number, cells: ShownCell[]): boolean {
  const here = cells.filter(
    (cell) => cell.row <= row && row < cell.row + cell.rows
  );
  const [first] = here;
  return (
    first !== undefined &&
    here.length === columns &&
    here.every(
      (cell) =>
        cell.kind === "setTime" && cell.rows === 1 && sameLook(cell, first)
    )
  );
}

/** Cells side by side that are one thing, drawn as one: a slim row's, an event's, an elective's. */
function joined(
  cells: readonly { readonly cell: ShownCell; readonly joins: string | null }[]
): ShownCell[] {
  const drawn: { cell: ShownCell; joins: string | null }[] = [];
  const inOrder = cells.toSorted(
    (a, b) => a.cell.row - b.cell.row || a.cell.column - b.cell.column
  );
  for (const { cell, joins } of inOrder) {
    const before = drawn.at(-1);
    if (
      before !== undefined &&
      joins !== null &&
      before.joins === joins &&
      before.cell.row === cell.row &&
      before.cell.rows === cell.rows &&
      before.cell.locked === cell.locked &&
      before.cell.column + before.cell.columns === cell.column
    ) {
      before.cell = { ...before.cell, columns: before.cell.columns + 1 };
    } else {
      drawn.push({ cell, joins });
    }
  }
  return drawn.map(({ cell }) => cell);
}

export function shownDays(
  week: CampWeek,
  words: CampWords,
  dayName: (date: string) => DayName,
  atCamp: AtCamp
): ShownDay[] {
  const twins = columnNames(week);
  const groups = new Map(week.groups.map((group) => [group.id, group]));
  const blocks = new Map(week.timeBlocks.map((block) => [block.id, block]));
  const setUp: Partial<Record<Item["kind"], ReadonlySet<string>>> = {
    A: new Set(week.activities.map(({ id }) => id)),
    F: new Set(week.fixedActivities.map(({ id }) => id)),
    R: new Set(week.recurringActivities.map(({ id }) => id)),
    E: new Set(week.electiveSets.map(({ id }) => id))
  };
  // Special days, events and trips aren't among the records yet, so nothing says one is gone.
  const isSetUp = ({ kind, id }: Item): boolean =>
    id === null || (setUp[kind]?.has(id) ?? true);
  return week.schedule.days.map((day) => {
    const cells = day.groups.flatMap((group, g) => {
      const locks = (day.locks[g] ?? "").split(",");
      const availability = groups.get(group.id)?.availability;
      return placed(day, g).map(({ row, rows, item }) => {
        const locked = locks.slice(row, row + rows).includes("1");
        const part = blocks.get(day.blocks[row]?.id ?? "")?.partOfDay;
        const away =
          item === null &&
          availability !== undefined &&
          part !== undefined &&
          !atCamp(availability, part);
        const look: Look =
          item !== null
            ? lookOf(item, words, isSetUp)
            : away
              ? {
                  ...EMPTY,
                  kind: "away",
                  text: "Not at camp",
                  title: `${group.name}: not at camp`
                }
              : locked
                ? LOCKED_EMPTY
                : OPEN;
        const cell: ShownCell = {
          ...look,
          row,
          rows,
          column: g,
          columns: 1,
          locked
        };
        const joins =
          item !== null && (look.kind === "event" || look.kind === "elective")
            ? `${item.kind}:${item.id ?? ""}`
            : null;
        return { cell, joins };
      });
    });
    const all = cells.map(({ cell }) => cell);
    const rows = day.blocks.map((block, row) => ({
      ...rowOf(block, !blocks.has(block.id)),
      slim: isSlim(row, day.groups.length, all)
    }));
    return {
      date: day.date,
      name: dayName(day.date),
      columns: day.groups.map(({ id, name }) => {
        const twin = twins.get(id) ?? null;
        return {
          label: twin === null ? name : `${twin.name} (${twin.division})`,
          twin,
          removed: !groups.has(id)
        };
      }),
      rows,
      cells: joined(
        cells.map(({ cell, joins }) => ({
          cell,
          joins: rows[cell.row]?.slim === true ? "slim" : joins
        }))
      )
    };
  });
}
