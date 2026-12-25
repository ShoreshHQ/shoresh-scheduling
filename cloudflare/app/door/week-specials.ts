/**
 * The special days and events a schedule shows: each day a special day replaces, with that special
 * day's own schedule, and the schedule inside each event placed on its other days (Apex
 * ScheduleSpecials, WeekSpecials, SpecialsNow). Publish keeps them with the published schedule, which
 * shows them as they were ever after; any other schedule shows the week's as they are now.
 */
import { plan, type Plan } from "../../../screens/records/plan.ts";
import type { Day } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import {
  date,
  id,
  list,
  oneOf,
  orNull,
  record,
  text,
  type Of
} from "../../../screens/records/shape.ts";
import { cellsOf } from "../../../screens/records/slots.ts";
import { dateOn, replacedIn } from "../../../screens/setup/special-items.ts";
import { weekdayOf } from "../../../screens/setup/weekdays.ts";
import type { Row, Week } from "./here.ts";
import { dayView, goneFrom } from "./translate.ts";

const special = record({
  /** A special day on one day of the schedule, or an event's own schedule. */
  kind: oneOf("D", "S"),
  id,
  name: text(80),
  notes: orNull(text(32_768)),
  /** The day a special day replaces; an event has none. */
  date: orNull(date),
  /** None yet: a special day still replaces its day. */
  plan: orNull(plan)
});
export type Special = Of<typeof special>;

/** What a schedule carried when it was published, under its id. */
export const CARRIED = "publishedSpecials";
export const carriedSpecials = record({ id, specials: list(special, 1000) });

/** The groups the day it replaces has, in the special day's order; all when it has none of them. */
function onlyGroups(
  of: Plan,
  wanted: readonly { readonly id: string }[]
): Plan {
  const isWanted = (g: { readonly id: string }): boolean =>
    wanted.some((one) => one.id === g.id);
  return of.groups.some(isWanted)
    ? {
        ...of,
        groups: of.groups.filter(isWanted),
        rows: of.rows.filter((_, g) => {
          const group = of.groups[g];
          return group !== undefined && isWanted(group);
        })
      }
    : of;
}

/** By setup's names now, as the week beside it (SPECIAL-1.8). Its time blocks and stations are its own. */
export function planNamedNow(of: Plan, week: NamesOf): Plan {
  const names = new Map(
    [
      ...week.groups,
      ...week.activities,
      ...week.fixedActivities,
      ...week.recurringActivities
    ].map(({ id, name }) => [id, name])
  );
  const named = <
    T extends { readonly id: string | null; readonly name: string }
  >(
    one: T
  ): T => ({ ...one, name: names.get(one.id ?? "") ?? one.name });
  return { ...of, groups: of.groups.map(named), items: of.items.map(named) };
}
type Names = readonly { readonly id: string; readonly name: string }[];
export interface NamesOf {
  readonly groups: Names;
  readonly activities: Names;
  readonly fixedActivities: Names;
  readonly recurringActivities: Names;
}

/** The week's special days, each on the date it replaces, with its schedule whole. */
const replacing = (week: Week): Special[] =>
  replacedIn(week.week, week.specialDates).flatMap(({ date, specialDay }) => {
    const its = week.specialDays.find((one) => one.id === specialDay);
    return its === undefined
      ? []
      : [
          {
            kind: "D" as const,
            id: its.id,
            name: its.name,
            notes: its.notes,
            date,
            plan: its.plan && planNamedNow(its.plan, week)
          }
        ];
  });

/** Every special event a cell of these days holds, by the name the day has for it. */
export function eventsOn(days: readonly Day[]): Map<string, string> {
  const found = new Map<string, string>();
  for (const { items, rows, blocks } of days) {
    const used = new Set(rows.flatMap((row) => cellsOf(row, blocks.length)));
    items.forEach(({ kind, id, name }, i) => {
      if (kind === "S" && id !== null && used.has(String(i + 1))) {
        found.set(id, found.get(id) ?? name);
      }
    });
  }
  return found;
}

/** The days whose own cells are in sight. */
export const notReplaced = (
  days: readonly Day[],
  specials: readonly Special[]
): Day[] =>
  days.filter((day) => !specials.some(({ date }) => date === day.date));

/** What this schedule of the week shows now: its days in date order, then its events by name. */
export function specialsNow(week: Week): Special[] {
  const { days } = week.schedule;
  const replaced = replacing(week).flatMap((one) => {
    const day = days.find(({ date }) => date === one.date);
    return day === undefined
      ? []
      : [{ ...one, plan: one.plan && onlyGroups(one.plan, day.groups) }];
  });
  const events = [...eventsOn(notReplaced(days, replaced))].flatMap(
    ([id, name]) => {
      const its = week.specialEvents.find((one) => one.id === id);
      return !its?.plan
        ? []
        : [
            {
              kind: "S" as const,
              id,
              name,
              notes: null,
              date: null,
              plan: planNamedNow(its.plan, week)
            }
          ];
    }
  );
  const key = ({ name, id }: Special): string => `${name.toLowerCase()}\n${id}`;
  return [...replaced, ...events.sort((a, b) => (key(a) < key(b) ? -1 : 1))];
}

/** Its schedule as a day of the week, or undefined before it has one. */
export const asDay = ({ plan, date }: Special): Day | undefined =>
  plan === null ? undefined : { ...plan, date: date ?? "", locks: [] };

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

const dayRow = (one: Special, whole: Plan | null, week: Week): Row => {
  const isGone = goneFrom(week);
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
  replacing(week).map((one) => {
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
      plan: planView(plan, { date: null, isEvent: true }, goneFrom(week))
    }))
});

/**
 * The days each event is on: those of the drafts whose cells hold it (SpecialEventDays). They are read
 * off the drafts here, never kept, so they can't fall behind them. A weekday the week no longer has,
 * and an event since deleted, count for nothing.
 */
export function eventDates(
  { weeks, specialEvents }: Pick<SeasonSetup, "weeks" | "specialEvents">,
  drafts: readonly { readonly week: string; readonly days: readonly Day[] }[]
): SeasonSetup["specialDates"][number][] {
  const found = new Map<string, SeasonSetup["specialDates"][number]>();
  for (const { week, days } of drafts) {
    const its = weeks.find(({ id }) => id === week);
    for (const one of days) {
      const day = weekdayOf(one.date);
      if (its === undefined || dateOn(its, day) === null) {
        continue;
      }
      for (const event of eventsOn([one]).keys()) {
        if (specialEvents.some(({ id }) => id === event)) {
          const id = `${week}-${day}-${event}`;
          found.set(id, {
            id,
            week,
            day,
            specialDay: null,
            specialEvent: event
          });
        }
      }
    }
  }
  return [...found.values()];
}
