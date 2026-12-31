/**
 * What setup changed since a week was made, cell by cell, and "Update to match setup" (SetupMatch): each
 * change is shown first, and made only when a person chooses it. One that takes a placement or a cell
 * locked empty keeps the week as a version first, once for each time the list is opened.
 */
import type { Day } from "../../../../screens/records/records.ts";
import type { Sent } from "../shared/calls.ts";
import {
  draftToEdit,
  keptSchedules,
  NOT_FOUND,
  type Draft
} from "../shared/drafts.ts";
import {
  refusalFromServer,
  refuseTheRest,
  type FromServer,
  shownAfter
} from "../shared/errors.ts";
import type { DoneUnshown } from "../../../../screens/records/failure.ts";
import type { Here, Row } from "../shared/here.ts";
import { openManualDraft } from "./manual-draft.ts";
import { namedTogether } from "./manual-start.ts";
import { namesOf } from "./match-cells.ts";
import { comparedDay, type ComparedDay } from "./match-day.ts";
import { matchRules } from "./match-rules.ts";
import { asSeen } from "../published/restore.ts";
import { newSchedule, scheduleRowOf } from "../shared/version-rows.ts";
import { isWeekOf } from "../shared/whole-week.ts";

const BEFORE_UPDATE = "Before Update to match setup";

interface Compared {
  readonly days: readonly ComparedDay[];
  readonly closed: readonly string[];
  readonly away: readonly string[];
  /** Why the week can't be laid out from setup now, or null. */
  readonly problem: string | null;
}

/** Either screen's draft, or refused. */
async function draftOfEither(here: Here, scheduleId: unknown): Promise<Draft> {
  const found = (await here.schedules()).find(
    ({ id, status }) => id === scheduleId && status === "Draft"
  );
  if (found === undefined) {
    throw refusalFromServer(NOT_FOUND);
  }
  return draftToEdit(
    here,
    found.id,
    found.origin === "Manual" ? "Manual" : "Generated"
  );
}

/** The days setup makes of the week now, or why it can't make any, in words. */
async function setUpNow(
  { camp }: Here,
  { program, week }: Draft["week"]
): Promise<{ readonly days: readonly Day[]; readonly problem: string | null }> {
  try {
    const { days } = await camp.asSetUp(program.id, week.id);
    return { days, problem: null };
  } catch (error) {
    const { status, body } = error as Partial<FromServer>;
    if (status !== 500 || body === undefined) {
      throw error;
    }
    return { days: [], problem: body.message };
  }
}

async function compared(here: Here, { week, days }: Draft): Promise<Compared> {
  const setup = await here.setup(week.week.id);
  const target = await setUpNow(here, week);
  if (target.problem !== null) {
    return { days: [], closed: [], away: [], problem: target.problem };
  }
  const rules = matchRules(setup, week);
  const groupNames = new Map(
    namedTogether(week, week.schedule.days, target.days)
      .flat()
      .flatMap(({ groups }) => groups.map(({ id, name }) => [id, name]))
  );
  const on = (list: readonly Day[], date: string): Day | null =>
    list.find((day) => day.date === date) ?? null;
  const dates = [
    ...new Set([...days, ...target.days].map(({ date }) => date))
  ].sort();
  return {
    days: dates.map((date) => {
      const [was, now] = [on(days, date), on(target.days, date)];
      return comparedDay(
        date,
        was,
        now,
        rules,
        namesOf([was, now], groupNames, setup.activities)
      );
    }),
    closed: [...rules.closed.keys()],
    away: [...rules.away],
    problem: null
  };
}

/** SetupMatch.Preview */
export async function setupChanges(
  here: Here,
  { scheduleId }: Sent
): Promise<Row> {
  const draft = await draftOfEither(here, scheduleId);
  const { days, closed, away, problem } = await compared(here, draft);
  return {
    changes: days.flatMap(({ changes }) => changes),
    dots: days.flatMap(({ dots }) => dots),
    revisions: draft.week.seen,
    closedActivityIds: closed,
    awayGroupIds: away,
    problem
  };
}

/** Keeps the week as updated, the rows beside it with it; false: someone saved it since. */
async function save(
  { camp }: Here,
  { id, origin, week }: Draft,
  days: readonly Day[],
  keptFirst: ReturnType<typeof newSchedule>["rows"]
): Promise<boolean> {
  if (origin === "Generated") {
    const which = {
      season: week.season.id,
      program: week.program.id,
      week: week.week.id
    };
    const seen = await camp.records.replace(which, (now) =>
      isWeekOf(week.seen, now)
        ? {
            week: { option: now.option, notes: now.notes, days: [...days] },
            beside: keptFirst
          }
        : null
    );
    return seen !== null;
  }
  const now = keptSchedules({ camp }).find((one) => one.id === id);
  if (now === undefined || String(now.revision) !== week.seen) {
    return false;
  }
  camp.keep([
    ...keptFirst,
    scheduleRowOf({ ...now, days: [...days], revision: now.revision + 1 })
  ]);
  return true;
}

/** Makes the changes chosen, by their keys; nothing when the week or a chosen change is no longer as shown. */
export async function updateToMatchSetup(
  here: Here,
  sent: Sent
): Promise<Row | DoneUnshown> {
  refuseTheRest(sent, ["scheduleId", "ask"]);
  const ask = (sent["ask"] ?? {}) as Sent;
  refuseTheRest(ask, ["keys", "seenRevisions", "versionKept"]);
  const refused = (why: "changedSince" | "setupChanged"): Row => ({
    refused: why,
    view: null,
    kept: false
  });
  const draft = await draftOfEither(here, sent["scheduleId"]);
  if (!asSeen(draft.week, ask["seenRevisions"])) {
    return refused("changedSince");
  }
  const { days, problem } = await compared(here, draft);
  if (problem !== null) {
    throw refusalFromServer(problem);
  }
  const keys = new Set((ask["keys"] ?? []) as string[]);
  const chosen = days
    .flatMap(({ changes }) => changes)
    .filter(({ key }) => keys.has(key));
  if (keys.size === 0 || chosen.length !== keys.size) {
    return refused("setupChanged");
  }
  const kept =
    ask["versionKept"] !== true &&
    chosen.some(({ takesChoices }) => takesChoices);
  const made = days.flatMap((day) =>
    day.changes.some(({ key }) => keys.has(key))
      ? (day.madeWith(keys) ?? [])
      : (draft.days.find(({ date }) => date === day.date) ?? [])
  );
  const isSaved = await save(
    here,
    draft,
    made,
    kept
      ? newSchedule(draft, {
          name: BEFORE_UPDATE,
          reason: "AutoSaved"
        }).rows
      : []
  );
  if (!isSaved) {
    return refused("changedSince");
  }
  return shownAfter(kept, async (versionKept) => {
    const now = keptSchedules(here).find(({ id }) => id === draft.id);
    return {
      refused: null,
      // Generated Schedule's screen reads its week again.
      view: now === undefined ? null : await openManualDraft(here, now),
      kept: versionKept
    };
  });
}
