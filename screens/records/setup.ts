/**
 * A season's setup: the doorway a screen reads and saves it through, beside `CampRecords`
 * (records.ts), wherever the camp keeps it. Each place brings only where its rows are kept
 * (`SetupKept`, setup-store.ts); what a save does is written once, for every place.
 *
 * What every place keeps to, and `test/setup-cases.ts` holds it to:
 * - A save is all or none, and what goes with a deleted row goes in the same save.
 * - A save carries the `seen` of the read it was made from. If anything in the season's setup or the
 *   camp's words changed since, it is refused (`setupChangedSince`) and nothing is written.
 * - The same save sent again gets the same answer and changes nothing, so sending again after
 *   `noAnswer` is always safe. A place may forget an old save: it is then refused, never done twice.
 * - No row is left pointing at one that isn't there.
 * - A week already started or built is never changed by a change to setup. It goes only with its week
 *   or its program.
 */
import type { Answer } from "./failure.ts";
import {
  campWord,
  MANY,
  name,
  order,
  season,
  seen,
  setupKinds,
  weekday
} from "./records.ts";
import {
  clock,
  date,
  hasField,
  id,
  list,
  oneOf,
  orNull,
  record,
  recordAnd,
  whole,
  yes,
  type Of,
  type Shape
} from "./shape.ts";
import type { WeeksFollowed } from "../setup/weeks-follow.ts";

export interface CampSetup {
  read(what: SetupToRead): Promise<Answer<OpenedSetup>>;
  /** How many schedules a row is in, or would take with it: what deleting it asks about first. */
  uses(of: UsesToRead): Promise<Answer<Uses>>;
  save(change: SetupChange): Promise<Answer<SetupSaved>>;
  /** Starts a program's week from blank. One already started stays as it is. */
  startWeek(week: WeekToStart): Promise<Answer<WeekStarted>>;
}

const ofProgram = { program: id };

/** Every kind of row setup has, as it is kept. A row is found by its `id`; a camp word by its `term`. */
export const rowKinds = {
  seasons: season,
  /** The camp's, not one season's: they are read and saved with any season of it. */
  campWords: campWord,
  programs: record({ id, name, days: list(weekday, 7), sortOrder: order }),
  weeks: record({ id, name, startDate: date, endDate: date, sortOrder: order }),
  divisions: recordAnd(setupKinds.divisions, ofProgram),
  groups: setupKinds.groups,
  timeBlocks: recordAnd(setupKinds.timeBlocks, ofProgram),
  locations: setupKinds.locations,
  activities: setupKinds.activities,
  eligibilities: setupKinds.eligibilities,
  offTimes: setupKinds.offTimes,
  staffMembers: setupKinds.staffMembers,
  leaders: setupKinds.leaders,
  fixedActivities: recordAnd(setupKinds.fixedActivities, ofProgram),
  recurringActivities: recordAnd(setupKinds.recurringActivities, ofProgram),
  electiveSets: setupKinds.electiveSets,
  offerings: setupKinds.offerings,
  weekExceptions: recordAnd(setupKinds.weekExceptions, { week: id })
};
export type Kind = keyof typeof rowKinds;
export type RowOf<K extends Kind> = Of<(typeof rowKinds)[K]>;

/** Every kind, each after the kinds it points at. */
export const KINDS = Object.keys(rowKinds) as readonly Kind[];

/** The kinds a season holds a list of: all but itself. */
export type ListKind = Exclude<Kind, "seasons">;
export const LIST_KINDS = KINDS.filter(
  (kind): kind is ListKind => kind !== "seasons"
);

const lists = Object.fromEntries(
  LIST_KINDS.map((kind) => [kind, list(rowKinds[kind] as Shape<object>, MANY)])
) as unknown as { readonly [K in ListKind]: Shape<RowOf<K>[]> };

