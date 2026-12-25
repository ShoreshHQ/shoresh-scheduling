/**
 * What the season's other programs do in a week (Apex OtherProgramUse), for places two programs share:
 * each day of their published schedule, else that day's fixed and recurring activities where setup puts
 * them, both of two that overlap. The core lays each down. A draft never counts, nor a group away, a
 * place closed or an activity off that week.
 */
import type { WhichWeek } from "../../../screens/records/in-browser.ts";
import type { Day, Item } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { CampInTab } from "./camp.ts";
import { answerOf } from "./elective-core.ts";
import type { Built } from "./here.ts";
import { laidDown } from "./start-week.ts";

/** One group of another program at a place, for one time block. */
interface Use {
  readonly date: string;
  readonly start: string;
  readonly end: string;
  readonly place: string;
  readonly groups: 1;
  readonly names: readonly string[];
}
type Camp = Pick<CampInTab, "askCoreRaw">;

/** What is placed at once, never an elective set, a trip or a cell left open. */
const SET_UP = new Set(["A", "F", "R"]);

/** What one group does in each time block, a carried-on cell as the one it carries on. */
export function heldBy(day: Omit<Day, "locks">, g: number): (Item | null)[] {
  let held: Item | null = null;
  return (day.rows[g] ?? "").split(",").map((cell) => {
    held = cell === "^" ? held : (day.items[Number(cell) - 1] ?? null);
    return held;
  });
}

function usesOn(
  day: Omit<Day, "locks">,
  setup: SeasonSetup,
  isOff: (id: string) => boolean
): Use[] {
  const held = new Map(
    [
      ...setup.activities,
      ...setup.fixedActivities,
      ...setup.recurringActivities
    ].map((one) => [one.id, one])
  );
  return day.groups.flatMap((group, g) =>
    isOff(group.id)
      ? []
      : heldBy(day, g).flatMap((item, b): Use[] => {
          const block = day.blocks[b];
          const what = held.get(item?.id ?? "");
          const place = what?.location ?? null;
          return block === undefined ||
            item === null ||
            what === undefined ||
            place === null ||
            !SET_UP.has(item.kind) ||
            isOff(what.id) ||
            isOff(place)
            ? []
            : [
                {
                  date: day.date,
                  start: block.startTime,
                  end: block.endTime,
                  place,
                  groups: 1,
                  names: [what.name]
                }
              ];
        })
  );
}

/** Only this fixed or recurring activity runs that week: the program's others are off. */
const alone = (
  setup: SeasonSetup,
  { program, week }: WhichWeek,
  only: string
): SeasonSetup => {
  const others = (rows: readonly { id: string; program: string }[]): string[] =>
    rows
      .filter((one) => one.program === program && one.id !== only)
      .map(({ id }) => id);
  const off = {
    week,
    group: null,
    activity: null,
    location: null,
    fixedActivity: null,
    recurringActivity: null
  };
  return {
    ...setup,
    weekExceptions: [
      ...setup.weekExceptions,
      ...others(setup.fixedActivities).map((id) => ({
        ...off,
        id: `off-${id}`,
        fixedActivity: id
      })),
      ...others(setup.recurringActivities).map((id) => ({
        ...off,
        id: `off-${id}`,
        recurringActivity: id
      }))
    ]
  };
};

/** A program's fixed and recurring activities with a place, each where a blank week puts it when it is alone. */
async function setTimesOf(
  camp: Camp,
  setup: SeasonSetup,
  which: WhichWeek
): Promise<Omit<Day, "locks">[]> {
  const days: Omit<Day, "locks">[] = [];
  for (const { id, program, location } of [
    ...setup.fixedActivities,
    ...setup.recurringActivities
  ]) {
    if (program === which.program && location !== null) {
      days.push(
        ...(await laidDown(alone(setup, which, id), which, camp.askCoreRaw))
      );
    }
  }
  return days;
}

export async function otherProgramsUse(
  camp: Camp,
  setup: SeasonSetup,
  schedules: readonly Built[],
  { season, program, week }: WhichWeek
): Promise<Use[]> {
  // An activity closed that week still counts where it still is, as in Salesforce.
  const offThisWeek = new Set(
    setup.weekExceptions
      .filter((one) => one.week === week)
      .flatMap(({ group, location, fixedActivity, recurringActivity }) => [
        group,
        location,
        fixedActivity,
        recurringActivity
      ])
  );
  const isOff = (id: string): boolean => offThisWeek.has(id);
  const uses: Use[] = [];
  for (const other of setup.programs) {
    if (other.id === program) {
      continue;
    }
    const published = schedules.find(
      (one) =>
        one.program === other.id &&
        one.week === week &&
        one.status === "Published"
    );
    const itsDays = published?.days ?? [];
    const setTimes = await setTimesOf(camp, setup, {
      season,
      program: other.id,
      week
    });
    const days = [
      ...itsDays,
      ...setTimes.filter(({ date }) =>
        itsDays.every((day) => day.date !== date)
      )
    ];
    uses.push(...days.flatMap((day) => usesOn(day, setup, isOff)));
  }
  return uses;
}

/** At one time: how many of their groups are at each of these places, and what they do there. */
export async function othersAt(
  camp: Camp,
  uses: readonly Use[],
  at: {
    readonly date: string;
    readonly block: { readonly start: string; readonly end: string };
    readonly places: ReadonlySet<string>;
  }
): Promise<
  {
    readonly place: string;
    readonly groups: number;
    readonly inUseBy: readonly string[];
  }[]
> {
  const entries = uses.filter(({ date }) => date === at.date);
  if (entries.length === 0) {
    return [];
  }
  const { places } = await answerOf<{
    readonly places: {
      readonly place: string;
      readonly groups: number;
      readonly inUseBy: readonly string[];
    }[];
  }>(camp, {
    call: "othersAt",
    block: at.block,
    here: [...at.places].map((place) => ({ place, groups: 0 })),
    entries
  });
  return places;
}
