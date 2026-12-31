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
import type { Answer, Saving } from "./failure.ts";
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
  orBlank,
  orNull,
  record,
  recordAnd,
  text,
  typed,
  whole,
  yes,
  type Of,
  type Shape
} from "./shape.ts";
import type { WeeksFollowed } from "../setup/weeks-follow.ts";
import { plan } from "./plan.ts";

export interface CampSetup {
  read(what: SetupToRead): Promise<Answer<OpenedSetup>>;
  /** How many schedules a row is in, or would take with it: what deleting it asks about first. */
  uses(of: UsesToRead): Promise<Answer<Uses>>;
  save(change: SetupChange): Promise<Saving<SetupSaved>>;
  /** Starts a program's week from blank. One already started stays as it is. */
  startWeek(week: WeekToStart): Promise<Saving<WeekStarted>>;
}

/** Setup kept where the screen runs: a save's answer is always read (`RecordsKeptHere`). */
export interface SetupKeptHere extends CampSetup {
  save(change: SetupChange): Promise<Answer<SetupSaved>>;
  startWeek(week: WeekToStart): Promise<Answer<WeekStarted>>;
}

const ofProgram = { program: id };
const length = orNull(whole(1, 99));

/** The longest note Salesforce takes (`Notes__c` of each kind that has one; a test reads them). */
export const MOST_NOTES = 32_768;

/** What a special day and a special event both have (ADR 0014). */
const specialItem = {
  id,
  name,
  notes: orNull(text(MOST_NOTES)),
  /** None until its schedule is first saved. */
  plan: orNull(plan),
  sortOrder: order
};

/** What a fixed and a recurring activity both have beside what a week needs of them. */
const setTime = {
  ...ofProgram,
  /** Where it starts. A kept one may have none only if it was made before these were kept. */
  timeBlock: orNull(id),
  /** Where it ends: worked out from its length whenever that or its start changes. */
  lastTimeBlock: orNull(id),
  length
};

/**
 * Every kind of row setup has, as it is kept. A row is found by its `id`; a camp word by its `term`.
 * A program's week (`setupKinds`) needs only some of a row's fields: the others are here.
 */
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
  fixedActivities: recordAnd(setupKinds.fixedActivities, {
    ...setTime,
    /** CORE-3.7: on `earlyDay` it starts this many time blocks before its own. */
    earlyBlocks: orNull(whole(0, 99)),
    earlyDay: orNull(weekday)
  }),
  recurringActivities: recordAnd(setupKinds.recurringActivities, {
    ...setTime,
    days: list(weekday, 7)
  }),
  /** ELECT-7.1, 7.5: a set's time is a time block, a later last one for a double period, its days. */
  electiveSets: recordAnd(setupKinds.electiveSets, {
    timeBlock: orNull(id),
    lastTimeBlock: orNull(id),
    days: list(weekday, 7)
  }),
  offerings: recordAnd(setupKinds.offerings, {
    minimumToRun: orNull(whole(1, 99999))
  }),
  /** Who a recurring activity or an elective set is for: a division or a group. None: everyone. */
  whoRows: record({
    id,
    recurringActivity: orNull(id),
    electiveSet: orNull(id),
    division: orNull(id),
    group: orNull(id)
  }),
  weekExceptions: recordAnd(setupKinds.weekExceptions, { week: id }),
  specialDays: record(specialItem),
  specialEvents: record({ ...specialItem, location: orNull(id) }),
  /** One special day or one special event on a day of a week, by weekday: the week's dates may move. */
  specialDates: record({
    id,
    week: id,
    day: weekday,
    specialDay: orNull(id),
    specialEvent: orNull(id)
  })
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
 * Rows as they are sent. What a person types may be blank, too long or too small: `setup/`'s rules
 * say so in the camp's own words, and none of it is ever kept (setup-plan.ts).
 */
const named = { name: typed };
const withNotes = { notes: orNull(typed) };
const count = (most: number): Shape<number | null> =>
  orNull(whole(-most, most));
