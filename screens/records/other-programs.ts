/**
 * What the season's other programs do in one program's week, for the places and activities they share
 * (PROG-4.1 to 4.3): their published schedule, and on a day with none, their fixed and recurring
 * activities where setup puts them. The core works it out (`otherProgramsUse`); a draft is never sent.
 */
import type { Answer } from "./failure.ts";
import type { CampWeek, Day } from "./records.ts";
import {
  SET_TIME_KINDS,
  setTimesForCore,
  type SetTimesOf
} from "./set-times-for-core.ts";
import type { SeasonSetup } from "./setup.ts";

export type OtherProgramUse = CampWeek["otherPrograms"][number];

/** What of a season the question is made of. */
export const OTHER_PROGRAM_KINDS = [...SET_TIME_KINDS, "activities"] as const;

/** Another program's published schedule of the same week. */
export interface PublishedWeek {
  readonly program: string;
  readonly days: readonly Pick<
    Day,
    "date" | "blocks" | "groups" | "items" | "rows"
  >[];
}

/** The core's question, or null when the season has no other program: then there is nothing to ask. */
export function otherProgramsRequest(
  setup: SetTimesOf & Pick<SeasonSetup, "activities">,
  { program, week }: { readonly program: string; readonly week: string },
  published: readonly PublishedWeek[]
): string | null {
  if (setup.programs.every(({ id }) => id === program)) {
    return null;
  }
  return JSON.stringify({
    call: "otherProgramsUse",
    program,
    week,
    setup: {
      // One with no place fills none.
      ...setTimesForCore(
        setup,
        (one) => one.program !== program && one.location !== null
      ),
      activities: setup.activities.map(({ id, name, location }) => ({
        id,
        name,
        location
      }))
    },
    published: published
      .filter((one) => one.program !== program)
      .map((one) => ({
        program: one.program,
        days: one.days.map(({ date, blocks, groups, items, rows }) => ({
          date,
          blocks,
          groups,
          items,
          rows
        }))
      }))
  });
}

/** What the core answered. A week is never opened without it: what they fill would be double-booked, unsaid. */
export function otherProgramsIn(reply: Answer<unknown>): OtherProgramUse[] {
  if ("failure" in reply) {
    throw new Error("the core refused what the other programs do");
  }
  return reply.answer as OtherProgramUse[];
}
