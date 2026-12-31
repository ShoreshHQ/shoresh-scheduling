/**
 * Camp records: the one doorway a screen reads and saves a camp's records through, wherever the
 * camp keeps them. Each place brings its own adapter (`web.ts` for a camp on Cloudflare); a screen
 * never learns which.
 *
 * What every adapter keeps to, and `test/cases.ts` holds it to:
 * - A save is all or none.
 * - A save carries the `seen` of the read it was made from. A built week is refused
 *   (`changedSince`), and nothing is written, if the week or the season's setup changed since; a
 *   lock, if the week did.
 * - A hand edit is refused so only if a cell it touches, or that cell's lock, isn't as its person
 *   saw it: two people can change the same day at once. Setup never refuses one (GEN-9.9). What is
 *   locked stays (LOCK-4.13).
 * - The same save sent again is answered `saved` again and changes nothing, so sending again after
 *   `noAnswer` is always safe. It gets its own `seen` back, as others may have changed the week since.
 * - Nothing is thrown: what went wrong is a `Failure`.
 * - A save the camp answered as done is never a `Failure`, though its answer can't be read
 *   (`unshown`, CORE-6.25).
 */
import type { Answer, Saving } from "./failure.ts";
import {
  clock,
  date,
  id,
  kindsOf,
  list,
  matching,
  nothing,
  oneOf,
  orNull,
  record,
  recordAnd,
  text,
  texts,
  whole,
  yes,
  type Of,
  type Shape
} from "./shape.ts";
import { MARKS } from "./slots.ts";

export interface CampRecords {
  read(what: WhatToRead): Promise<Answer<OpenedWeek>>;
  save(change: Change): Promise<Saving<Saved>>;
}

/** Records kept where the screen runs: nothing lies between them, so a save's answer is always read. */
export interface RecordsKeptHere extends CampRecords {
  save(change: Change): Promise<Answer<Saved>>;
}

/**
 * 255, not Salesforce's 80 for a name (`MOST_NAME`, which `screens/setup` refuses over): a name noted
 * from an imported file, with no record behind it yet (an item `item`), keeps what the file said, and
 * a record read from Salesforce is never longer than 80.
 */
export const name = text(255);
export const order = orNull(whole(0, 9999));
export const weekday = oneOf(
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
);
/**
 * No camp has this many of anything: 500 groups each named for 200 activities, the longest list
 * there is, is as many. It only stops a runaway request, which its size stops sooner.
 */
export const MANY = 100_000;

/** The most days one week holds: a year. The core has no limit of its own; a request's bytes stop it sooner. */
export const MOST_DAYS = 366;

/** One program's week, with everything Generate needs. */
export const whatToRead = record({
  what: oneOf("week"),
  season: id,
  program: id,
  week: id
});
export type WhatToRead = Of<typeof whatToRead>;

/** The season's setup, each kind of record in Shoresh's own terms (docs/conversion/GLOSSARY.md). */
export const setupKinds = {
  divisions: record({ id, name, noDivision: yes, sortOrder: order }),
  groups: record({
    id,
    name,
    division: id,
    availability: oneOf("AllDay", "MorningOnly", "AfternoonOnly"),
    sortOrder: order
  }),
  timeBlocks: record({
    id,
    name,
    startTime: clock,
    endTime: clock,
    partOfDay: oneOf("Morning", "Afternoon"),
    sortOrder: order
  }),
  locations: record({
    id,
    name,
    groupsThatFit: orNull(whole(1, 9999)),
    area: orNull(text(80)),
    sortOrder: order
  }),
  activities: record({
    id,
    name,
    location: orNull(id),
    length: orNull(whole(1, 99)),
    timesPerWeekMin: orNull(whole(0, 99)),
    timesPerWeekMax: orNull(whole(0, 99)),
    noWeeklyMax: yes,
    groupsAtOnce: orNull(whole(1, 999)),
    noGroupLimit: yes,
    sameDivisionOnly: yes,
    priority: orNull(oneOf("High", "Low")),
    earlyWeekCount: orNull(whole(1, 99)),
    earlyWeekByDay: orNull(weekday),
    outdoor: yes,
    rainPlan: orNull(id),
    sortOrder: order
  }),
  /** Who can do an activity: a division or a group. None: everyone (CORE-3.5). */
  eligibilities: record({
    id,
    activity: id,
    division: orNull(id),
    group: orNull(id)
  }),
  /**
   * When an activity doesn't run: one box of its When it runs grid, a time block on a day. Both are
   * always there: today's setup can't make a row with only one (ActivityOffTimes), so none is kept.
   */
  offTimes: record({
    id,
    activity: id,
    day: weekday,
    timeBlock: id
  }),
  staffMembers: record({ id, name, sortOrder: order }),
  leaders: record({ id, activity: id, staffMember: id }),
  fixedActivities: record({ id, name, location: orNull(id), sortOrder: order }),
  recurringActivities: record({
    id,
    name,
    location: orNull(id),
    sortOrder: order
  }),
  electiveSets: record({ id, name }),
  offerings: record({
    id,
    electiveSet: id,
    activity: id,
    proposed: yes,
    seats: orNull(whole(0, 99999)),
    noSeatLimit: yes
  }),
  /** What is off this week: exactly one of these. A group off is away. */
  weekExceptions: record({
    id,
    activity: orNull(id),
    location: orNull(id),
    group: orNull(id),
    fixedActivity: orNull(id),
    recurringActivity: orNull(id)
  })
};

