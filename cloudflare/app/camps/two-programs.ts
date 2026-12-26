/**
 * A second program for a made-up camp, for the tests and walks of a season with two: the Teens have a day
 * of their own, and on Mondays all three of their groups swim in its first time block, over the end of the
 * camp's Period 1 and the start of its Period 2, which fills the place they swim at.
 */
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import type { ListKind } from "../../../screens/records/setup.ts";
import { smallCamp } from "./small.ts";

export const TEENS = "teens";

interface Added {
  readonly do: "add";
  readonly kind: ListKind;
  readonly row: Readonly<Record<string, unknown>>;
}
const add = (kind: ListKind, row: Added["row"]): Added => ({
  do: "add",
  kind,
  row
});

/** Where the Teens swim, and their two time blocks, each its start and end. */
interface TeenDay {
  readonly at: string;
  readonly morning: readonly [string, string];
  readonly afternoon: readonly [string, string];
}
const teens = ({ at, morning, afternoon }: TeenDay): readonly Added[] => [
  add("programs", {
    id: TEENS,
    name: "Teens",
    days: ["Monday", "Tuesday"],
    sortOrder: null
  }),
  add("divisions", {
    id: "teen-division",
    program: TEENS,
    name: "Teen division",
    noDivision: false,
    sortOrder: 1
  }),
  ...["teen-1", "teen-2", "teen-3"].map((id, at) =>
    add("groups", {
      id,
      name: `Teen ${String(at + 1)}`,
      division: "teen-division",
      availability: "AllDay",
      sortOrder: at + 1
    })
  ),
  add("timeBlocks", {
    id: "teen-b0",
    program: TEENS,
    name: "Teen morning",
    startTime: morning[0],
    endTime: morning[1],
    partOfDay: "Morning",
    sortOrder: 1
  }),
  add("timeBlocks", {
    id: "teen-b1",
    program: TEENS,
    name: "Teen afternoon",
    startTime: afternoon[0],
    endTime: afternoon[1],
    partOfDay: "Afternoon",
    sortOrder: 2
  }),
  add("recurringActivities", {
    id: "teen-swim",
    program: TEENS,
    name: "Teen Swim",
    location: at,
    timeBlock: "teen-b0",
    lastTimeBlock: "teen-b0",
    length: 1,
    days: ["Monday"],
    sortOrder: 1
  })
];

/** Beside the medium test camp: at its Lake Dock. */
export const TEEN_ROWS = teens({
  at: "loc3",
  morning: ["08:30", "09:15"],
  afternoon: ["12:15", "13:15"]
});
/** Beside the Small Camp, at its Pool; their day ends when its does. */
export const TEENS_BESIDE_SMALL = teens({
  at: "location-pool",
  morning: ["09:30", "10:30"],
  afternoon: ["14:30", smallCamp.day.at(-1)?.[2] ?? "16:00"]
});

/** The camp with these rows more in its one season's setup. */
export function withRows(
  camp: KeptCamp,
  rows: readonly Pick<Added, "kind" | "row">[]
): KeptCamp {
  return {
    ...camp,
    seasons: camp.seasons.map((season) => ({
      ...season,
      setup: Object.fromEntries(
        Object.entries(season.setup).map(([kind, has]) => [
          kind,
          Array.isArray(has)
            ? [
                ...(has as object[]),
                ...rows.flatMap((one) => (one.kind === kind ? [one.row] : []))
              ]
            : (has as object)
        ])
      ) as unknown as typeof season.setup
    }))
  };
}
