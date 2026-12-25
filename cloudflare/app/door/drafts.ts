/** A week's two drafts, each its own screen's: Generated Schedule's and Manual Build's. */
import type { Day } from "../../../screens/records/records.ts";
import { refusalFromServer } from "./errors.ts";
import { draftOf, type Here, type Week } from "./here.ts";
import { schedule, SCHEDULES, type Schedule } from "./schedules.ts";
import { inSentence } from "./words.ts";

export type Screen = "Generated" | "Manual";

export interface Draft {
  readonly id: string;
  readonly origin: Screen;
  readonly option: number | null;
  /** Its week, opened with this draft's days by setup's names now, as its screen shows them. */
  readonly week: Week;
  /**
   * What a version of it keeps: a Manual Build draft's days with the names they were saved with, and
   * the built week's as its screen shows them.
   */
  readonly days: readonly Day[];
}

/** ScreenErrorWords.SCHEDULE_NOT_FOUND. */
export const NOT_FOUND =
  "That schedule was not found, or you do not have access to it.";

/** The Generated Schedule draft this week was opened with, or null before it is built. */
export async function generatedDraft(
  { schedules }: Pick<Here, "schedules">,
  week: Week
): Promise<Draft | null> {
  const id = draftOf(week.program.id, week.week.id);
  return (await schedules()).some((one) => one.id === id)
    ? {
        id,
        origin: "Generated",
        option: week.schedule.option,
        week,
        days: week.schedule.days
      }
    : null;
}

/** Every schedule kept, whoever made it, first made first. */
export const keptSchedules = ({ camp }: Pick<Here, "camp">): Schedule[] =>
  camp.kept(SCHEDULES, schedule);

/** The draft this screen may change, or refused (GeneratedDrafts.lockedToEdit, ManualDrafts.locked). */
export async function draftToEdit(
  here: Here,
  scheduleId: unknown,
  screen: Screen
): Promise<Draft> {
  const found = (await here.schedules()).find(({ id }) => id === scheduleId);
  if (found === undefined) {
    throw refusalFromServer(NOT_FOUND);
  }
  const week = await here.ofSchedule(found.id);
  if (
    found.status !== "Draft" ||
    (screen === "Manual" && found.origin !== screen)
  ) {
    throw refusalFromServer(
      `A saved ${inSentence(week, "Version")} can't be changed.`
    );
  }
  if (found.origin !== screen) {
    throw refusalFromServer(
      `Only this ${inSentence(week, "Week")}'s Generated Schedule can be saved here. Reload the page.`
    );
  }
  const { id, option, days } = found;
  return { id, origin: screen, option, week, days };
}