const kinds = {
  divisions: list(setupKinds.divisions, MANY),
  groups: list(setupKinds.groups, MANY),
  timeBlocks: list(setupKinds.timeBlocks, MANY),
  locations: list(setupKinds.locations, MANY),
  activities: list(setupKinds.activities, MANY),
  eligibilities: list(setupKinds.eligibilities, MANY),
  offTimes: list(setupKinds.offTimes, MANY),
  staffMembers: list(setupKinds.staffMembers, MANY),
  leaders: list(setupKinds.leaders, MANY),
  fixedActivities: list(setupKinds.fixedActivities, MANY),
  recurringActivities: list(setupKinds.recurringActivities, MANY),
  electiveSets: list(setupKinds.electiveSets, MANY),
  offerings: list(setupKinds.offerings, MANY),
  weekExceptions: list(setupKinds.weekExceptions, MANY)
};

/**
 * What a day's cells point at: an Activity, a Fixed or Recurring activity, an Elective set, a
 * special Day, a Special event or a Trip. No id: noted from a file by name only, not set up yet.
 */
export const item = record({
  kind: oneOf("A", "F", "R", "E", "D", "S", "T"),
  id: orNull(id),
  name
});
export type Item = Of<typeof item>;

/** What one cell holds, by itself (slots.ts): nothing, `A:swim`, or `^A:swim` carrying on. */
const slot = matching(/^(?:\^?[AFREDST][:=][^]{1,255})?$/);
/** The same for one that holds something, and doesn't carry on. */
export const startingSlot = matching(/^[AFREDST][:=][^]{1,255}$/);

/**
 * One group's cells in a day, by comma, one per time block: nothing is Open, `3` is the day's third
 * item, `^` carries on from the cell before.
 */
const row = matching(/^(?:\^|[1-9]\d{0,5})?(?:,(?:\^|[1-9]\d{0,5})?)*$/);

/** What Generate writes in a day. The day's time blocks, groups and locks are never sent. */
export const dayCells = record({
  date,
  items: list(item, MANY),
  rows: list(row, MANY)
});
export type DayCells = Of<typeof dayCells>;

export const day = record({
  date,
  /** The time blocks and groups the day was started with, as they were then. */
  blocks: list(record({ id, name, startTime: clock, endTime: clock }), MANY),
  groups: list(record({ id, name }), MANY),
  items: list(item, MANY),
  rows: list(row, MANY),
  /** Like `rows`: each cell's mark (slots.ts). An empty list: nothing in the day has one. */
  locks: list(matching(/^[123]?(?:,[123]?)*$/), MANY)
});
export type Day = Of<typeof day>;

/** Every reason the core gives for a cell left Open (`OpenWhy`, core/engine/src/week_rules.rs). */
export const OPEN_REASONS = [
  "overlap",
  "length",
  "full",
  "noneFor",
  "searched",
  "minCost",
  "budget",
  "trade",
  "offTime"
] as const;
const openReason = oneOf(...OPEN_REASONS);

/** The date, group, time block and why; then the group and activity it was left short for. */
type OpenNote = readonly [
  date: string,
  group: string,
  timeBlock: string,
  why: (typeof OPEN_REASONS)[number],
  shortGroup?: string,
  shortActivity?: string
];
const openNote: Shape<OpenNote> = (value, at) => {
  const [day = "", group = "", block = "", why, ...short] = texts(4, 6)(
    value,
    at
  );
  return [
    date(day, `${at}[0]`),
    group,
    block,
    openReason(why, `${at}[3]`),
    ...(short as [string?, string?])
  ];
};

/** A blank setting taken as 1, which one and whose: an activity's or a location's. */
type BlankNote = readonly [field: "atOnce" | "fit", id: string];
const blankNote: Shape<BlankNote> = (value, at) => {
  const [field, whose = ""] = texts(2)(value, at);
  return [oneOf("atOnce", "fit")(field, `${at}[0]`), whose];
};

const count = whole(0, 1000000);
/** The imported week's name, and how many cells the build filled. */
const floorOfBuild = { name: orNull(name), built: count };

/**
 * Why cells are Open, as the core writes it to be kept with the week (its `writeWhy` call's
 * `notes`): codes and ids, said in the camp's words when shown.
 */
export const notes = record({
  v: whole(1, 1),
  open: list(openNote, MANY),
  blank: list(blankNote, MANY),
  /** How the build falls short of the week imported before it; null when it doesn't (GEN-8.23). */
  floor: orNull(
    kindsOf("kind", {
      /** That week's days, time blocks or groups aren't this week's, so its cells aren't counted. */
      frame: record({
        kind: oneOf("frame"),
        ...floorOfBuild,
        imported: nothing
      }),
      /** `imported`: how many of its cells were filled. */
      emptier: record({
        kind: oneOf("emptier"),
        ...floorOfBuild,
        imported: count
      })
    })
  ),
  cut: count
});
export type Notes = Of<typeof notes>;

