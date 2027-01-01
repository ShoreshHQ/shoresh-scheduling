/** What the season's other programs do in a week, for the places electives may share with them. */
import type { WhichWeek } from "../../../screens/records/in-browser.ts";
import type { Day, Item } from "../../../screens/records/records.ts";
import {
  otherProgramsRequest,
  type OtherProgramUse
} from "../../../screens/records/other-programs.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { CampInTab } from "./shared/camp.ts";
import { answerOf } from "./elective-core.ts";
import type { Built } from "./shared/here.ts";

/** Groups of other programs at a place, for one time block. */
interface Use {
  readonly date: string;
  readonly start: string;
  readonly end: string;
  readonly place: string;
  readonly groups: number;
  readonly names: readonly string[];
}
type Camp = Pick<CampInTab, "askCoreRaw">;

/** What one group does in each time block, a carried-on cell as the one it carries on. */
export function heldBy(day: Omit<Day, "locks">, g: number): (Item | null)[] {
  let held: Item | null = null;
  return (day.rows[g] ?? "").split(",").map((cell) => {
    held = cell === "^" ? held : (day.items[Number(cell) - 1] ?? null);
    return held;
  });
}

/** Whom the other programs put at a place that week, the core asked (screens/records/other-programs.ts). */
export async function otherProgramsUse(
  camp: Camp,
  setup: SeasonSetup,
  schedules: readonly Built[],
  which: WhichWeek
): Promise<Use[]> {
  const request = otherProgramsRequest(
    setup,
    which,
    schedules.filter(
      (one) => one.week === which.week && one.status === "Published"
    )
  );
  const uses =
    request === null
      ? []
      : await answerOf<OtherProgramUse[]>(
          camp,
          JSON.parse(request) as Record<string, unknown>
        );
  return uses.flatMap(
    ({ date, startTime, endTime, locationId, groups, names }) =>
      locationId === null
        ? []
        : [
            {
              date,
              start: startTime,
              end: endTime,
              place: locationId,
              groups,
              names
            }
          ]
  );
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
