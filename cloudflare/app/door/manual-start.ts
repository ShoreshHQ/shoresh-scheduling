/** Manual Build's week started blank, or as another week or version (ManualDrafts, ManualWeekStart). */
import { withRuns } from "../../../screens/records/edited.ts";
import type { Day, Item } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import { namedApart } from "../../../screens/week/names.ts";
import type { Sent } from "./calls.ts";
import { copyInto, filling } from "./copy-week.ts";
import { keptSchedules, NOT_FOUND } from "./drafts.ts";
import { refusalFromServer } from "./errors.ts";
import type { Here, Row, Week } from "./here.ts";
import { manualDraftOf, openManualDraft } from "./manual-draft.ts";
import type { Schedule } from "./schedules.ts";
import { startedFrom } from "./since.ts";
import { scheduleRowOf } from "./version-rows.ts";
import { weekRules } from "./week-rules.ts";

/** Days of one week and another, as every line about them says their names (DIV-1.4). */
export function namedTogether(
  week: Week,
  ...lists: readonly (readonly Day[])[]
): Day[][] {
  const { days } = namedApart({
    ...week,
    schedule: { ...week.schedule, days: lists.flat() }
  }).schedule;
  let from = 0;
  return lists.map((list) => days.slice(from, (from += list.length)));
}

/** What a placement copied from elsewhere is called: as setup says now. */
export const itemsNow = ({
  activities,
  electiveSets
}: Pick<SeasonSetup, "activities" | "electiveSets">): Item[] => [
  ...activities.map(({ id, name }) => ({ kind: "A" as const, id, name })),
  ...electiveSets.map(({ id, name }) => ({ kind: "E" as const, id, name }))
];

/** A new Manual Build draft's row, with these days: it keeps no locks. */
export const newManualDraft = (
  { program, week }: Week,
  days: readonly Day[]
): Schedule => ({
  id: `manual-${program.id}-${week.id}`,
  program: program.id,
  week: week.id,
  status: "Draft",
  origin: "Manual",
  name: "Manual Build",
  revision: 1,
  option: null,
  notes: null,
  days: days.map((day) => ({ ...day, locks: [] }))
});

/**
 * Starts the week and opens it. One started meanwhile is opened as it is, and nothing is copied into
 * it. `source`: the days to start as; none, a blank week.
 */
async function start(
  here: Here,
  { programId, weekId }: Sent,
  source: readonly Day[] | null
): Promise<Row> {
  const { camp } = here;
  const week = await here.opened(programId, weekId);
  const setup = await here.setup();
  const blank = await camp.asSetUp(week.program.id, week.week.id);
  const [from = [], into = []] = namedTogether(week, source ?? [], blank.days);
  const { runs, leftOut } = copyInto(
    into.map((day) => filling({ ...day, locks: [] })),
    from,
    weekRules(setup, { week: week.week.id })
  );
  const draft = newManualDraft(
    week,
    withRuns(blank.days, runs, itemsNow(setup))
  );
  const started = await startedFrom(camp, draft.id);
  // Looked for and kept with nothing waited for between, so a week is only ever started once.
  const there = manualDraftOf(here, programId, weekId);
  if (there !== undefined) {
    return {
      ...(await openManualDraft(here, there)),
      startedBySomeoneElse: true
    };
  }
  camp.keep([scheduleRowOf(draft), started]);
  return {
    ...(await openManualDraft(here, draft)),
    notPlaced: blank.notPlaced,
    leftOut
  };
}

export const startBlankWeek = (here: Here, sent: Sent): Promise<Row> =>
  start(here, sent, null);

/** From another week's Manual Build, a published schedule or a version of the program. */
export async function startFromWeek(here: Here, sent: Sent): Promise<Row> {
  const source = keptSchedules(here).find(
    ({ id, program, status, origin }) =>
      id === sent["sourceId"] &&
      program === sent["programId"] &&
      (status !== "Draft" || origin === "Manual")
  );
  if (source === undefined) {
    throw refusalFromServer(NOT_FOUND);
  }
  return start(here, sent, (await here.ofSchedule(source.id)).schedule.days);
}
