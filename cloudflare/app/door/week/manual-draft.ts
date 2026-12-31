/** Manual Build's week as its screen opens it (ManualBuildViews.DraftView). */
import type { Day } from "../../../../screens/records/records.ts";
import type { FromServer } from "../shared/errors.ts";
import { asRecord } from "../shared/fields.ts";
import type { Here, Row, Week } from "../shared/here.ts";
import { keptSchedules } from "../shared/drafts.ts";
import { dayViews, versionRow } from "../published/open-schedule.ts";
import { publishedState } from "../published/publish.ts";
import type { Schedule } from "../shared/schedules.ts";
import { activityRows, fixedRows, recurringRows } from "../shared/translate.ts";

const NOTHING = {
  activities: [],
  away: [],
  activityRecords: [],
  locationRecords: [],
  groupRecords: [],
  fixedActivityRecords: [],
  recurringActivityRecords: [],
  otherPrograms: [],
  closed: [],
  notPlaced: [],
  leftOut: [],
  startedBySomeoneElse: false,
  setUpCells: []
};

/** Nothing was done, for someone else saved the week since: only that is said. */
export const CHANGED_SINCE = {
  ...NOTHING,
  schedule: null,
  published: null,
  specials: { days: [] },
  changedSince: true
};

/** The program's groups, division by division (ProgramReads.groupsOf). */
const groupsOf = ({
  divisions,
  groups
}: Pick<Week, "divisions" | "groups">): Week["groups"] =>
  divisions.flatMap(({ id }) => groups.filter((one) => one.division === id));

/** Each activity with how often and how long it is, and the groups it isn't for. */
export const activityOptions = (
  week: Pick<Week, "activities" | "eligibilities" | "divisions" | "groups">
): Row[] =>
  week.activities.map((one) => {
    const who = week.eligibilities.filter(
      ({ activity }) => activity === one.id
    );
    return {
      id: one.id,
      name: one.name,
      length: Math.max(1, one.length ?? 1),
      minPerWeek: one.timesPerWeekMin ?? 0,
      maxPerWeek: one.noWeeklyMax ? null : one.timesPerWeekMax,
      notFor:
        who.length === 0
          ? []
          : groupsOf(week)
              .filter(
                ({ id, division }) =>
                  !who.some(
                    (row) => row.group === id || row.division === division
                  )
              )
              .map(({ id }) => id),
      created: false
    };
  });

/** The time blocks each group isn't at camp for (SetTimePlan.atCamp). */
const away = (week: Week): Row[] =>
  groupsOf(week)
    .map(({ id, availability }) => ({
      groupId: id,
      blockIds: week.timeBlocks
        .filter(
          ({ partOfDay }) =>
            availability !== "AllDay" && availability !== `${partOfDay}Only`
        )
        .map((block) => block.id)
    }))
    .filter(({ blockIds }) => blockIds.length > 0);

/** Where setup puts each fixed and recurring activity this week (ManualSetUpCells). */
const setUpCells = (days: readonly Day[]): Row[] =>
  days.flatMap((day) =>
    day.rows.flatMap((row, g) => {
      let held: (typeof day.items)[number] | undefined;
      return row.split(",").flatMap((cell, b) => {
        held = cell === "^" ? held : day.items[Number(cell) - 1];
        return held?.kind === "F" || held?.kind === "R"
          ? [
              {
                key: [day.date, day.groups[g]?.id, day.blocks[b]?.id].join("|"),
                slot: `${cell === "^" ? "^" : ""}${held.kind}:${held.id ?? ""}`,
                name: held.name
              }
            ]
          : [];
      });
    })
  );

/** The week's Manual Build draft, or undefined before it is started. */
export const manualDraftOf = (
  here: Here,
  programId: unknown,
  weekId: unknown
): Schedule | undefined =>
  keptSchedules(here).find(
    ({ program, week, status, origin }) =>
      program === programId &&
      week === weekId &&
      status === "Draft" &&
      origin === "Manual"
  );

export async function openManualDraft(
  here: Here,
  draft: Schedule
): Promise<Row> {
  const week = await here.ofSchedule(draft.id);
  // The week as its generated one is opened: what other families say of it.
  const { specials, otherPrograms } = await here.whole("weekInputs", week);
  const setup = await here.setup(draft.program);
  // Setup that can't make a week yet puts nothing anywhere (ManualSetUpCells); no answer still is none.
  const asSetUp = await here.camp
    .asSetUp(draft.program, draft.week)
    .catch((error: unknown) => {
      if ((error as Partial<FromServer>).status !== 500) {
        throw error;
      }
      return { days: [] };
    });
  const its = <T extends { readonly program: string }>(
    rows: readonly T[]
  ): T[] => rows.filter(({ program }) => program === draft.program);
  return {
    ...NOTHING,
    schedule: {
      schedule: versionRow({
        savedAt: null,
        reason: null,
        publishedAt: null,
        ...draft
      }),
      status: draft.status,
      days: dayViews(week.schedule.days, week, week.rain),
      revisions: week.seen,
      specials: null
    },
    activities: activityOptions(week),
    away: away(week),
    activityRecords: activityRows(week),
    locationRecords: week.locations.map((one) => asRecord("Location", one)),
    groupRecords: groupsOf(week).map((one) => asRecord("Group", one)),
    fixedActivityRecords: fixedRows(its(setup.fixedActivities)),
    recurringActivityRecords: recurringRows(
      setup,
      its(setup.recurringActivities)
    ),
    otherPrograms,
    closed: week.weekExceptions.flatMap(({ activity, location }) =>
      [activity, location].filter((id) => id !== null)
    ),
    setUpCells: setUpCells(asSetUp.days),
    published: publishedState(here, week),
    specials,
    changedSince: false
  };
}
