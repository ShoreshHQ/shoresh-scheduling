/** What stands over a run: the screen's name, and which week, set and schedule it is of. */
import type { SeatsState } from "./open-run.ts";
import type { Named } from "./start-at.ts";
import type { SeatWords } from "./words.ts";

/** A choice of one. `chosen` is null when what was chosen is gone and there is nothing to choose. */
export interface Choice {
  readonly label: string;
  readonly chosen: string | null;
  readonly from: readonly Named[];
}
export interface Where {
  readonly week: Choice;
  /** The only set there is just named: there is nothing to choose. */
  readonly set: Choice | string;
  /** Only when the week has more than one. */
  readonly schedule: Choice | null;
}
export interface Heading {
  /** "Elective Seats", or the camp's "Chug Spots". */
  readonly title: string;
  /** Null until the season's runs are read, and in a season with no elective set. */
  readonly where: Where | null;
}

export function headingOf(
  state: SeatsState<unknown, unknown>,
  words: SeatWords
): Heading {
  const title = `${words.s("Elective")} ${words.p("Seats")}`;
  if (state.is !== "open" || state.noSets !== null) {
    return { title, where: null };
  }
  const { at, sets, weeks, schedules } = state;
  return {
    title,
    where: {
      week: { label: words.s("Week"), chosen: at.weekId, from: weeks },
      set:
        sets.length > 1
          ? { label: words.s("ElectiveSet"), chosen: at.setId, from: sets }
          : (sets.find(({ id }) => id === at.setId)?.name ?? ""),
      schedule:
        schedules.length > 1
          ? { label: "Schedule", chosen: at.scheduleId, from: schedules }
          : null
    }
  };
}
