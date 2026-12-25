/**
 * What a new row starts with, beyond what is typed (Greg, 2026-10-16: a new activity is 1 time
 * block long, done once a week, low priority, indoors, one group at a time). Today's copies: `c/newRows`
 * (held to staticresources/NewRowExamples.json), Apex `AgentSetupNewRow.startsWith`, and the table's own
 * way of ordering (editableTable nextSortOrder).
 */
import type { Activity } from "./setup.ts";

/** An activity with only its name typed, as Add row saves it. */
export function newActivity(
  name: string,
  sortOrder: number | null
): Omit<Activity, "id"> {
  return {
    name,
    location: null,
    length: 1,
    timesPerWeekMin: 1,
    timesPerWeekMax: 1,
    noWeeklyMax: false,
    groupsAtOnce: 1,
    noGroupLimit: false,
    sameDivisionOnly: false,
    priority: "Low",
    earlyWeekCount: null,
    earlyWeekByDay: null,
    outdoor: false,
    rainPlan: null,
    sortOrder
  };
}

/**
 * The order a new row takes, after the last: one more than the highest saved, or, when none has an
 * order, one more than how many rows there are. (A new program counts its rows always:
 * `newProgramSortOrder`.)
 */
export function nextSortOrder(
  rows: readonly { readonly sortOrder: number | null }[]
): number {
  const orders = rows.flatMap(({ sortOrder }) =>
    sortOrder === null ? [] : [sortOrder]
  );
  return orders.length > 0 ? Math.max(...orders) + 1 : rows.length + 1;
}
