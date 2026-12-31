/**
 * What the season's schedules, special days and events, and electives use, so that an Undo never takes it
 * from under them (Apex ImportUndoBuiltWeeks, and the lookups that refuse a delete).
 */
import type { Plan } from "../../../../screens/records/plan.ts";
import type { CampInTab } from "../shared/camp.ts";
import { runsOn } from "../elective-run.ts";
import { draftOf, type Schedule } from "../shared/schedules.ts";
import type { Draft } from "../shared/setup-draft.ts";
import { CARRIED } from "../shared/week-specials.ts";

export interface Used {
  /** None for a week as it was built, which has no id of its own. */
  readonly id?: string;
  readonly program: string;
  readonly week: string;
  readonly days: readonly Schedule["days"][number][];
}

/**
 * Each special day's and event's own schedule, with where it is, as Apex PlanUses says it, and whose it
 * is: no one's once a week is published with it.
 */
export function plansIn(
  camp: CampInTab,
  draft: Draft,
  schedules: readonly Schedule[]
): {
  readonly where: string;
  readonly whose: string | null;
  readonly plan: Plan;
}[] {
  const now = (["SpecialDay", "SpecialEvent"] as const).flatMap((term) =>
    draft.rows(term).map(({ name, plan }) => ({
      where: `is in ${String(name)}'s plan`,
      whose: String(name),
      plan: plan as Plan | null
    }))
  );
  const published = camp.kept(CARRIED).flatMap(({ id, specials }) => {
    const its = schedules.find((one) => one.id === id);
    return its === undefined
      ? []
      : specials.map(({ plan }) => ({
          where: `is on ${its.name ?? ""}`,
          whose: null,
          plan
        }));
  });
  return [...now, ...published].flatMap(({ where, whose, plan }) =>
    plan === null ? [] : [{ where, whose, plan }]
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

/**
 * What is used, by id, each with the special day or event whose own schedule uses it, if one does.
 * `draft`: setup as it is by then, so a place an activity has gone back from isn't used by it.
 */
export function usedBy(
  camp: CampInTab,
  built: readonly Used[],
  schedules: readonly Schedule[],
  draft: Draft
): Map<string, string | null> {
  const used = new Map<string, string | null>();
  const add = (id: unknown, by: string | null = null): void => {
    if (typeof id === "string") {
      used.set(id, used.get(id) ?? by);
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
  for (const { plan, whose } of plansIn(camp, draft, schedules)) {
    for (const { id } of [...plan.groups, ...plan.items]) {
      add(id, whose);
      add(draft.row("Activity", id)?.["location"], whose);
    }
  }
  inRuns(camp, all).forEach((id) => {
    add(id);
  });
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
