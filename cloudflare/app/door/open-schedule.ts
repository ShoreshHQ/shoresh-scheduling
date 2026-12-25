/** A schedule as it was saved, to view, print or download (ScheduleViews). */
import type { Day } from "../../../screens/records/records.ts";
import { generatedDraft, keptSchedules, NOT_FOUND } from "./drafts.ts";
import { refusalFromServer } from "./errors.ts";
import type { Here, Row, Week } from "./here.ts";
import { namedByPublish } from "./published-names.ts";
import { dayView } from "./translate.ts";
import { listed, type Listed } from "./version-rows.ts";

/** One line of Versions or Saved versions (VersionRow). */
export const versionRow = (one: Listed): Row => ({
  id: one.id,
  name: one.name,
  origin: one.origin,
  reason: one.reason,
  savedAt: one.savedAt,
  publishedAt: one.publishedAt,
  namedByPublish: namedByPublish(one)
});

/** Days as Salesforce sends them, each time block, group and activity since deleted marked `gone`. */
export function dayViews(days: readonly Day[], setup: Week): Row[] {
  const there = new Set(
    Object.values(setup)
      .filter(Array.isArray)
      .flat()
      .map((row: { readonly id?: string }) => row.id)
  );
  return days.map((day) => ({
    ...dayView(day, (id) => !there.has(id)),
    locks: day.locks.some((row) => row.includes("1")) ? day.locks : []
  }));
}

const UNSAVED = { savedAt: null, reason: null, publishedAt: null };

export async function openSchedule(
  here: Here,
  scheduleId: unknown
): Promise<Row> {
  const kept: Listed | undefined =
    listed(here.camp).find(({ id }) => id === scheduleId) ??
    keptSchedules(here)
      .map((one) => ({ ...UNSAVED, ...one }))
      .find(({ id }) => id === scheduleId);
  const week = await here.opened(kept?.program, kept?.week);
  const draft = generatedDraft(week);
  const one =
    kept ??
    (draft !== null && draft.id === scheduleId
      ? {
          ...UNSAVED,
          id: draft.id,
          program: week.program.id,
          week: week.week.id,
          status: "Draft" as const,
          origin: "Generated" as const,
          name: "Generated Schedule",
          revision: 1,
          ...week.schedule
        }
      : undefined);
  if (one === undefined) {
    throw refusalFromServer(NOT_FOUND);
  }
  return {
    schedule: versionRow(one),
    status: one.status,
    days: dayViews(one.days, week),
    revisions: kept === undefined ? week.seen : String(kept.revision),
    specials: {
      days: [],
      events: [],
      asPublished: one.status === "Published" || one.publishedAt !== null
    }
  };
}
