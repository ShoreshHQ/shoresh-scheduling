/**
 * The marks a rainy day leaves on a schedule's days (Apex RainMarks, docs/adr/0019): each cell switched
 * indoors ("group|time block|activity|switched"), and each left outdoors with its rain plan full (the
 * same without the last part). A mark stands only while its cell holds that activity, starting there, so
 * whatever changes the cell takes it away: `standing` is asked at every save of any schedule (camp.ts).
 */
import {
  MANY,
  MOST_DAYS,
  type Day
} from "../../../../screens/records/records.ts";
import {
  date,
  id,
  list,
  readAs,
  record,
  type Of,
  type Shape
} from "../../../../screens/records/shape.ts";
import { slotsIn } from "../../../../screens/records/slots.ts";
import type { CampInTab, KeptRow } from "./camp.ts";
import { refusalFromServer, refuseTheRest, UNREADABLE } from "./errors.ts";
import type { Row } from "./fields.ts";

const SWITCHED = "switched";

/** Three ids, with "switched" after them or not. */
const mark: Shape<string> = (value, at) => {
  const parts = typeof value === "string" ? value.split("|") : [];
  const ids = parts.at(-1) === SWITCHED ? parts.slice(0, -1) : parts;
  const [group, block, activity, ...more] = ids;
  for (const one of [group, block, activity]) {
    id(one, at);
  }
  // No id has a "|": what is left over is no mark.
  return more.length === 0 ? (value as string) : id(null, at);
};
const rainDays = list(record({ date, cells: list(mark, MANY) }), MOST_DAYS);
export type RainDays = Of<typeof rainDays>;
/** A schedule's marks, by its id. */
export const rainMarks = record({ id, days: rainDays });
export const RAIN = "rainMarks";

export const rainOf = (camp: CampInTab, schedule: string): RainDays =>
  camp.kept(RAIN).find((one) => one.id === schedule)?.days ?? [];
export const rainRow = (schedule: string, days: RainDays): KeptRow => ({
  kind: RAIN,
  id: schedule,
  row: days.length === 0 ? null : { id: schedule, days }
});
export const rainOn = (days: RainDays, on: string): readonly string[] =>
  days.find((one) => one.date === on)?.cells ?? [];

/** The marks whose cell still holds that activity, starting there; each once, in one order. */
export const standing = (marks: RainDays, days: readonly Day[]): RainDays =>
  days.flatMap((day) => {
    const cells = [...new Set(rainOn(marks, day.date))].sort().filter((one) => {
      const [group, block, activity] = one.split("|");
      const g = day.groups.findIndex((row) => row.id === group);
      const b = day.blocks.findIndex((row) => row.id === block);
      return (
        g !== -1 && b !== -1 && slotsIn(day, g)[b] === `A:${String(activity)}`
      );
    });
    return cells.length === 0 ? [] : [{ date: day.date, cells }];
  });

/**
 * The marks as an edit leaves them: a day it names has the ones it gives (none, for an Undo), any other
 * the ones it had. Null when it names no day.
 */
export function rainAfter(
  sent: unknown,
  had: RainDays,
  days: readonly Day[]
): RainDays | null {
  if (sent === undefined || sent === null) {
    return null;
  }
  const its = Array.isArray(sent) ? (sent as (Row | null)[]) : [null];
  const given = readAs(
    rainDays,
    its.map((one) => {
      refuseTheRest(one ?? {}, ["day", "cells"]);
      return { date: one?.["day"], cells: one?.["cells"] ?? [] };
    })
  );
  if ("failure" in given) {
    throw refusalFromServer(UNREADABLE);
  }
  if (given.answer.length === 0) {
    return null;
  }
  if (given.answer.some((one) => !days.some((day) => day.date === one.date))) {
    throw refusalFromServer(
      "That day is not in this schedule. Reload the page."
    );
  }
  const named = new Set(given.answer.map((one) => one.date));
  return [...had.filter((one) => !named.has(one.date)), ...given.answer];
}