const sentKinds = {
  ...rowKinds,
  seasons: recordAnd(rowKinds.seasons, {
    ...named,
    startDate: orBlank(date),
    endDate: orBlank(date)
  }),
  campWords: recordAnd(rowKinds.campWords, { singular: typed, plural: typed }),
  programs: recordAnd(rowKinds.programs, named),
  weeks: recordAnd(rowKinds.weeks, {
    ...named,
    startDate: orBlank(date),
    endDate: orBlank(date)
  }),
  divisions: recordAnd(rowKinds.divisions, named),
  groups: recordAnd(rowKinds.groups, named),
  /** One with no name is named by its times; one with no part of day gets its start's (PROG-1.4). */
  timeBlocks: recordAnd(rowKinds.timeBlocks, {
    name: orNull(typed),
    startTime: orBlank(clock),
    endTime: orBlank(clock),
    partOfDay: orNull(oneOf("Morning", "Afternoon"))
  }),
  locations: recordAnd(rowKinds.locations, {
    ...named,
    groupsThatFit: count(9999),
    area: orNull(typed)
  }),
  activities: recordAnd(rowKinds.activities, {
    ...named,
    length: count(99),
    timesPerWeekMin: count(99),
    timesPerWeekMax: count(99),
    groupsAtOnce: count(999),
    earlyWeekCount: count(99)
  }),
  staffMembers: recordAnd(rowKinds.staffMembers, named),
  fixedActivities: recordAnd(rowKinds.fixedActivities, {
    ...named,
    length: count(99)
  }),
  recurringActivities: recordAnd(rowKinds.recurringActivities, {
    ...named,
    length: count(99)
  }),
  electiveSets: recordAnd(rowKinds.electiveSets, named),
  offerings: recordAnd(rowKinds.offerings, {
    seats: count(99999),
    minimumToRun: count(99999)
  }),
  specialDays: recordAnd(rowKinds.specialDays, { ...named, ...withNotes }),
  specialEvents: recordAnd(rowKinds.specialEvents, { ...named, ...withNotes })
};
export type SentRow<K extends Kind> = Of<(typeof sentKinds)[K]>;

/**
 * The ways a row may be sent, always whole: every field, as it should be. `change` and `putBack` need
 * it there, the others need it not to be. Three keep what the rules for a person's own change would
 * redo or refuse (Apex `SetupWrite`):
 * - `putBack`, by an Undo only (rule 3): where a fixed or recurring activity ends is as sent, not worked
 *   out again, and an activity keeps its rain plan, even one made outdoors since.
 * - `bringBack`, by an Undo only: the same for a row that was taken out.
 * - `copy`, an activity in a season being made as a copy of another (rule 2): its rain plan too.
 */
export type SentChange = {
  readonly [K in Kind]: {
    readonly do:
      | "add"
      | "change"
      | "putBack"
      | "bringBack"
      | (K extends "activities" ? "copy" : never);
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
  do: oneOf("add", "change", "putBack", "bringBack"),
  kind: aKind,
  row: (row: unknown) => row
});
const copies = record({
  do: oneOf("copy"),
  kind: oneOf("activities"),
  row: (row: unknown) => row
});
const deletes = record({ do: oneOf("delete"), kind: aKind, id });
const rowChange: Shape<RowChange> = (value, at) => {
  if (hasField(value, "id")) {
    return deletes(value, at);
  }
  const isCopy =
    hasField(value, "do") && (value as { do: unknown }).do === "copy";
  const { row, ...put } = (isCopy ? copies : puts)(value, at);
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

const moved = list(
  record({
    week: id,
    wasStart: date,
    wasEnd: date,
    startDate: date,
    endDate: date
  }),
  MANY
);
/** The sentence that says it, in the camp's words. */
const said = text(100_000);

/** What the season's weeks did when a program's days changed (WEEK-2.7, setup/weeks-follow.ts). */
const weeksFollowed: Shape<WeeksFollowed & { readonly said: string }> = (
  value,
  at
) => {
  if (hasField(value, "moved")) {
    return record({ moved, said })(value, at);
  }
  return hasField(value, "week")
    ? record({ left: oneOf("dayHeld"), week: id, said })(value, at)
    : record({
        left: oneOf("otherCount"),
        now: whole(0, MANY),
        would: whole(0, MANY),
        said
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
