/** A week and everything needed to say it. */
import type { OpenedWeek } from "../records/records.ts";
import type { CampWords } from "./camp-words.ts";
import type { AtCamp } from "./cells.ts";
import type { DayName } from "./days.ts";

export interface Week {
  readonly opened: OpenedWeek;
  readonly words: CampWords;
  readonly dayName: (date: string) => DayName;
  readonly atCamp: AtCamp;
}
