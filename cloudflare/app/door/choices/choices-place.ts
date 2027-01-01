/**
 * Where a choices sheet goes (Apex ChoicesImportPlace): its season, elective set, week and schedule,
 * which must belong together, and the run they make. A final run takes no new choices.
 */
import type { KeptWeek, CampInTab } from "../shared/camp.ts";
import type { Sheet, SheetCamper } from "./choices-sheet.ts";
import { cut, isBlank } from "./choices-merge.ts";
import type { ElectiveRun } from "../shared/elective-rows.ts";
import { FINAL, runsOn } from "../elective-run.ts";
import { changedFromServer, refusalFromServer } from "../shared/errors.ts";
import { draftOf, SCHEDULES, type Schedule } from "../shared/schedules.ts";
import type { FullSetup } from "../shared/setup-rows.ts";
import { newId } from "../shared/setup-edit.ts";
import type { Words } from "../shared/words.ts";

type Placed = Pick<Schedule, "id" | "program" | "week" | "status"> & {
  readonly calledBy: string;
};

export interface Place {
  readonly set: FullSetup["electiveSets"][number];
  readonly week: FullSetup["weeks"][number];
  readonly schedule: Placed;
  readonly campers: readonly SheetCamper[];
  /** The committed run there is; none before the first save. */
  readonly run: ElectiveRun | null;
  /** A final one's name, when that is all there is. */
  readonly finalRun: string | null;
  /** What a new run is called. */
  readonly runName: string;
}

const MADE_ON = {
  Generated: "Generated Schedule",
  Manual: "Manual Build",
  Imported: null
} as const;

/** The season's schedules, by the name a run gives the one it is on. */
export function schedulesOf(
  camp: Pick<CampInTab, "kept">,
  now: FullSetup,
  weeks: readonly KeptWeek[]
): Placed[] {
  return [
    ...weeks.map(({ program, week }) => ({
      id: draftOf(program, week),
      program,
      week,
      status: "Draft" as const,
      calledBy: MADE_ON.Generated
    })),
    ...camp
      .kept(SCHEDULES)
      .map(({ id, program, week, status, origin, name }) => ({
        id,
        program,
        week,
        status,
        calledBy: MADE_ON[origin] ?? name ?? ""
      }))
  ].filter(({ program }) => now.programs.some(({ id }) => id === program));
}

const MOST_NAME = 80;

/** "Chugim · Week 3", and which schedule it is on when the set has another run that week. */
function nameOf(
  now: FullSetup,
  { set, week, schedule }: Pick<Place, "set" | "week" | "schedule">,
  elsewhere: readonly (Placed | undefined)[]
): string {
  const isHere = (one: Placed | undefined): boolean =>
    one?.program === schedule.program;
  const program = now.programs.find(({ id }) => id === schedule.program);
  return cut(
    [
      set.name,
      week.name,
      ...(elsewhere.every(isHere) ? [] : [program?.name ?? ""]),
      ...(elsewhere.some(isHere) ? [schedule.calledBy] : [])
    ].join(" · "),
    MOST_NAME
  );
}

export function placeOf(
  camp: Pick<CampInTab, "kept">,
  {
    now,
    weeks,
    words
  }: {
    readonly now: FullSetup;
    readonly weeks: readonly KeptWeek[];
    readonly words: Words;
  },
  sheet: Sheet
): Place {
  const [aSet, aWeek] = [words.sIn("ElectiveSet"), words.sIn("Week")];
  const { electiveSetId, weekId, scheduleId } = sheet;
  if (electiveSetId === null || weekId === null || scheduleId === null) {
    throw refusalFromServer(
      `Choose the ${aSet}, the ${aWeek} and the schedule first.`
    );
  }
  const campers = sheet.campers ?? [];
  if (campers.length === 0) {
    throw refusalFromServer("There are no campers on this sheet.");
  }
  const schedules = schedulesOf(camp, now, weeks);
  const set = now.electiveSets.find(({ id }) => id === electiveSetId);
  const week = now.weeks.find(({ id }) => id === weekId);
  const schedule = schedules.find(
    (one) => one.id === scheduleId && one.week === weekId
  );
  if (set === undefined || week === undefined || schedule === undefined) {
    throw refusalFromServer(
      `That ${aSet}, ${aWeek} or schedule is no longer there. Reload the page.`
    );
  }
  if (schedule.status === "Version") {
    throw refusalFromServer(
      `Restore a saved ${words.sIn("Version")} or build ${week.name} first.`
    );
  }
  const runs = runsOn(camp, schedules).filter(
    (one) => one.electiveSet === set.id && one.week === week.id
  );
  const here = runs.filter((one) => one.schedule === schedule.id);
  const run = here.findLast(({ status }) => status !== FINAL) ?? null;
  const final = here.findLast(({ status }) => status === FINAL);
  const elsewhere = runs
    .filter((one) => one.schedule !== schedule.id)
    .map((one) => schedules.find(({ id }) => id === one.schedule));
  return {
    set,
    week,
    schedule,
    campers,
    run,
    finalRun: run === null ? (final?.name ?? null) : null,
    runName: nameOf(now, { set, week, schedule }, elsewhere)
  };
}

/** Refuses a save to seats that are final, or that were changed since the screen checked. */
export function refuseUnlessOpen(
  { run, finalRun }: Place,
  { runRevision }: Sheet
): void {
  if (finalRun !== null) {
    throw refusalFromServer(
      `"${finalRun}" is final, so it can't take new choices.`
    );
  }
  if ((run?.revision ?? null) !== runRevision) {
    throw changedFromServer(
      "These seats have changed since you started. Choose the file again to see them."
    );
  }
}

const orNone = (text: string | null, most: number): string | null =>
  isBlank(text) ? null : cut(text, most);

/** The run once this sheet is in it: a new one, or the one there is with its revision moved on. */
export function runAfter(
  { set, week, schedule, run, runName }: Place,
  { fileName, fingerprint }: Sheet,
  season: string,
  createdAt: string
): ElectiveRun {
  return {
    ...(run ?? {
      id: newId(),
      season,
      name: runName,
      electiveSet: set.id,
      week: week.id,
      schedule: schedule.id,
      status: "Committed",
      revision: 0,
      createdAt,
      timesFingerprint: null,
      dropped: [],
      finalSchedule: null,
      finalizedAt: null,
      newVersionOf: null
    }),
    revision: (run?.revision ?? 0) + 1,
    sourceFile: orNone(fileName, 255),
    sourceFingerprint: orNone(fingerprint, 64)
  };
}
