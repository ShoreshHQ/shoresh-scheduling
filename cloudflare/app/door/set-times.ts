/**
 * When a camp's fixed and recurring activities and elective sets meet, and who they are for. A
 * camp's saved setup holds these (screens/setup/), but the camp a week is opened with
 * (screens/records/records.ts) doesn't yet; the fields are the ones it will have
 * (docs/conversion/core-shape.md, section 4). A made-up camp's are in app/camps/.
 */
import { setupKinds, type CampWeek } from "../../../screens/records/records.ts";
import {
  id,
  list,
  oneOf,
  orNull,
  record,
  whole,
  type Of
} from "../../../screens/records/shape.ts";

const weekday = oneOf(
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
);
const block = orNull(id);
const length = orNull(whole(1, 99));

/**
 * Each kind of row, by the activity's or set's own id. A fixed or recurring activity's last time block
 * is always kept with it, even when it is its only one: with none, a screen says the day changed since.
 */
export const setTimeKinds = {
  fixedTimes: record({
    id,
    timeBlock: block,
    lastTimeBlock: block,
    length,
    earlyDay: orNull(weekday),
    earlyBlocks: orNull(whole(1, 99))
  }),
  recurringTimes: record({
    id,
    timeBlock: block,
    lastTimeBlock: block,
    length,
    days: list(weekday, 7)
  }),
  electiveTimes: record({
    id,
    timeBlock: block,
    lastTimeBlock: block,
    days: list(weekday, 7)
  }),
  /** Who one is for: a division or a group. None: everyone. */
  coverages: record({
    id,
    recurringActivity: orNull(id),
    electiveSet: orNull(id),
    division: orNull(id),
    group: orNull(id)
  })
};

const MANY = 100_000;
export const setTimes = record({
  fixedTimes: list(setTimeKinds.fixedTimes, MANY),
  recurringTimes: list(setTimeKinds.recurringTimes, MANY),
  electiveTimes: list(setTimeKinds.electiveTimes, MANY),
  coverages: list(setTimeKinds.coverages, MANY)
});
export type SetTimes = Of<typeof setTimes>;

/** A camp's week with its set times: all this page knows of a camp. */
export type Camp = CampWeek & SetTimes;

/** Each kind that meets at a set time, and the list that says when. */
export const MEETS = {
  fixedActivities: "fixedTimes",
  recurringActivities: "recurringTimes",
  electiveSets: "electiveTimes"
} as const;

/** The names of those the camp has and no row says the time of: a screen would call them unset. */
export const withNoTimes = (camp: Camp): string[] =>
  (Object.keys(MEETS) as (keyof typeof MEETS)[]).flatMap((kind) =>
    camp[kind]
      .filter((one) => !camp[MEETS[kind]].some(({ id }) => id === one.id))
      .map(({ name }) => name)
  );

export const campKinds = { ...setupKinds, ...setTimeKinds };