/** One season's whole setup: every program and week of it. */
export const seasonSetup = record({ season, ...lists });
export type SeasonSetup = Of<typeof seasonSetup>;

export const setupToRead = record({ what: oneOf("setup"), season: id });
export type SetupToRead = Of<typeof setupToRead>;

export const openedSetup = record({ season, ...lists, seen });
export type OpenedSetup = Of<typeof openedSetup>;

export const usesToRead = record({
  what: oneOf("uses"),
  season: id,
  kind: oneOf("groups", "activities", "programs", "weeks"),
  id
});
export type UsesToRead = Of<typeof usesToRead>;
export const uses = record({ schedules: whole(0, 1_000_000) });
export type Uses = Of<typeof uses>;

/**
 * A time block as it is sent: one with no name is named by its times, and one with no part of day
 * gets the one its start is in (PROG-1.4).
 */
const sentTimeBlock = record({
  id,
  program: id,
  name: orNull(name),
  startTime: clock,
  endTime: clock,
  partOfDay: orNull(oneOf("Morning", "Afternoon")),
  sortOrder: order
});
const sentKinds = { ...rowKinds, timeBlocks: sentTimeBlock };
export type SentRow<K extends Kind> = Of<(typeof sentKinds)[K]>;

/** A row added or changed is sent whole: every field, as it should be. */
export type SentChange = {
  readonly [K in Kind]: {
    readonly do: "add" | "change";
    readonly kind: K;
    readonly row: SentRow<K>;
  };
}[Kind];

export type RowChange =
  | SentChange
  /** `id`: a camp word's is its term. What only makes sense with the row goes with it. */
  | { readonly do: "delete"; readonly kind: Kind; readonly id: string };

const aKind = oneOf(...KINDS);
const puts = record({
  do: oneOf("add", "change"),
  kind: aKind,
  row: (row: unknown) => row
});
const deletes = record({ do: oneOf("delete"), kind: aKind, id });
const rowChange: Shape<RowChange> = (value, at) => {
  if (hasField(value, "id")) {
    return deletes(value, at);
  }
  const { row, ...put } = puts(value, at);
  // The row is read as its own kind's, so the pair is one of SentChange's.
  return {
    ...put,
    row: sentKinds[put.kind](row, `${at}.row`)
  } as unknown as SentChange;
};

/** Rows to add, change or delete in one season, all or none. Their order makes no difference. */
export const setupChange = record({
  what: oneOf("setup"),
  /** A new season's own id, made by whoever makes the season, as every new row's is. */
  season: id,
  /** Null only for a season that isn't there yet, whose own row is then among the added. */
  seen: orNull(seen),
  rows: list(rowChange, MANY)
});
export type SetupChange = Of<typeof setupChange>;

/** What the season's weeks did when a program's days changed (WEEK-2.7, setup/weeks-follow.ts). */
const weeksFollowed: Shape<WeeksFollowed> = (value, at) => {
  if (hasField(value, "moved")) {
    return record({
      moved: list(
        record({
          week: id,
          wasStart: date,
          wasEnd: date,
          startDate: date,
          endDate: date
        }),
        MANY
      )
    })(value, at);
  }
  return hasField(value, "week")
    ? record({ left: oneOf("dayHeld"), week: id })(value, at)
    : record({
        left: oneOf("otherCount"),
        now: whole(0, MANY),
        would: whole(0, MANY)
      })(value, at);
};

export const setupSaved = record({
  /** The setup as this save left it; null when it deleted the season. */
  seen: orNull(seen),
  weeksFollowed: orNull(weeksFollowed)
});
export type SetupSaved = Of<typeof setupSaved>;

export const weekToStart = record({
  what: oneOf("startWeek"),
  season: id,
  program: id,
  week: id
});
export type WeekToStart = Of<typeof weekToStart>;

/** False: the week had been started already, and is as it was. */
export const weekStarted = record({ started: yes });
export type WeekStarted = Of<typeof weekStarted>;
