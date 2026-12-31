/** A schedule as it was saved, to view, print or download (ScheduleViews). */
import type { Day } from "../../../../screens/records/records.ts";
import { NOT_FOUND } from "../shared/drafts.ts";
import { refusalFromServer } from "../shared/errors.ts";
import type { Here, Row, Week } from "../shared/here.ts";
import { namedByPublish } from "./published-names.ts";
import { rainOf, type RainDays } from "../shared/rain-marks.ts";
import { dayView, goneFrom } from "../shared/translate.ts";
import { carriedBy, listed, type Listed } from "../shared/version-rows.ts";
import { shownSpecials } from "../shared/special-views.ts";
import { specialsNow } from "../shared/week-specials.ts";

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
export function dayViews(
  days: readonly Day[],
  setup: Week,
  rain: RainDays
): Row[] {
  const isGone = goneFrom(setup);
  return days.map((day) => ({
    ...dayView(day, isGone, rain),
    locks: day.locks.some((row) => /[123]/.test(row)) ? day.locks : []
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
  const asPublished = one.status === "Published" || one.publishedAt !== null;
  return {
    schedule: versionRow(one),
    status: one.status,
    days: dayViews(one.days, week, rainOf(here.camp, one.id)),
    revisions: one.revisions,
    specials: {
      ...shownSpecials(
        asPublished
          ? carriedBy(here.camp, one.id)
          : specialsNow({
              ...week,
              schedule: { ...week.schedule, days: [...one.days] }
            }),
        week
      ),
      asPublished
    }
  };
}
