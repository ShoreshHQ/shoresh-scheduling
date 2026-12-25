/**
 * Time blocks, as on Shoresh desktop (timeBlockLabel.js, timeBlockRange.js): a block with no name
 * is named by its time range ("9:00 AM – 9:45 AM"), one with no part of day gets the part its start
 * falls in (CORE-1.6, PROG-1.4), and its end is after its start.
 *
 * Today's copies: `c/newRows` partOfDay (minutes), Apex `TimeBlockTriggerHandler` (the range, the
 * part of day, and a name that follows the times) and the validation rule `TimeBlock__c.EndAfterStart`.
 */
import { named, nameTooLong, REQUIRED_BLANK } from "./names.ts";
import type { TimeBlock } from "./setup.ts";

export { REQUIRED_BLANK };

export type PartOfDay = TimeBlock["partOfDay"];

/** Minutes after midnight of `09:45`. */
export function minutesOf(clock: string): number {
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * A time block's part of day from its start (minutes after midnight): Morning before noon,
 * Afternoon from noon on (CORE-1.6; day camps have no evening). PROG-1.4.
 */
export function partOfDay(minutes: number): PartOfDay {
  return minutes < 12 * 60 ? "Morning" : "Afternoon";
}

/** "1:35 PM": a 12-hour clock with no leading zero on the hour; 0:05 is "12:05 AM". */
export function clock12(clock: string): string {
  const minutes = minutesOf(clock);
  const hour = Math.floor(minutes / 60);
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  const past = String(minutes % 60).padStart(2, "0");
  return `${String(shown)}:${past} ${hour < 12 ? "AM" : "PM"}`;
}

/** "9:00 AM – 9:45 AM": the name a block with no name is given. */
export function rangeLabel(start: string, end: string): string {
  return `${clock12(start)} – ${clock12(end)}`;
}

/** Why a block's times are refused: the validation rule `EndAfterStart`. */
export const END_NOT_AFTER_START = "The end time must be after the start time.";

export interface TimeBlockTyped {
  readonly name: string;
  readonly startTime: string;
  readonly endTime: string;
  /** "" is "From start time", the choice the table starts with (program.js `blockDefaults`). */
  readonly partOfDay: PartOfDay | "";
}

/**
 * Why a time block as typed is refused, or null, said with the block's name as every screen save
 * says it (ScreenErrors.withName). A block already saved is named by the name it has, so a refused
 * rename takes `savedName`.
 */
export function timeBlockRefusal(
  typed: TimeBlockTyped,
  savedName?: string
): string | null {
  const says = (message: string): string =>
    named(savedName ?? typed.name, message);
  const tooLong = nameTooLong(typed.name, savedName);
  if (tooLong !== null) {
    return tooLong;
  }
  if (typed.startTime === "" || typed.endTime === "") {
    return says(REQUIRED_BLANK);
  }
  return minutesOf(typed.endTime) <= minutesOf(typed.startTime)
    ? says(END_NOT_AFTER_START)
    : null;
}

/**
 * A new time block as it is saved: a blank name is the range, a blank part of day comes from the
 * start; a name or part of day a person chose is never touched. The times must be fit (see
 * `timeBlockRefusal`).
 */
export function newTimeBlock(
  typed: TimeBlockTyped
): Pick<TimeBlock, "name" | "startTime" | "endTime" | "partOfDay"> {
  return {
    name:
      typed.name.trim() === ""
        ? rangeLabel(typed.startTime, typed.endTime)
        : typed.name,
    startTime: typed.startTime,
    endTime: typed.endTime,
    partOfDay:
      typed.partOfDay === ""
        ? partOfDay(minutesOf(typed.startTime))
        : typed.partOfDay
  };
}

/**
 * A saved block whose times change: its name follows them when the name was the old range and
 * is not changed in the same save; a name a person chose stays.
 */
export function nameAfterTimesChange(
  was: Pick<TimeBlock, "name" | "startTime" | "endTime">,
  now: Pick<TimeBlock, "name" | "startTime" | "endTime">
): string {
  const moved = now.startTime !== was.startTime || now.endTime !== was.endTime;
  const wasRange = was.name === rangeLabel(was.startTime, was.endTime);
  return now.name === was.name && moved && wasRange
    ? rangeLabel(now.startTime, now.endTime)
    : now.name;
}
