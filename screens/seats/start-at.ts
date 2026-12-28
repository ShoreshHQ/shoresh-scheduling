/**
 * Where Elective Seats stands in a season: an elective set, a week, a schedule and a run, always one that
 * goes with the others. Which it starts on, and which it falls back to when one is gone.
 */

export interface Named {
  readonly id: string;
  readonly name: string;
}
/** A week's working schedule: "Generated Schedule · Published". */
export interface WeekSchedule extends Named {
  readonly weekId: string;
}
/** One run in the season's list: a draft being worked on (`Committed`), or final. */
export interface RunInfo {
  readonly id: string;
  readonly setId: string;
  readonly weekId: string;
  readonly scheduleId: string;
  readonly status: "Committed" | "Final";
}
/** What of a season's setup says where a run can be. */
export interface SeatsSetup {
  readonly seasonId: string;
  readonly sets: readonly Named[];
  readonly weeks: readonly Named[];
  readonly schedules: readonly WeekSchedule[];
}
export interface Spot {
  readonly setId: string | null;
  readonly weekId: string | null;
  readonly scheduleId: string | null;
  readonly runId: string | null;
}
/** Where another screen sends a person: any of it may be gone since. */
export type SentTo = { readonly [part in keyof Spot]?: Spot[part] | undefined };

/** What there is to stand on. */
export interface Season extends Omit<SeatsSetup, "seasonId"> {
  /** The first made first. */
  readonly runs: readonly RunInfo[];
}

export const NOWHERE: Spot = {
  setId: null,
  weekId: null,
  scheduleId: null,
  runId: null
};

export const schedulesIn = (
  { schedules }: Pick<Season, "schedules">,
  weekId: string | null
): readonly WeekSchedule[] =>
  schedules.filter((schedule) => schedule.weekId === weekId);

/** A set's runs on a week's schedule, the newest first. */
export const versionsAt = <Run extends RunInfo>(
  runs: readonly Run[],
  { setId, weekId, scheduleId }: Spot
): readonly Run[] =>
  runs
    .filter(
      (run) =>
        run.setId === setId &&
        run.weekId === weekId &&
        run.scheduleId === scheduleId
    )
    .reverse();

const has = (
  rows: readonly { readonly id: string }[],
  id: string | null | undefined
): boolean => rows.some((row) => row.id === id);

/**
 * The spot with a schedule of its week and a run of its schedule. A schedule not the week's gives way to
 * the one its set's latest run is on (as Roots counts it), else the first; a run not the schedule's, to its
 * draft, else its newest.
 */
export function settled(spot: Spot, { schedules, runs }: Season): Spot {
  const options = schedulesIn({ schedules }, spot.weekId);
  const latest = runs.findLast(
    ({ setId, weekId, scheduleId }) =>
      setId === spot.setId && weekId === spot.weekId && has(options, scheduleId)
  );
  const at = {
    ...spot,
    scheduleId: has(options, spot.scheduleId)
      ? spot.scheduleId
      : (latest?.scheduleId ?? options[0]?.id ?? null)
  };
  const versions = versionsAt(runs, at);
  const draft = versions.find(({ status }) => status === "Committed");
  return {
    ...at,
    runId: has(versions, spot.runId)
      ? spot.runId
      : ((draft ?? versions[0])?.id ?? null)
  };
}

/** The spot moved to the run asked for, when that is one of its set and week; null when it isn't. */
export function onRun(
  spot: Spot,
  { scheduleId, runId }: SentTo,
  { runs }: Pick<Season, "runs">
): Spot | null {
  const run = runs.find(
    (one) =>
      one.id === runId &&
      one.setId === spot.setId &&
      one.weekId === spot.weekId &&
      one.scheduleId === scheduleId
  );
  return run ? { ...spot, scheduleId: run.scheduleId, runId: run.id } : null;
}

/** As it was, else where the person was sent, else the latest run's set and week, else the first. */
export function setAndWeek(spot: Spot, sent: SentTo, season: Season): Spot {
  const latest = season.runs.at(-1);
  const kept = (
    rows: readonly Named[],
    now: string | null,
    asked: string | null | undefined,
    last: string | undefined
  ): string | null =>
    [now, asked].find((id) => has(rows, id)) ?? last ?? rows[0]?.id ?? null;
  return {
    ...spot,
    setId: kept(season.sets, spot.setId, sent.setId, latest?.setId),
    weekId: kept(season.weeks, spot.weekId, sent.weekId, latest?.weekId)
  };
}
