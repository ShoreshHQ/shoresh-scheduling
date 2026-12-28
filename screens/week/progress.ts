/**
 * What a build is doing now, in the camp's words: the sentences of today's Generated Schedule
 * (force-app/main/default/lwc/generatedSchedule/progressWords.js). The core says only a code and
 * ids (docs/engine/protocol.md, "What the build is doing now").
 */
import type { CampWeek } from "../records/records.ts";
import type { CampWords } from "./camp-words.ts";
import type { DayName } from "./days.ts";

/** The core's `watch.now`. */
export interface Now {
  readonly code: string;
  readonly date?: string | null;
  readonly toDate?: string | null;
  readonly groupId: string | null;
  readonly forGroupId?: string | null;
  readonly blockId: string | null;
  readonly activityId: string | null;
  readonly toActivityId: string | null;
  readonly times: number | null;
}

/** "Badgers" is "Badgers'", "Bunk 3" is "Bunk 3's". */
function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

function timesWord(n: number): string {
  if (n === 1) {
    return "once";
  }
  return n === 2 ? "twice" : `${String(n)} times`;
}

function named(
  records: readonly { readonly id: string; readonly name: string }[]
): (id: string | null | undefined) => string {
  const names = new Map(records.map(({ id, name }) => [id, name]));
  return (id) => (id == null ? "" : (names.get(id) ?? ""));
}

/** Says one `now`, or null when it names something setup no longer has: the last line stays. */
export function progressLines(
  week: CampWeek,
  words: CampWords,
  dayName: (date: string) => DayName
): (now: Now) => string | null {
  const groupOf = named(week.groups);
  const activityOf = named(week.activities);
  const blockOf = named(week.schedule.days.flatMap(({ blocks }) => blocks));
  const dayOf = (date: string | null | undefined): string =>
    date == null ? "" : dayName(date).long;
  return (now) => {
    const day = dayOf(now.date);
    const group = groupOf(now.groupId);
    const block = blockOf(now.blockId);
    const activity = activityOf(now.activityId);
    const to = activityOf(now.toActivityId);
    const cell = `${possessive(day)} ${block}`;
    const when = (names: string[], line: string): string | null =>
      names.every((name) => name !== "") ? line : null;
    switch (now.code) {
      case "read":
        return "Reading your setup";
      case "fixed":
        return `Putting in what you changed or locked, ${words.manyIn("FixedActivity")} and ${words.manyIn("RecurringActivity")}`;
      case "options":
        return when(
          [block, group, day],
          `Finding everything that can go in ${block} for ${group} on ${day}`
        );
      case "place":
        return when(
          [activity, group, day, block],
          `Placing ${activity} for ${group} in ${cell}`
        );
      case "fill":
        return when(
          [group, day, block],
          `Finding something for ${group} in ${cell}`
        );
      case "short":
        return when(
          [group, activity],
          `Finding a time for ${group} to have ${activity}`
        );
      case "full":
        return when(
          [activity, group, to, day, block],
          `${activity} is full, so moving ${group} to ${to} for ${cell}`
        );
      case "move":
        return when(
          [group, activity, to, day, block],
          `Moving ${group} from ${activity} to ${to} for ${cell}`
        );
      case "shift":
        return when(
          [group, activity, day, block],
          `Moving ${possessive(group)} ${activity} to ${cell}`
        );
      case "blank":
        return when(
          [group, day, block],
          `Making sure ${group} has something in ${cell}`
        );
      case "search":
        return when(
          [group, day],
          `Checking every way to fill ${possessive(group)} ${day}`
        );
      case "searchDay":
        return when([day], `Checking every way to fill ${day}`);
      case "needed":
        return when(
          [day],
          `Rearranging ${day} so each ${words.oneIn("Group")} gets what it still needs`
        );
      case "across": {
        const toDay = dayOf(now.toDate);
        return when(
          [group, activity, day, toDay, to, now.times ? "times" : ""],
          `Moving ${possessive(group)} ${activity} from ${day} to ${toDay} so they get ${to} ${timesWord(now.times ?? 0)}`
        );
      }
      case "trade": {
        const forGroup = groupOf(now.forGroupId);
        return when(
          [group, day, block, forGroup, to],
          `Leaving ${possessive(group)} ${block} on ${day} open, so ${forGroup} gets ${to}`
        );
      }
      case "again":
        return `Trying a second way, to keep the better ${words.oneIn("Week")}`;
      case "imported":
        return `Building from the imported ${words.oneIn("Week")}, to compare`;
      default:
        return null;
    }
  };
}
