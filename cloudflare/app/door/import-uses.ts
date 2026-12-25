/**
 * What the season's schedules, special days and events, and electives use, so that an Undo never takes it
 * from under them (Apex ImportUndoBuiltWeeks, and the lookups that refuse a delete).
 */
import type { Plan } from "../../../screens/records/plan.ts";
import type { CampInTab } from "./camp.ts";
import { runsOn } from "./elective-run.ts";
import { draftOf, type Schedule } from "./schedules.ts";
import type { Draft } from "./setup-draft.ts";
import { CARRIED } from "./week-specials.ts";

export interface Used {
  /** None for a week as it was built, which has no id of its own. */
  readonly id?: string;
  readonly program: string;
  readonly week: string;
  readonly days: readonly Schedule["days"][number][];
}

/** Each special day's and event's own schedule, with where it is, as Apex PlanUses says it. */
export function plansIn(
  camp: CampInTab,
  draft: Draft,
  schedules: readonly Schedule[]
): { readonly where: string; readonly plan: Plan }[] {
  const now = (["SpecialDay", "SpecialEvent"] as const).flatMap((term) =>
    draft.rows(term).map(({ name, plan }) => ({
      where: `is in ${String(name)}'s plan`,
      plan: plan as Plan | null
    }))
  );
  const published = camp.kept(CARRIED).flatMap(({ id, specials }) => {
    const its = schedules.find((one) => one.id === id);
    return its === undefined
      ? []
      : specials.map(({ plan }) => ({
          where: `is on ${its.name ?? ""}`,
          plan
        }));
  });
  return [...now, ...published].flatMap(({ where, plan }) =>
    plan === null ? [] : [{ where, plan }]
  );
}

/** What the elective seats on these schedules, and the choices for them, name: what they are in is the set's. */
function inRuns(camp: CampInTab, schedules: readonly Used[]): unknown[] {
  const runs = runsOn(
    camp,
    schedules.map(({ id, program, week }) => ({
      id: id ?? draftOf(program, week)
    }))
  );
  const isIts = ({ run }: { readonly run: string }): boolean =>
    runs.some(({ id }) => id === run);
  return [
    ...runs.flatMap(({ electiveSet, week }) => [electiveSet, week]),
    ...camp
      .kept("camperChoices")
      .filter(isIts)
      .map(({ group }) => group),
    ...camp
      .kept("seats")
      .filter(isIts)
      .flatMap(({ group, timeBlock }) => [group, timeBlock])
  ];
}

/** `draft`: setup as it is by then, so a place an activity has gone back from isn't used by it. */
export function usedBy(
  camp: CampInTab,
  built: readonly Used[],
  schedules: readonly Schedule[],
  draft: Draft
): Set<string> {
  const used = new Set<string>();
  const add = (id: unknown): void => {
    if (typeof id === "string") {
      used.add(id);
    }
  };
  const all = [...built, ...schedules];
  for (const { program, week, days } of all) {
    add(program);
    add(week);
    for (const { blocks, groups, items } of days) {
      [...blocks, ...groups, ...items].forEach(({ id }) => {
        add(id);
      });
    }
  }
  for (const { plan } of plansIn(camp, draft, schedules)) {
    [...plan.groups, ...plan.items].forEach(({ id }) => {
      add(id);
    });
  }
  inRuns(camp, all).forEach(add);
  // Its campers are in the season itself.
  camp.kept("campers").forEach(({ season }) => {
    add(season);
  });
  // Where it is, and an offering's activity, stay for what stays there (`keptBy`).
  for (const term of ["Offering", "LinkedChoice"] as const) {
    for (const { id, electiveSet } of draft.rows(term)) {
      if (used.has(String(electiveSet))) {
        add(id);
      }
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
