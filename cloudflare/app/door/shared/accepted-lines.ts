/** The counter lines a person said are fine, as a week's draft keeps them (Schedule__c.AcceptedLines__c). */
import {
  id,
  list,
  orNull,
  record,
  text,
  whole
} from "../../../../screens/records/shape.ts";

export const MOST_LINES = 500;
export const LONGEST_LINE = 2000;

/** Its key, what makes it the same line, and how far off it was. */
export const line = record({
  k: text(LONGEST_LINE),
  s: orNull(text(LONGEST_LINE)),
  n: orNull(whole(0, 2_147_483_647))
});
export type Line = ReturnType<typeof line>;

export const accepted = record({ id, lines: list(line, MOST_LINES) });
