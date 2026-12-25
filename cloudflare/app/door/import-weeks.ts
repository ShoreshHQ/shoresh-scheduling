/**
 * The weeks follow a program's new days in an import as they do by hand (WEEK-2.7), but as the
 * import's own change, so that its Undo puts them back (Apex SetupWrite rule 5).
 */
import type { Program, Week } from "../../../screens/setup/setup.ts";
import { weekRefusal } from "../../../screens/setup/weeks.ts";
import {
  weeksCouldNotFollow,
  weeksFollow,
  weeksFollowedSays
} from "../../../screens/setup/weeks-follow.ts";
import { refusalFromServer } from "./errors.ts";
import type { Writer } from "./import-writer.ts";
import type { Words } from "./words.ts";

/** A schedule, whichever it is, by its week and the dates it holds. */
interface Scheduled {
  readonly week: string;
  readonly days: readonly { readonly date: string }[];
}

/** What the weeks did, or why they stayed, in the screen's sentence; null when nothing asked them to. */
export function followDays(
  writer: Writer,
  schedules: readonly Scheduled[],
  words: Words
): string | null {
  const { draft } = writer;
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
    refuseWeeks(
      draft.rows("Week") as unknown as Week[],
      new Set(followed.moved.map(({ week }) => week)),
      words
    );
  }
  return weeksFollowedSays(followed, season, weeks, words);
}

function refuseWeeks(
  weeks: readonly Week[],
  moved: ReadonlySet<string>,
  words: Words
): void {
  for (const week of weeks.filter(({ id }) => moved.has(id))) {
    const others = weeks.filter(({ id }) => id !== week.id);
    const why = weekRefusal(week, others, words, week.name);
    if (why !== null) {
      throw refusalFromServer(weeksCouldNotFollow(why, words));
    }
  }
}
