/** A week as today's screens open it (todays.ts): what its server and the season's setup would say. */
import { campDays, campForCore } from "../../screens/records/generate.ts";
import type { CampWeek } from "../../screens/records/records.ts";
import { cellKey } from "../../screens/week/cells.ts";
import type { CounterWeek, Todays, TodaysDay } from "./todays.ts";

/** The week as Salesforce sends one to today's screens: what setup no longer has is marked. */
export function daysForToday(week: CampWeek): TodaysDay[] {
  const has = (records: readonly { readonly id: string }[], id: string) =>
    records.some((one) => one.id === id);
  const setUp: Partial<Record<string, readonly { readonly id: string }[]>> = {
    A: week.activities,
    F: week.fixedActivities,
    R: week.recurringActivities,
    E: week.electiveSets
  };
  return week.schedule.days.map((day) => ({
    dateValue: day.date,
    blocks: day.blocks.map((block) => ({
      ...block,
      gone: !has(week.timeBlocks, block.id)
    })),
    groups: day.groups.map((group) => ({
      ...group,
      gone: !has(week.groups, group.id)
    })),
    items: day.items.map((item) => ({
      ...item,
      gone:
        item.id !== null &&
        !has(setUp[item.kind] ?? [item as { id: string }], item.id)
    })),
    rows: day.rows
  }));
}

/** Says days, and names things, as today's screens do for this camp. */
export function dressToday(
  today: Todays,
  week: CampWeek
): ReturnType<Todays["buildTerms"]> {
  const { first } = campDays(week.program.days, week.season.startDate);
  today.setDayNaming({ numbered: week.season.numberedDays, firstDay: first });
  return today.buildTerms(
    week.campWords.map((word) => ({ ...word, isCustom: true }))
  );
}

/** The week as today's Generated Schedule opens it: what its server and setup would say. */
export function openedToday(
  today: Todays,
  week: CampWeek
): CounterWeek & {
  readonly terms: ReturnType<Todays["buildTerms"]>;
  readonly setup: object;
  readonly locks: ReadonlySet<string>;
  readonly days: readonly TodaysDay[];
} {
  const terms = dressToday(today, week);
  const { season, program } = week;
  const { programs, electiveOfferings, ...input } = today.engineInput({
    ...campForCore(week, 1),
    programs: [
      {
        divisions: week.divisions.map((division) => ({
          division,
          groups: week.groups
            .filter((group) => group.division === division.id)
            .map(({ id }) => ({ id }))
        }))
      }
    ]
  }) as { programs: object[]; electiveOfferings: object[]; locks: object[] };
  const setup = {
    season: {
      StartDate__c: season.startDate,
      ShrinkShortWeek__c: season.shrinkShortWeek
    },
    programs: programs.map((entry) => ({
      ...entry,
      program: Object.fromEntries(
        program.days.map((day) => [`${day}__c`, true])
      )
    })),
    electives: {
      sets: week.electiveSets.map(({ id, name }) => ({ Id: id, Name: name })),
      offerings: electiveOfferings
    }
  };
  const marked = week.schedule.days.flatMap((day) =>
    day.locks.flatMap((row, g) =>
      row
        .split(",")
        .flatMap((mark, b) => (mark === "" ? [] : [{ day, g, b, mark }]))
    )
  );
  const loaded = {
    scheduleId: "the week",
    engineNotes: week.schedule.notes,
    input: {
      ...input,
      days: daysForToday(week),
      // With their marks, as today's data module keeps them (c/generatedWeek locksOf).
      locks: marked.map(({ day, g, b, mark }) => ({
        date: day.date,
        groupId: day.groups[g]?.id,
        blockId: day.blocks[b]?.id,
        mark
      }))
    }
  };
  const divisionOf = new Map(
    week.groups.flatMap(({ id, division }) => {
      const its = week.divisions.find((one) => one.id === division);
      return its === undefined || its.noDivision ? [] : [[id, its.name]];
    })
  );
  const apart = today.withDivisionsOf(
    { days: loaded.input.days },
    divisionOf
  ).days;
  // The editor checks the days by the names it shows (weekEditor.js checkDays).
  const { checked } = today.counterWeek(
    { ...loaded, input: { ...loaded.input, days: apart } },
    { terms, setup }
  );
  return {
    ...today.counterWeek(loaded, { terms, setup }),
    checked,
    terms,
    setup,
    locks: new Set(
      marked.flatMap(({ day, g, b, mark }) => [
        ...(mark === "2" ? [] : [cellKey(day, g, b)]),
        ...(mark === "1" ? [] : [`${cellKey(day, g, b)}|hand`])
      ])
    ),
    days: apart
  };
}
