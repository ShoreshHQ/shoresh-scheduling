/**
 * What setup changed since the week was built: each placement that would not stay as it is, and why.
 * Nothing in the week changes; it is said with the week's checks. These are the reasons of "Update to
 * match setup" (force-app/main/default/classes/SetupMatch*.cls), in its order.
 *
 * Camp records don't hold when a fixed or recurring activity or an elective set meets yet, so one
 * setup has moved or added isn't known here; one deleted, or off this week, is.
 */
import { dayOfWeek, groupsHere } from "../records/generate.ts";
import type { CampWeek, Day, Item } from "../records/records.ts";
import type { CampWords } from "./camp-words.ts";
import { cellKey, placedIn, type AtCamp, type Placed } from "./cells.ts";

export interface SetupChanged {
  /** By the placement's first cell (cells.ts cellKey). */
  readonly reasons: ReadonlyMap<string, string>;
  /** Why the week can't be compared with setup at all, or null. */
  readonly problem: string | null;
}

const DELETED = "Deleted from setup";

export function setupChanged(
  week: CampWeek,
  words: CampWords,
  atCamp: AtCamp
): SetupChanged {
  const { program, activities, weekExceptions: off } = week;
  const here = groupsHere(week);
  const blocks = week.timeBlocks.toSorted(
    (a, b) =>
      a.startTime.localeCompare(b.startTime) ||
      (a.sortOrder ?? -1) - (b.sortOrder ?? -1) ||
      (a.id < b.id ? -1 : 1)
  );
  const runs = (date: string): boolean =>
    week.week.startDate <= date &&
    date <= week.week.endDate &&
    program.days.includes(dayOfWeek(date));

  const problem = ((): string | null => {
    if (blocks.length === 0) {
      return `Add ${words.manyIn("TimeBlock")} to ${program.name} first.`;
    }
    if (here.size === 0) {
      return `No ${words.manyIn("Group")} of ${program.name} are at camp in ${week.week.name}.`;
    }
    const end = Date.parse(week.week.endDate);
    for (
      let at = Date.parse(week.week.startDate);
      at <= end;
      at += 86_400_000
    ) {
      if (runs(new Date(at).toISOString().slice(0, 10))) {
        return null;
      }
    }
    return `${program.name} does not run on any day of ${week.week.name}.`;
  })();
  if (problem !== null) {
    return { reasons: new Map(), problem };
  }

  /** The activity itself: deleted, or closed this week, by itself or by its place. */
  const aboutActivity = (id: string | null): string | null => {
    const activity = activities.find((one) => one.id === id);
    if (activity === undefined) {
      return DELETED;
    }
    const thisWeek = `this ${words.oneIn("Week")}`;
    if (off.some((one) => one.activity === activity.id)) {
      return `Not running ${thisWeek}`;
    }
    const { location } = activity;
    return location !== null && off.some((one) => one.location === location)
      ? `${week.locations.find(({ id: at }) => at === location)?.name ?? ""} is closed ${thisWeek}`
      : null;
  };

  /** Its group, its time blocks, and whether the group is at camp in them. */
  const aboutItsPlace = (day: Day, g: number, at: Placed): string | null => {
    const id = day.groups[g]?.id ?? "";
    const group = here.get(id);
    if (group === undefined) {
      return week.groups.some((one) => one.id === id)
        ? `Not at camp this ${words.oneIn("Week")}`
        : `No longer in ${program.name}`;
    }
    const covers = day.blocks.slice(at.row, at.row + at.rows);
    const now = covers.map((one) => blocks.findIndex((b) => b.id === one.id));
    for (const [i, found] of now.entries()) {
      if (found === -1) {
        return `${covers[i]?.name ?? ""} is no longer set up`;
      }
      if (found !== (now[0] ?? 0) + i) {
        return `Its ${words.manyIn("TimeBlock")} changed`;
      }
    }
    return blocks
      .slice(now[0], (now[0] ?? 0) + at.rows)
      .every(({ partOfDay }) => atCamp(group.availability, partOfDay))
      ? null
      : "Not at camp then";
  };

  const runsThen = (item: Item, day: Day, at: Placed): boolean =>
    !week.offTimes.some(
      (one) =>
        one.activity === item.id &&
        one.day === dayOfWeek(day.date) &&
        day.blocks
          .slice(at.row, at.row + at.rows)
          .some(({ id }) => id === one.timeBlock)
    );

  const why = (item: Item, day: Day, g: number, at: Placed): string | null => {
    const place = aboutItsPlace(day, g, at);
    const { kind, id, name } = item;
    switch (kind) {
      case "A":
        return (
          aboutActivity(id) ??
          place ??
          (runsThen(item, day, at) ? null : "Not running then")
        );
      case "F":
      case "R": {
        const set =
          kind === "F" ? week.fixedActivities : week.recurringActivities;
        const isOff = off.some(
          (one) =>
            id !== null &&
            (kind === "F" ? one.fixedActivity : one.recurringActivity) === id
        );
        return (
          place ??
          (isOff || !set.some((one) => one.id === id)
            ? `${name} is no longer set up here`
            : null)
        );
      }
      case "E":
        return id !== null && !week.electiveSets.some((one) => one.id === id)
          ? DELETED
          : place;
      // Camp records don't hold these yet, so nothing says one is gone.
      case "D":
      case "S":
      case "T":
        return place;
    }
  };

  const reasons = new Map<string, string>();
  for (const day of week.schedule.days) {
    const isDay = runs(day.date);
    day.groups.forEach((_, g) => {
      for (const at of placedIn(day, g)) {
        const said =
          at.item === null
            ? null
            : isDay
              ? why(at.item, day, g, at)
              : `Not a day of ${program.name} now`;
        if (said !== null) {
          reasons.set(cellKey(day, g, at.row), said);
        }
      }
    });
  }
  return { reasons, problem: null };
}
