/** What every family of calls reads the camp through: its setup, a week of it, and its schedules. */
import type { Day, OpenedWeek } from "../../../screens/records/records.ts";
import type { CampInTab } from "./camp.ts";
import { refusalFromServer, thrown } from "./errors.ts";
import { schedule, SCHEDULES, type Schedule } from "./schedules.ts";
import type { Camp } from "./set-times.ts";

export type Row = Readonly<Record<string, unknown>>;
export type Week = Camp & OpenedWeek;

/**
 * The answers made of more than one family's facts. Each family gives its own part, in its own file
 * (`Family`), and door.ts puts them together: none knows another's.
 */
export type Whole = "seasonSetup" | "weekInputs" | "roots";

/** The one week the trial's records build, once it is built. */
export const DRAFT = "generated-draft";
export const draftOf = (week: OpenedWeek): string | null =>
  week.schedule.option === null ? null : DRAFT;

export const textOr = (value: unknown, or: string): string =>
  typeof value === "string" ? value : or;

export interface Here {
  readonly camp: CampInTab;
  readonly setup: CampInTab["setup"];
  /** A week by its program and week, or this camp's own when none are named. */
  readonly opened: (program?: unknown, week?: unknown) => Promise<Week>;
  /** Every schedule there is: the built week, and those kept. */
  readonly schedules: () => Promise<Omit<Schedule, "revision">[]>;
  /** The week a schedule is of, with that schedule's days; one that isn't there is refused. */
  readonly ofSchedule: (scheduleId: unknown) => Promise<Week>;
  /** Every family's part of this answer, together. */
  readonly whole: (which: Whole, week: Week) => Promise<Row>;
}

/** A week says setup's names as they are now (WEEK-6.21). */
function namedNow(week: Week): Week {
  const names = new Map(
    [
      week.groups,
      week.timeBlocks,
      week.activities,
      week.fixedActivities,
      week.recurringActivities,
      week.electiveSets
    ].flatMap((rows) => rows.map(({ id, name }) => [id, name] as const))
  );
  const named = <
    T extends { readonly id: string | null; readonly name: string }
  >(
    rows: readonly T[]
  ): T[] =>
    rows.map((one) => ({
      ...one,
      name: (one.id === null ? undefined : names.get(one.id)) ?? one.name
    }));
  // One at other times than setup's keeps its saved name too, until the week is updated to match.
  const isMoved = (block: Day["blocks"][number]): boolean =>
    week.timeBlocks.some(
      ({ id, startTime, endTime }) =>
        id === block.id &&
        (startTime !== block.startTime || endTime !== block.endTime)
    );
  return {
    ...week,
    schedule: {
      ...week.schedule,
      days: week.schedule.days.map((one) => ({
        ...one,
        blocks: one.blocks.flatMap((block) =>
          isMoved(block) ? [block] : named([block])
        ),
        groups: named(one.groups),
        items: named(one.items)
      }))
    }
  };
}

export function hereIn(
  camp: CampInTab,
  whole: Here["whole"] = () => Promise.resolve({})
): Here {
  const setup = async (): ReturnType<CampInTab["setup"]> => {
    try {
      return await camp.setup();
    } catch {
      throw thrown({ kind: "noAnswer" });
    }
  };

  const opened = async (program?: unknown, week?: unknown): Promise<Week> => {
    const here = await setup();
    const read = await camp.records.read({
      what: "week",
      season: here.season.id,
      program: textOr(program, here.program.id),
      week: textOr(week, here.week.id)
    });
    if ("failure" in read) {
      throw thrown(read.failure);
    }
    return namedNow({ ...here, ...read.answer });
  };

  const schedules = async (): ReturnType<Here["schedules"]> => {
    const week = await opened();
    const draft = draftOf(week);
    return [
      ...(draft === null
        ? []
        : [
            {
              id: draft,
              program: week.program.id,
              week: week.week.id,
              status: "Draft" as const,
              origin: "Generated" as const,
              name: null,
              ...week.schedule
            }
          ]),
      ...camp.kept(SCHEDULES, schedule)
    ];
  };

  const ofSchedule = async (scheduleId: unknown): Promise<Week> => {
    const kept = camp
      .kept(SCHEDULES, schedule)
      .find((one) => one.id === scheduleId);
    if (kept !== undefined) {
      const { option, notes, days, revision } = kept;
      const week = await opened(kept.program, kept.week);
      return namedNow({
        ...week,
        schedule: { option, notes, days },
        seen: String(revision)
      });
    }
    const week = await opened();
    if (draftOf(week) !== scheduleId) {
      throw refusalFromServer("That schedule wasn't found. Reload the page.");
    }
    return week;
  };

  return { camp, setup, opened, schedules, ofSchedule, whole };
}
