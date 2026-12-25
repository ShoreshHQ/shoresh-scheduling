/**
 * Other programs that do exactly what a made-up camp says its season's other programs do: one by
 * recurring activities at a place, and one by a published week, for what only that can say (an activity).
 */
import type { PublishedWeek } from "../../screens/records/other-programs.ts";
import type { CampWeek } from "../../screens/records/records.ts";
import type { SeasonSetup } from "../../screens/records/setup.ts";
import { weekdayOf, WEEKDAYS } from "../../screens/setup/weekdays.ts";

type Use = CampWeek["otherPrograms"][number];

const BY_SETUP = "other-by-setup";
const BY_PUBLISHING = "other-by-publishing";

/** The rows they add to the season's own. */
type Rows = Pick<
  SeasonSetup,
  | "programs"
  | "divisions"
  | "groups"
  | "timeBlocks"
  | "recurringActivities"
  | "whoRows"
>;

/** One program with a time block for each time these are at, and a group for every one of them. */
function programFor(
  program: string,
  uses: readonly Use[]
): Omit<Rows, "recurringActivities" | "whoRows"> {
  if (uses.length === 0) {
    return { programs: [], divisions: [], groups: [], timeBlocks: [] };
  }
  const times = new Map(
    uses.map((use) => [
      `${program}-${use.startTime}-${use.endTime}`,
      { startTime: use.startTime, endTime: use.endTime }
    ])
  );
  // Enough for all of them at once, a group each.
  const most = uses.reduce((sum, { groups }) => sum + groups, 0);
  return {
    programs: [
      { id: program, name: program, days: [...WEEKDAYS], sortOrder: null }
    ],
    divisions: [
      {
        id: `${program}-division`,
        name: program,
        program,
        noDivision: false,
        sortOrder: null
      }
    ],
    groups: Array.from({ length: most }, (_, g) => ({
      id: `${program}-group-${String(g)}`,
      name: `${program} ${String(g + 1)}`,
      division: `${program}-division`,
      availability: "AllDay" as const,
      sortOrder: null
    })),
    timeBlocks: [...times].map(([id, time]) => ({
      id,
      name: id,
      program,
      ...time,
      partOfDay: "Morning" as const,
      sortOrder: null
    }))
  };
}

/** Null when no camp's other programs could do this: an activity is always at its own place too. */
export function otherProgramsOf(
  camp: CampWeek
): { readonly rows: Rows; readonly published: PublishedWeek[] } | null {
  const placed = camp.otherPrograms.filter(
    ({ activityId }) => activityId === null
  );
  const doing = camp.otherPrograms.filter(
    ({ activityId }) => activityId !== null
  );
  if (
    doing.some(
      ({ activityId, locationId }) =>
        camp.activities.find(({ id }) => id === activityId)?.location !==
        locationId
    )
  ) {
    return null;
  }
  const bySetup = programFor(BY_SETUP, placed);
  const byPublishing = programFor(BY_PUBLISHING, doing);
  const recurringActivities = placed.map((use, at) => {
    const timeBlock = `${BY_SETUP}-${use.startTime}-${use.endTime}`;
    return {
      id: `${BY_SETUP}-activity-${String(at)}`,
      name: use.names[0] ?? "",
      program: BY_SETUP,
      location: use.locationId,
      timeBlock,
      lastTimeBlock: timeBlock,
      length: 1,
      days: [weekdayOf(use.date)],
      sortOrder: null
    };
  });
  return {
    rows: {
      programs: [...bySetup.programs, ...byPublishing.programs],
      divisions: [...bySetup.divisions, ...byPublishing.divisions],
      groups: [...bySetup.groups, ...byPublishing.groups],
      timeBlocks: [...bySetup.timeBlocks, ...byPublishing.timeBlocks],
      recurringActivities,
      whoRows: placed.flatMap((use, at) =>
        bySetup.groups.slice(0, use.groups).map(({ id }) => ({
          id: `${BY_SETUP}-who-${String(at)}-${id}`,
          recurringActivity: recurringActivities[at]?.id ?? null,
          electiveSet: null,
          division: null,
          group: id
        }))
      )
    },
    published:
      doing.length === 0
        ? []
        : [
            {
              program: BY_PUBLISHING,
              days: [...new Set(doing.map(({ date }) => date))].map((date) => {
                const on = doing.filter((use) => use.date === date);
                return {
                  date,
                  blocks: byPublishing.timeBlocks,
                  groups: byPublishing.groups,
                  items: on.map(({ activityId, names }) => ({
                    kind: "A" as const,
                    id: activityId,
                    name: names[0] ?? ""
                  })),
                  // The first use's groups, then the next's: none does two things.
                  rows: on.flatMap((use, at) =>
                    Array.from({ length: use.groups }, () =>
                      byPublishing.timeBlocks
                        .map(({ startTime, endTime }) =>
                          use.startTime === startTime && use.endTime === endTime
                            ? String(at + 1)
                            : ""
                        )
                        .join(",")
                    )
                  )
                };
              })
            }
          ]
  };
}
