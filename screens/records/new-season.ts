/**
 * A new season as the rows that make it: the season, its first program and its weeks, sent in one
 * save, so a camp starts with all three or none.
 */
import { refused, type Answer } from "./failure.ts";
import type { SetupChange } from "./setup.ts";
import { newProgramDays, newProgramSortOrder } from "../setup/program.ts";
import {
  NEW_SEASON,
  seasonRefusals,
  type SeasonTyped
} from "../setup/season.ts";
import type { Weekday } from "../setup/weekdays.ts";
import { weeksToFill } from "../setup/weeks.ts";
import type { SetupWords } from "../setup/words.ts";

export interface NewSeason extends SeasonTyped {
  readonly program: string;
  /** The days the program runs; Monday to Friday when nobody says (PROG-1.3). */
  readonly days?: readonly Weekday[];
}

/** `newId` makes each row its own id. Refused as the save would be, or when its
 * dates hold no day the program runs. */
export function newSeason(
  { name, startDate, endDate, program, days = newProgramDays([]) }: NewSeason,
  words: SetupWords,
  newId: () => string = () => crypto.randomUUID()
): Answer<SetupChange> {
  const season = { id: newId(), name, startDate, endDate, ...NEW_SEASON };
  const [wrong] = seasonRefusals(season, [], words);
  if (wrong !== undefined) {
    return refused("notAllowed", {
      kind: "seasons",
      id: season.id,
      about: wrong.field,
      words: wrong.says
    });
  }
  const first = {
    id: newId(),
    name: program,
    days: [...days],
    sortOrder: newProgramSortOrder(0)
  };
  const filled = weeksToFill(season, [], [first], words);
  return "refused" in filled
    ? refused("noWeeks", { words: filled.refused })
    : {
        answer: {
          what: "setup",
          season: season.id,
          seen: null,
          rows: [
            { do: "add", kind: "seasons", row: season },
            { do: "add", kind: "programs", row: first },
            ...filled.weeks.map((week) => ({
              do: "add" as const,
              kind: "weeks" as const,
              row: { id: newId(), ...week }
            }))
          ]
        }
      };
}
