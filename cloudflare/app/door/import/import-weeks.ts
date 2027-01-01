/**
 * The weeks follow a program's new days in an import as they do by hand (WEEK-2.7), but as the
 * import's own change, so that its Undo puts them back (Apex SetupWrite rule 5).
 */
import type { Program } from "../../../../screens/setup/setup.ts";
import { weeksToFill } from "../../../../screens/setup/weeks.ts";
import {
  weeksFollow,
  weeksFollowedSays
} from "../../../../screens/setup/weeks-follow.ts";
import { changedFromServer, refusalFromServer } from "../shared/errors.ts";
import type { WeekToFill } from "./import-plan.ts";
import type { Saving, Writer } from "./import-writer.ts";
import { newId } from "../shared/setup-edit.ts";
import type { Words } from "../shared/words.ts";

/** A schedule, whichever it is, by its week and the dates it holds. */
interface Scheduled {
  readonly week: string;
  readonly days: readonly { readonly date: string }[];
}

/**
 * What the weeks did, or why they stayed, in the screen's sentence; null when nothing asked them to, or
 * when the import writes any of the season's weeks itself: then all are as it leaves them
 * (SetupWrite.weeksWritten).
 */
export function followDays(
  writer: Writer,
  schedules: readonly Scheduled[],
  words: Words
): string | null {
  const { draft, made, changes } = writer;
  if (
    [...made, ...changes].some((one) => "term" in one && one.term === "Week")
  ) {
    return null;
  }
  const programs = draft.rows("Program") as unknown as Program[];
  const hasNewDays = draft.now.programs.some(({ id, days }) => {
    const now = programs.find((one) => one.id === id)?.days ?? days;
    return now.length !== days.length || now.some((day) => !days.includes(day));
  });
  const { season, weeks } = draft.now;
  const followed = hasNewDays
    ? weeksFollow(season, weeks, programs, () =>
        schedules.flatMap(({ week, days }) =>
          days.map(({ date }) => ({ week, date }))
        )
      )
    : null;
  if (followed === null) {
    return null;
  }
  if ("moved" in followed) {
    for (const { week, startDate, endDate } of followed.moved) {
      const was = draft.row("Week", week);
      if (was !== undefined) {
        writer.change("Week", was, { startDate, endDate });
      }
    }
  }
  return weeksFollowedSays(followed, season, weeks, words);
}

/**
 * A season with no weeks gets them from its dates, as "Fill in weeks" makes them, with the names the
 * review showed (ImportWorkbookExtras.fillWeeks). Only as it showed them: with weeks or other dates
 * since, the file is read again.
 */
export function fillWeeks(
  { draft, keys, writer }: Saving,
  asked: readonly WeekToFill[],
  words: Words
): void {
  const [first] = asked;
  if (first === undefined) {
    return;
  }
  const { season, weeks, programs } = draft.now;
  if (weeks.length > 0) {
    throw changedFromServer(
      `The ${words.pIn("Week")} changed since you chose the file. Choose it again.`
    );
  }
  const filled = weeksToFill(
    season,
    weeks,
    first.days.length === 0 ? programs : [{ days: first.days }],
    words
  );
  if (
    "refused" in filled ||
    filled.weeks.length !== asked.length ||
    filled.weeks.some(({ startDate }, i) => startDate !== asked[i]?.start)
  ) {
    throw refusalFromServer(
      `This ${words.sIn("Season")}'s dates changed after the file was read. Choose the file again.`
    );
  }
  filled.weeks.forEach((week, i) => {
    const id = newId();
    writer.add("Week", { id }, { ...week, name: asked[i]?.name });
    keys.add(`Week:${week.startDate}`, "Week", id);
  });
}
