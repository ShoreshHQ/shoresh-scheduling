/** A schedule of a week as this page keeps one, whichever family made it. */
import { day, MOST_DAYS, notes } from "../../../../screens/records/records.ts";
import {
  id,
  list,
  oneOf,
  orNull,
  record,
  text,
  whole,
  type Of
} from "../../../../screens/records/shape.ts";

/**
 * A family keeps one it makes as a row of the kind `SCHEDULES`. Nothing but these facts can be in it:
 * what else a family knows of a schedule (when a version was saved, who published it) is a row of that
 * family's own kind, under the schedule's id, kept in the same `keep`.
 */
export const schedule = record({
  id,
  program: id,
  week: id,
  status: oneOf("Draft", "Version", "Published"),
  origin: oneOf("Generated", "Manual", "Imported"),
  name: orNull(text(255)),
  /** Goes up by one at every save of it: what its screen says back as the week's `seen`. */
  revision: whole(1, 1_000_000_000),
  option: orNull(whole(1, 9999)),
  notes: orNull(notes),
  days: list(day, MOST_DAYS)
});
export type Schedule = Of<typeof schedule>;
export const SCHEDULES = "schedules";

/** The id of a program's week as it is built here: there is one at most. */
export const draftOf = (program: string, week: string): string =>
  `generated-${program}-${week}`;
