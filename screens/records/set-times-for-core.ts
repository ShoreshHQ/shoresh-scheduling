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
 * A fixed or recurring activity kept before the records held times has none until someone chooses it
 * (migrations.ts, step 7): setup puts it nowhere, so `timed` leaves it out with its rows, which the core
 * would refuse without it. `all` is for a question about schedules too: a week published while it had a
 * time still holds it. Nothing here is about an activity, an elective set or a special day.
 */
export function setTimesForCore(
  setup: SetTimesOf,
  which: "timed" | "all"
): Readonly<Record<string, unknown>> {
  const { programs, weeks, divisions, groups, timeBlocks, locations } = setup;
  const timed = <T extends SetTime>(rows: readonly T[]): T[] =>
    rows.filter(({ timeBlock }) => which === "all" || timeBlock !== null);
  const fixedActivities = timed(setup.fixedActivities);
  const recurringActivities = timed(setup.recurringActivities);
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
    fixedActivities,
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
