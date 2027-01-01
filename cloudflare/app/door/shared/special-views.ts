/** Special days' and events' own schedules as the screens draw them (Apex SpecialPlanDay, WeekSpecials, ScheduleSpecials). */
import type { Plan } from "../../../../screens/records/plan.ts";
import { weekdayOf } from "../../../../screens/setup/weekdays.ts";
import type { Row, Week } from "./here.ts";
import { dayView, goneFrom } from "./translate.ts";
import { onlyGroups, replacing, type Special } from "./week-specials.ts";

/**
 * A plan as a day the screens draw (SpecialPlanDay). Its time blocks and an event's stations are its
 * own, so never gone; a special day's groups and every item can be.
 */
export function planView(
  of: Plan | null,
  about: { readonly date: string | null; readonly isEvent: boolean },
  isGone: (id: string) => boolean
): Row {
  const { blocks, groups, items, rows } = of ?? {
    blocks: [],
    groups: [],
    items: [],
    rows: []
  };
  const own = new Set(
    [...blocks, ...(about.isEvent ? groups : [])].map((one) => one.id)
  );
  const view = dayView(
    { date: about.date ?? "", blocks, groups, items, rows, locks: [] },
    (one) => !own.has(one) && isGone(one)
  );
  return { ...view, dateValue: about.date };
}

const dayRow = (
  one: Special,
  whole: Plan | null,
  { seasonSetup }: Week
): Row => {
  const isGone = goneFrom(seasonSetup);
  const about = { date: one.date, isEvent: false };
  return {
    dateValue: one.date,
    day: one.date === null ? null : weekdayOf(one.date),
    specialDayId: one.id,
    name: one.name,
    notes: one.notes,
    plan: planView(one.plan, about, isGone),
    whole: whole && planView(whole, about, isGone)
  };
};

/** The week's days a special day replaces, as Manual Build and Generated Schedule show them. */
export const replacedDays = (week: Week): Row[] =>
  replacing(week.week, week.seasonSetup).map((one) => {
    const plan = one.plan && onlyGroups(one.plan, week.groups);
    // The whole camp's too, when other groups are on it: what the week's checks count (GEN-9.12).
    const isPart = (plan?.groups.length ?? 0) < (one.plan?.groups.length ?? 0);
    return dayRow({ ...one, plan }, isPart ? one.plan : null, week);
  });

/** As the Schedules page shows a schedule's. */
export const shownSpecials = (
  specials: readonly Special[],
  week: Week
): Row => ({
  days: specials
    .filter(({ kind }) => kind === "D")
    .map((one) => dayRow(one, null, week)),
  events: specials
    .filter(({ kind }) => kind === "S")
    .map(({ id, name, plan }) => ({
      eventId: id,
      name,
      plan: planView(
        plan,
        { date: null, isEvent: true },
        goneFrom(week.seasonSetup)
      )
    }))
});