const option = whole(1, 9999);

export const season = record({
  id,
  name,
  startDate: date,
  endDate: date,
  numberedDays: yes,
  shrinkShortWeek: yes
});

/** A camp's own word for one of Shoresh's terms: one for each term, whichever the season. */
export const campWord = record({
  term: text(40),
  singular: text(80),
  plural: text(80)
});

/** How many groups of other programs are at a place, or doing an activity, in one of their time blocks. */
const otherProgramUse = record({
  date,
  startTime: clock,
  endTime: clock,
  /** None while the activity's place is closed, or when it has none. */
  locationId: orNull(id),
  /** None for a fixed or recurring activity, which counts only at its place. */
  activityId: orNull(id),
  groups: whole(1, MANY),
  /** What they do there. */
  names: list(name, MANY)
});

const campWeekFields = {
  season,
  program: record({ id, name, days: list(weekday, 7) }),
  week: record({ id, name, startDate: date, endDate: date }),
  campWords: list(campWord, 100),
  ...kinds,
  /** The week's dates a special day takes the place of, in order (SPECIAL-1.1): nothing is built there. */
  replacedDates: list(date, 7),
  /** What the season's other programs do in the week at each place and activity (other-programs.ts). */
  otherPrograms: list(otherProgramUse, MANY),
  schedule: record({
    /** The option the week was built with; null until it is built. */
    option: orNull(option),
    days: list(day, MOST_DAYS),
    notes: orNull(notes)
  })
};

/** One program's week, the season's setup and the week's schedule. */
export const campWeek = record(campWeekFields);
export type CampWeek = Of<typeof campWeek>;

/** Opaque: say it back with a save. */
export const seen = text(200);

export const openedWeek = record({ ...campWeekFields, seen });
export type OpenedWeek = Of<typeof openedWeek>;

const ofWeek = { season: id, program: id, week: id, seen };

/** The week Generate built, whole. */
export const builtWeek = record({
  what: oneOf("builtWeek"),
  ...ofWeek,
  option,
  days: list(dayCells, MOST_DAYS),
  notes: orNull(notes)
});
export type BuiltWeekSave = Of<typeof builtWeek>;

/**
 * A version the camp kept of this week, put back whole. Held to all a built week is, but for one
 * thing: what it holds may have been deleted from setup since, and still comes back.
 */
export const restoredWeek = recordAnd(builtWeek, {
  what: oneOf("restoredWeek")
});
export type RestoredWeekSave = Of<typeof restoredWeek>;
/** A save of the whole week, whichever made it. */
export type WholeWeekSave = BuiltWeekSave | RestoredWeekSave;

/**
 * Cells a person changed: some of one group's time blocks next to each other on one day, each by its
 * id. A list has one entry for each. It covers whole placements, never part of one.
 */
const mark = oneOf(...MARKS);
const run = record({
  date,
  group: id,
  timeBlocks: list(id, 1000),
  /** What each cell held when the person saw it, and holds after (slots.ts). */
  before: list(slot, 1000),
  after: list(slot, 1000),
  /** Each one's mark when the person saw it. */
  locked: list(mark, 1000),
  /** For Undo and Redo: the marks it leaves. Otherwise null: what is placed is changed by hand (LOCK-1.1). */
  leaves: orNull(list(mark, 1000))
});
export type Run = Of<typeof run>;

/** One change made by hand, or its Undo or Redo. */
export const handEdit = record({
  what: oneOf("handEdit"),
  ...ofWeek,
  runs: list(run, MANY),
  /** Everything `after` places. */
  items: list(item, MANY)
});
export type HandEdit = Of<typeof handEdit>;

/** Lock or unlock a cell, a day, a group's week, or a group's day: null is all of them. */
export const lockChange = record({
  what: oneOf("locks"),
  ...ofWeek,
  lock: yes,
  date: orNull(date),
  group: orNull(id),
  timeBlock: orNull(id)
});
export type LockChange = Of<typeof lockChange>;

export const change = kindsOf("what", {
  builtWeek,
  restoredWeek,
  handEdit,
  locks: lockChange
});
export type Change = Of<typeof change>;

/**
 * `seen` is of the week as its sender now holds it. The very one that was sent back: the week or its
 * setup has something else its sender hasn't read, so it is read again.
 */
const markFound = record({ date, group: id, timeBlock: id, mark });
export type MarkFound = Of<typeof markFound>;
export const saved = record({
  seen,
  /**
   * The cells of an edit made by hand whose mark wasn't the one its sender saw, each with the mark it
   * had: someone changed it by hand to what it held, so its Undo puts that back (LOCK-5.2).
   */
  marksFound: list(markFound, MANY),
  /**
   * Nothing was written: the week already held this change, sent again or made by someone else. Its
   * Undo has nothing of its sender's to take off (LOCK-5.2).
   */
  nothingWritten: yes
});
export type Saved = Of<typeof saved>;
