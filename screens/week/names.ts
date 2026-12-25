/**
 * What a week's groups, time blocks and placements are called. A schedule keeps the names it was
 * saved with; a screen says setup's names now (WEEK-6.21), and tells two groups of one name apart by
 * their division (DIV-1.4).
 */
import type { CampWeek } from "../records/records.ts";

/** A group's own name and its division's, where its name alone isn't enough. */
export interface Twin {
  readonly name: string;
  readonly division: string;
}

/** The week by setup's names now. What setup no longer has keeps the name it was saved with. */
export function namedNow(week: CampWeek): CampWeek {
  const names = new Map(
    [
      ...week.groups,
      ...week.activities,
      ...week.fixedActivities,
      ...week.recurringActivities
    ].map(({ id, name }) => [id, name])
  );
  const blocks = new Map(week.timeBlocks.map((block) => [block.id, block]));
  const now = <T extends { readonly id: string | null; readonly name: string }>(
    one: T
  ): T => ({ ...one, name: names.get(one.id ?? "") ?? one.name });
  return {
    ...week,
    schedule: {
      ...week.schedule,
      days: week.schedule.days.map((day) => ({
        ...day,
        groups: day.groups.map(now),
        items: day.items.map(now),
        blocks: day.blocks.map((block) => {
          const set = blocks.get(block.id);
          // At other times now, its new name could say times its row doesn't.
          return set?.startTime === block.startTime &&
            set.endTime === block.endTime
            ? { ...block, name: set.name }
            : block;
        })
      }))
    }
  };
}

/** The week's groups that share a name with another, by id. */
export function twinsIn(week: CampWeek): ReadonlyMap<string, Twin> {
  const names = new Map<string, string>();
  for (const { id, name } of week.schedule.days.flatMap((day) => day.groups)) {
    names.set(id, names.get(id) ?? name);
  }
  const divisions = new Map(week.divisions.map((one) => [one.id, one]));
  const divisionOf = new Map(
    week.groups.map(({ id, division }) => [id, divisions.get(division)])
  );
  const all = [...names.values()];
  return new Map(
    [...names].flatMap(([id, name]) => {
      const division = divisionOf.get(id);
      const shared = all.filter((one) => one === name).length > 1;
      return shared && division !== undefined && !division.noDivision
        ? [[id, { name, division: division.name }]]
        : [];
    })
  );
}

/** "Bunk 1 (Seniors)" */
export function twinName({ name, division }: Twin): string {
  return `${name} (${division})`;
}

/** The week with each group called what every line about it calls it. Only for words, never saved. */
export function namedApart(week: CampWeek): CampWeek {
  const twins = twinsIn(week);
  return {
    ...week,
    schedule: {
      ...week.schedule,
      days: week.schedule.days.map((day) => ({
        ...day,
        groups: day.groups.map((group) => {
          const twin = twins.get(group.id);
          return twin === undefined
            ? group
            : { ...group, name: twinName(twin) };
        })
      }))
    }
  };
}
