/**
 * One week repeated on another of the program (Apply to other weeks, and Copy from another week, which is
 * the same the other way round: WeekApply, WEEK-6.2, WEEK-6.20), one week a call. The other week is kept
 * as a version first, and nothing is changed when either week was saved since it was looked at.
 */
import { withRuns } from "../../../../screens/records/edited.ts";
import type { Day } from "../../../../screens/records/records.ts";
import { replacedIn } from "../../../../screens/setup/special-items.ts";
import { applyPlan, type ApplyPlan } from "./apply-plan.ts";
import type { Sent } from "../shared/calls.ts";
import {
  draftToEdit,
  generatedDraft,
  keptSchedules,
  NOT_FOUND
} from "../shared/drafts.ts";
import { refusalFromServer, refuseTheRest } from "../shared/errors.ts";
import type { Built, Here, Row, Week } from "../shared/here.ts";
import { manualDraftOf } from "./manual-draft.ts";
import { itemsNow, namedTogether, newManualDraft } from "./manual-start.ts";
import { newSchedule, scheduleRowOf } from "../shared/version-rows.ts";
import { groupsAwayIn, weekRules } from "./week-rules.ts";
import { isWeekOf } from "../shared/whole-week.ts";
import { inSentence } from "../shared/words.ts";

interface Applying {
  readonly source: Built;
  readonly sourceWeek: Week;
  readonly isManual: boolean;
  /** The week it goes onto, with its draft's days or a blank week's. */
  readonly week: Week;
  /** Its draft on that screen, or null: it gets one. */
  readonly draftId: string | null;
  readonly notPlaced: readonly string[];
}

/** A week's own part of what a screen saw (WeekTickets): setup moving on is no change to it. */
const stampOf = ({ seen }: Week): string => seen.split(".").at(-1) ?? "";

const seenOf = ({ sourceWeek, week, draftId }: Applying): string =>
  `${stampOf(sourceWeek)}|${draftId === null ? "" : stampOf(week)}`;

/** The week as it is on the source's screen: Manual Build's goes onto Manual Build, all else is generated. */
async function read(here: Here, sent: Sent): Promise<Applying> {
  const source = (await here.schedules()).find(
    ({ id }) => id === sent["scheduleId"]
  );
  if (source === undefined) {
    throw refusalFromServer(NOT_FOUND);
  }
  const sourceWeek = await here.ofSchedule(source.id);
  if (source.week === sent["weekId"]) {
    throw refusalFromServer(
      `That is the ${inSentence(sourceWeek, "Week")} itself.`
    );
  }
  const isManual = source.status === "Draft" && source.origin === "Manual";
  const about = { source, sourceWeek, isManual };
  const week = await here.opened(source.program, sent["weekId"]);
  const [program, weekId] = [week.program.id, week.week.id];
  if (!isManual) {
    // One not built yet is as it is shown: with what the camp's own file locked in it.
    return {
      ...about,
      week,
      draftId: (await generatedDraft(here, week))?.id ?? null,
      notPlaced: here.camp.notPlaced(program, weekId)
    };
  }
  const draft = manualDraftOf(here, program, weekId);
  if (draft !== undefined) {
    const itself = await here.ofSchedule(draft.id);
    return { ...about, week: itself, draftId: draft.id, notPlaced: [] };
  }
  const blank = await here.camp.asSetUp(program, weekId);
  return {
    ...about,
    week: { ...week, schedule: { ...week.schedule, days: blank.days } },
    draftId: null,
    notPlaced: blank.notPlaced
  };
}

/** A day a special day replaces, or on its rain plan: nothing is copied from or into it. */
const replaced = ({ week, specialDates, specialDays }: Week) =>
  replacedIn(week, specialDates).map(
    ({ date, specialDay }) =>
      [
        date,
        `${specialDays.find(({ id }) => id === specialDay)?.name ?? ""} stays`
      ] as const
  );
const rainy = ({ rain }: Week) =>
  rain.map(({ date }) => [date, "rainy day, stays as it is"] as const);

async function planned(here: Here, applying: Applying): Promise<ApplyPlan> {
  const { sourceWeek, week, isManual } = applying;
  const setup = await here.setup(week.week.id);
  // Every group the program has, away or not, is named beside those the days have.
  const [target = [], from = []] = namedTogether(
    week,
    week.schedule.days,
    sourceWeek.schedule.days
  );
  const shown = new Map(
    [...target, ...from].flatMap(({ groups }) =>
      groups.map(({ id, name }) => [id, name])
    )
  );
  return applyPlan(
    target,
    {
      days: from,
      weekName: sourceWeek.week.name,
      away: groupsAwayIn(setup, sourceWeek.week.id)
    },
    weekRules(setup, { week: week.week.id }),
    {
      groups: week.divisions.flatMap((division) =>
        week.groups
          .filter((group) => group.division === division.id)
          .map(({ id, name }) => ({ id, name: shown.get(id) ?? name }))
      ),
      marksSame: !isManual,
      daysThatStay: new Map([
        ...rainy(sourceWeek),
        ...rainy(week),
        ...replaced(sourceWeek),
        ...replaced(week)
      ])
    }
  );
}

