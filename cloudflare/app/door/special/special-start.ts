/** What a new special day starts from: the camp's regular day (SPECIAL-2.1; Apex SpecialDaySeed). */
import type { Plan } from "../../../../screens/records/plan.ts";
import type { Item } from "../../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import type { CampInTab } from "../shared/camp.ts";
import { setupForCore } from "../shared/start-week.ts";

type Named = Pick<Item, "kind" | "id">;
interface CoreStart {
  readonly program: string;
  readonly day: Omit<Plan, "revision">;
  readonly broughtIn: readonly Named[];
  readonly notEveryDay: readonly Named[];
  readonly notEveryWeek: readonly Named[];
  readonly otherTimes: readonly Named[];
  readonly slotTaken: readonly (Named & { readonly group: string })[];
}

/** What it started from, by name, for the screen to say (SpecialDaySeed.Seed). */
export interface Seeded {
  readonly program: string | null;
  readonly timeBlocks: number;
  readonly broughtIn: readonly string[];
  readonly notEveryDay: readonly string[];
  readonly notEveryWeek: readonly string[];
  readonly otherTimes: readonly string[];
  readonly slotTaken: readonly string[];
}

const NOTHING: Seeded = {
  program: null,
  timeBlocks: 0,
  broughtIn: [],
  notEveryDay: [],
  notEveryWeek: [],
  otherTimes: [],
  slotTaken: []
};

/** The same for every special day added now: none has a plan when no program has time blocks. */
export async function specialDayStart(
  camp: CampInTab,
  setup: Parameters<typeof setupForCore>[0] &
    Pick<SeasonSetup, "programs" | "groups" | "recurringActivities">
): Promise<{ readonly plan: Plan | null; readonly seeded: Seeded }> {
  const start = (await camp.askCore({
    call: "startSpecialDay",
    setup: setupForCore(setup)
  })) as CoreStart | null;
  if (start === null) {
    return { plan: null, seeded: NOTHING };
  }
  const names = new Map(
    [
      ...setup.programs,
      ...setup.groups,
      ...setup.fixedActivities,
      ...setup.recurringActivities
    ].map(({ id, name }) => [id, name])
  );
  const nameOf = (id: string | null): string => names.get(id ?? "") ?? "";
  const named = (rows: readonly Named[]): string[] =>
    rows.map(({ id }) => nameOf(id));
  const { blocks, groups, items, rows } = start.day;
  return {
    plan: { revision: 1, blocks, groups, items, rows },
    seeded: {
      program: nameOf(start.program),
      timeBlocks: blocks.length,
      broughtIn: named(start.broughtIn),
      notEveryDay: named(start.notEveryDay),
      notEveryWeek: named(start.notEveryWeek),
      otherTimes: named(start.otherTimes),
      slotTaken: start.slotTaken.map(
        ({ id, group }) => `${nameOf(id)} · ${nameOf(group)}`
      )
    }
  };
}
