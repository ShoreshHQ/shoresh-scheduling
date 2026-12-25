/**
 * When an activity does not run (`ActivityOffTime__c`, ADR 0031): the boxes of "When it runs" the
 * director unticked, each a time block on a day. A row with only a day or only a time block is not a
 * box and counts for nothing (`ActivityOffTimes.of`): the screen and the engine read only boxes.
 */
import { otherSeason, sameSeason } from "./links.ts";
import type { OffTime } from "./setup.ts";
import { WEEKDAYS } from "./weekdays.ts";
import type { SetupWords } from "./words.ts";

/** `ActivityOffTimes.rows`: a box that isn't a time block and a weekday. */
export const NOT_A_BOX =
  "When it runs can only name days and time blocks of this season.";

/** One box, "<time block id>|Monday" (`ActivityOffTimes.key`). */
export function boxKey(timeBlock: string, day: string): string {
  return `${timeBlock}|${day}`;
}

/** The boxes an activity has unticked: only rows with both a day and a time block count. */
export function offBoxes(
  rows: readonly OffTime[],
  activity: string
): ReadonlySet<string> {
  return new Set(
    rows.flatMap((row) =>
      row.activity === activity && row.timeBlock !== null && row.day !== null
        ? [boxKey(row.timeBlock, row.day)]
        : []
    )
  );
}

/** Whether an activity runs in a time block on a day (`ActivityOffTimes.runs`). */
export function runsAt(
  rows: readonly OffTime[],
  activity: string,
  timeBlock: string,
  day: string
): boolean {
  return !offBoxes(rows, activity).has(boxKey(timeBlock, day));
}

/**
 * The rows for the boxes a save sends, each once (`ActivityOffTimes.rows`), or the refusal: a box
 * that is not a time block and a weekday (the panel's words, for the first such box), else a time
 * block of another season (its trigger's sentence, `offTimeSeasonRefusal`: the rows are made first
 * and the trigger sees them after). A weekday is spelled as stored, capitals and all.
 * `blocks.inSeason`: the ids of the activity's season's time blocks; `blocks.elsewhere`: of other
 * seasons'.
 */
export function rowsForBoxes(
  boxes: readonly string[],
  blocks: {
    readonly inSeason: ReadonlySet<string>;
    readonly elsewhere: ReadonlySet<string>;
  },
  words: SetupWords
):
  | { readonly rows: readonly { timeBlock: string; day: string }[] }
  | {
      readonly refused: string;
    } {
  const rows: { timeBlock: string; day: string }[] = [];
  for (const box of new Set(boxes)) {
    const at = box.indexOf("|");
    const timeBlock = at < 0 ? box : box.slice(0, at);
    const day = at < 0 ? "" : box.slice(at + 1);
    if (
      !(blocks.inSeason.has(timeBlock) || blocks.elsewhere.has(timeBlock)) ||
      !(WEEKDAYS as readonly string[]).includes(day)
    ) {
      return { refused: NOT_A_BOX };
    }
    rows.push({ timeBlock, day });
  }
  return rows.some(({ timeBlock }) => blocks.elsewhere.has(timeBlock))
    ? { refused: otherSeason(words, "TimeBlock", "Activity") }
    : { rows };
}

/** `ActivityOffTimeTriggerHandler`: the time block must be the activity's season's. */
export function offTimeSeasonRefusal(
  seasons: { readonly activity: string | null; readonly block: string | null },
  words: SetupWords
): string | null {
  return sameSeason(seasons.activity, seasons.block)
    ? null
    : otherSeason(words, "TimeBlock", "Activity");
}
