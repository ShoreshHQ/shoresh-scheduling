/** A season's setup as the core's questions about its set times read it (docs/conversion/core-shape.md, section 4). */
import type { SeasonSetup } from "./setup.ts";

/** What of a season says when its fixed and recurring activities are. */
export const SET_TIME_KINDS = [
  "programs",
  "weeks",
  "divisions",
  "groups",
  "timeBlocks",
  "locations",
  "fixedActivities",
  "recurringActivities",
  "whoRows",
  "weekExceptions"
] as const;
export type SetTimesOf = Pick<SeasonSetup, (typeof SET_TIME_KINDS)[number]>;

type SetTime =
  | SeasonSetup["fixedActivities"][number]
  | SeasonSetup["recurringActivities"][number];

/**
 * Only the fixed and recurring activities wanted, with their own rows: the core refuses a row about one
 * it wasn't sent. One kept before the records held times has none until someone chooses it
 * (migrations.ts, step 7): it never happens, so it is never among them. Nothing here is about an
 * activity, an elective set or a special day.
 */
export function setTimesForCore(
  setup: SetTimesOf,
  isWanted: (one: SetTime) => boolean = () => true
): Readonly<Record<string, unknown>> {
  const { programs, weeks, divisions, groups, timeBlocks, locations } = setup;
  const wanted = <T extends SetTime>(rows: readonly T[]): T[] =>
    rows.filter((one) => one.timeBlock !== null && isWanted(one));
  const fixedActivities = wanted(setup.fixedActivities);
  const recurringActivities = wanted(setup.recurringActivities);
  const idsOf = (rows: readonly SetTime[]): ReadonlySet<string | null> =>
    new Set<string | null>([null, ...rows.map(({ id }) => id)]);
  const [fixed, recurring] = [
    idsOf(fixedActivities),
    idsOf(recurringActivities)
  ];
  return {
    programs,
    weeks,
    divisions,
    groups,
    timeBlocks,
    locations,
    activities: [],
    fixedActivities: fixedActivities.map((one) => ({
      ...one,
      // None, said as a number; the core reads only 1 or more.
      earlyBlocks: one.earlyBlocks === 0 ? null : one.earlyBlocks
    })),
    recurringActivities,
    electiveSets: [],
    coverages: setup.whoRows.filter(
      ({ recurringActivity }) =>
        recurringActivity !== null && recurring.has(recurringActivity)
    ),
    weekExceptions: setup.weekExceptions.filter(
      ({ activity, fixedActivity, recurringActivity }) =>
        activity === null &&
        fixed.has(fixedActivity) &&
        recurring.has(recurringActivity)
    ),
    specialDates: []
  };
}
