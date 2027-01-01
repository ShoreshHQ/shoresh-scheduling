/**
 * Which of a season's rows one program's week holds (Apex GeneratedSetup, GeneratedInputs): its own
 * divisions, groups, time blocks, and fixed and recurring activities. Every other kind is the season's,
 * whole: who can do an activity names another program's groups too, or it would be open to everyone.
 */
import type { SeasonSetup } from "./setup.ts";

export function rowsOfProgram(
  setup: SeasonSetup,
  program: string
): SeasonSetup {
  const its = <T extends { readonly program: string }>(
    rows: readonly T[]
  ): T[] => rows.filter((row) => row.program === program);
  const divisions = its(setup.divisions);
  const ids = new Set(divisions.map(({ id }) => id));
  return {
    ...setup,
    divisions,
    groups: setup.groups.filter(({ division }) => ids.has(division)),
    timeBlocks: its(setup.timeBlocks),
    fixedActivities: its(setup.fixedActivities),
    recurringActivities: its(setup.recurringActivities)
  };
}
