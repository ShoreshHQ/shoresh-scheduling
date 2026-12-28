/** How electives say a time, a rank and the camp's own words. */
import type { DayName } from "../week/days.ts";
import { clock } from "../week/grid.ts";
import type { ElectiveTime } from "./reading.ts";

export type SeatTerm =
  | "Activity"
  | "Camper"
  | "Division"
  | "Elective"
  | "ElectiveSet"
  | "Group"
  | "LinkedChoice"
  | "Seats"
  | "TimeBlock"
  | "Week";

/** The camp's words, in the ways these sentences use them (`setup/words.ts` SetupWords). */
export interface SeatWords {
  /** On its own, as a heading or a button has it: "Bunk", "Bunks". */
  readonly s: (term: SeatTerm) => string;
  readonly p: (term: SeatTerm) => string;
  /** Inside a sentence: "bunk", or the camp's own word as it typed it. */
  readonly sIn: (term: SeatTerm) => string;
  readonly pIn: (term: SeatTerm) => string;
  /** `sIn` with its article: "a time block". */
  readonly aIn: (term: SeatTerm) => string;
  /** At the start of a line. */
  readonly sFirst: (term: SeatTerm) => string;
  readonly pFirst: (term: SeatTerm) => string;
}
/** What a day is called in this season (WEEK-1.5 to 1.7). */
export type SaysDay = (date: string) => Pick<DayName, "long" | "short">;

const startOf = ({ startTime, blockName }: ElectiveTime): string =>
  startTime ? clock(startTime).short : blockName;

/** "Tue 12:30", or "Tue Period 1" where the time block has no start. */
export const timeLabel = (time: ElectiveTime, dayName: SaysDay): string =>
  `${dayName(time.day).short} ${startOf(time)}`;
/** "Tuesday 12:30": in full, to be read out. */
export const timeWords = (time: ElectiveTime, dayName: SaysDay): string =>
  `${dayName(time.day).long} ${startOf(time)}`;

/** How a camper ranked an activity, as the core read it. */
export interface Ranked {
  readonly rank: number;
  /** "unordered-set": one of several in no order, so its rank is never said. */
  readonly kind: string | null;
}
export const isInOrder = ({ kind }: Ranked): boolean =>
  kind !== "unordered-set";

export function ordinal(n: number): string {
  const isTeen = n % 100 >= 11 && n % 100 <= 13;
  const ending = isTeen ? undefined : ["th", "st", "nd", "rd"][n % 10];
  return `${String(n)}${ending ?? "th"}`;
}

/** What follows an elective a camper has: "2nd"; nothing for their first choice; null, not one they chose. */
export function rankWords(ranked: Ranked | null): string {
  if (ranked === null) {
    return "Not chosen";
  }
  if (!isInOrder(ranked)) {
    return "One of their choices";
  }
  return ranked.rank === 1 ? "" : ordinal(ranked.rank);
}
