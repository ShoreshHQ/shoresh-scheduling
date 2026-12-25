/**
 * A second program for a made-up camp, for the tests and walks of a season with two: the Teens have a day
 * of their own, and on Mondays all three of their groups swim from 8:30 to 9:15, over the end of the camp's
 * Period 1 and the start of its Period 2, which fills the Lake Dock.
 */
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import type { ListKind } from "../../../screens/records/setup.ts";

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

export const TEEN_ROWS: readonly Added[] = [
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
    startTime: "08:30",
    endTime: "09:15",
    partOfDay: "Morning",
    sortOrder: 1
  }),
  add("timeBlocks", {
    id: "teen-b1",
    program: TEENS,
    name: "Teen noon",
    startTime: "12:15",
    endTime: "13:15",
    partOfDay: "Afternoon",
    sortOrder: 2
  }),
  add("recurringActivities", {
    id: "teen-swim",
    program: TEENS,
    name: "Teen Swim",
    location: "loc3",
    timeBlock: "teen-b0",
    lastTimeBlock: "teen-b0",
    length: 1,
    days: ["Monday"],
    sortOrder: 1
  })
];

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
