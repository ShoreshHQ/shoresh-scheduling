/**
 * What the season's schedules use, so that an Undo never takes it from under them (Apex
 * ImportUndoBuiltWeeks): each group, time block and item a day names, where those are, and what an
 * elective set or an activity brings with it.
 */
import type { Schedule } from "./schedules.ts";
import type { Draft } from "./setup-draft.ts";

export interface Used {
  readonly program: string;
  readonly week: string;
  readonly days: readonly Schedule["days"][number][];
}

/** `draft`: setup as it is by then, so a place an activity has gone back from isn't used by it. */
export function usedBy(schedules: readonly Used[], draft: Draft): Set<string> {
  const used = new Set<string>();
  const add = (id: unknown): void => {
    if (typeof id === "string") {
      used.add(id);
    }
  };
  for (const { program, week, days } of schedules) {
    add(program);
    add(week);
    for (const { blocks, groups, items } of days) {
      [...blocks, ...groups, ...items].forEach(({ id }) => {
        add(id);
      });
    }
  }
  for (const term of [
    "Activity",
    "FixedActivity",
    "RecurringActivity"
  ] as const) {
    for (const { id, location } of draft.rows(term)) {
      if (used.has(id)) {
        add(location);
      }
    }
  }
  for (const { id, electiveSet, activity } of draft.rows("Offering")) {
    if (used.has(String(electiveSet))) {
      add(id);
      add(activity);
    }
  }
  // Only the rain plan itself: not the rain plan's own.
  draft
    .rows("Activity")
    .filter(({ id }) => used.has(id))
    .forEach(({ rainPlan }) => {
      add(rainPlan);
    });
  return used;
}