/** Keeps it, the week as it was first kept as a version; false: someone saved that week since. */
async function save(
  here: Here,
  { sourceWeek, week, isManual, draftId }: Applying,
  { runs }: ApplyPlan
): Promise<boolean> {
  const { camp } = here;
  const items = itemsNow(await here.setup(week.week.id));
  const made = (days: readonly Day[]): Day[] => [
    ...withRuns(days, runs, items)
  ];
  const keptFirst =
    draftId === null
      ? []
      : newSchedule(
          await draftToEdit(here, draftId, isManual ? "Manual" : "Generated"),
          {
            name: `Before applying ${sourceWeek.week.name}`.slice(0, 80),
            reason: "AutoSaved"
          }
        ).rows;
  if (!isManual) {
    const which = {
      season: week.season.id,
      program: week.program.id,
      week: week.week.id
    };
    const seen = await camp.records.replace(which, (now) =>
      isWeekOf(week.seen, now)
        ? {
            week: {
              option: now.option ?? 1,
              // The engine's notes were about the week this replaces.
              notes: null,
              days: made(now.days)
            },
            beside: keptFirst
          }
        : null
    );
    return seen !== null;
  }
  if (draftId === null) {
    const draft = newManualDraft(week, made(week.schedule.days));
    if (manualDraftOf(here, draft.program, draft.week) !== undefined) {
      return false;
    }
    camp.keep([scheduleRowOf(draft)]);
    return true;
  }
  const now = keptSchedules(here).find(({ id }) => id === draftId);
  if (now === undefined || String(now.revision) !== week.seen) {
    return false;
  }
  camp.keep([
    ...keptFirst,
    scheduleRowOf({
      ...now,
      days: made(now.days).map((day) => ({ ...day, locks: [] })),
      revision: now.revision + 1
    })
  ]);
  return true;
}

/** WeekApply.Outcome, before anything is worked out. */
async function outcomeOf(here: Here, { week }: Applying): Promise<Row> {
  return {
    weekId: week.week.id,
    weekName: week.week.name,
    seen: null,
    cellsChanging: 0,
    keptLocked: [],
    handEditsReplaced: [],
    leftOut: [],
    notPlaced: [],
    startsDraft: false,
    published: (await here.schedules()).some(
      (one) =>
        one.program === week.program.id &&
        one.week === week.week.id &&
        one.status === "Published"
    ),
    problem: null,
    changedSince: false,
    applied: false
  };
}

const said = (
  { draftId, notPlaced }: Applying,
  { cellsChanging, keptLocked, handEditsReplaced, leftOut }: ApplyPlan
): Row => ({
  cellsChanging,
  keptLocked,
  handEditsReplaced,
  leftOut,
  startsDraft: draftId === null,
  notPlaced: draftId === null ? notPlaced : []
});

/** What it would do; nothing changes. */
export async function previewApply(here: Here, sent: Sent): Promise<Row> {
  refuseTheRest(sent, ["scheduleId", "weekId", "seenRevisions"]);
  const applying = await read(here, sent);
  const outcome = await outcomeOf(here, applying);
  // None sent isn't known, so isn't checked: a preview changes nothing.
  const seen = sent["seenRevisions"] ?? null;
  if (
    seen !== null &&
    (typeof seen !== "string" ||
      seen.split(".").at(-1) !== stampOf(applying.sourceWeek))
  ) {
    return { ...outcome, changedSince: true };
  }
  return {
    ...outcome,
    ...said(applying, await planned(here, applying)),
    seen: seenOf(applying)
  };
}

export async function applyToWeek(here: Here, sent: Sent): Promise<Row> {
  refuseTheRest(sent, ["scheduleId", "weekId", "seen"]);
  const applying = await read(here, sent);
  const outcome = await outcomeOf(here, applying);
  if (sent["seen"] !== seenOf(applying)) {
    return { ...outcome, changedSince: true };
  }
  const plan = await planned(here, applying);
  if (plan.cellsChanging === 0) {
    return { ...outcome, ...said(applying, plan) };
  }
  return (await save(here, applying, plan))
    ? { ...outcome, ...said(applying, plan), applied: true }
    : { ...outcome, changedSince: true };
}
