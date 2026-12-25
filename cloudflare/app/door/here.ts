/** What every family of calls reads the camp through: its setup, a week of it, and the week's schedule. */
import type { OpenedWeek } from "../../../screens/records/records.ts";
import type { CampInTab } from "./camp.ts";
import { refusalFromServer, thrown } from "./errors.ts";

/** The week's one schedule, once it is built. */
export const DRAFT = "generated-draft";
export const draftOf = (week: OpenedWeek): string | null =>
  week.schedule.option === null ? null : DRAFT;

export const textOr = (value: unknown, or: string): string =>
  typeof value === "string" ? value : or;

export interface Here {
  readonly camp: CampInTab;
  readonly setup: CampInTab["setup"];
  /** A week by its program and week, or this camp's own when none are named. */
  readonly opened: (program?: unknown, week?: unknown) => Promise<OpenedWeek>;
  /** The week a schedule is of; a schedule that isn't there is refused. */
  readonly ofSchedule: (scheduleId: unknown) => Promise<OpenedWeek>;
}

export function hereIn(camp: CampInTab): Here {
  const setup = async (): ReturnType<CampInTab["setup"]> => {
    try {
      return await camp.setup();
    } catch {
      throw thrown({ kind: "noAnswer" });
    }
  };

  const opened = async (
    program?: unknown,
    week?: unknown
  ): Promise<OpenedWeek> => {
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
    return read.answer;
  };

  const ofSchedule = async (scheduleId: unknown): Promise<OpenedWeek> => {
    const week = await opened();
    if (draftOf(week) !== scheduleId) {
      throw refusalFromServer("That schedule wasn't found. Reload the page.");
    }
    return week;
  };

  return { camp, setup, opened, ofSchedule };
}
