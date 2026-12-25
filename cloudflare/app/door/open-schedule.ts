/** A schedule as it was saved, to view, print or download (ScheduleViews). */
import type { Day } from "../../../screens/records/records.ts";
import { NOT_FOUND } from "./drafts.ts";
import { refusalFromServer } from "./errors.ts";
import type { Here, Row, Week } from "./here.ts";
import { namedByPublish } from "./published-names.ts";
import { dayView } from "./translate.ts";
import { listed, type Listed } from "./version-rows.ts";

/** One line of Versions or Saved versions (VersionRow). */
export const versionRow = (
  one: Pick<
    Listed,
    "id" | "name" | "origin" | "reason" | "savedAt" | "publishedAt"
  >
): Row => ({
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
  const saved = listed(here.camp).find(({ id }) => id === scheduleId);
  const draft = (await here.schedules()).find(({ id }) => id === scheduleId);
  const found = saved ?? (draft && { ...UNSAVED, ...draft });
  if (found === undefined) {
    throw refusalFromServer(NOT_FOUND);
  }
  const week = await here.opened(found.program, found.week);
  // The built week is as its screen shows it; any other, as it was saved.
  const one =
    "revision" in found
      ? { ...found, revisions: String(found.revision) }
      : {
          ...found,
          name: "Generated Schedule",
          days: week.schedule.days,
          revisions: week.seen
        };
  return {
    schedule: versionRow(one),
    status: one.status,
    days: dayViews(one.days, week),
    revisions: one.revisions,
    specials: {
      days: [],
      events: [],
      asPublished: one.status === "Published" || one.publishedAt !== null
    }
  };
}
