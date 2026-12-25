/** The camp's rows in the order Salesforce gives them to a screen (SeasonSetupReader, ElectiveMenus). */
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import { inDayOrder } from "../../../screens/setup/special-items.ts";
import { WEEKDAYS } from "../../../screens/setup/weekdays.ts";

type Key = string | number;
/** Rows by what `keys` says of each, the first that differs deciding. */
function by<T>(rows: readonly T[], keys: (row: T) => readonly Key[]): T[] {
  const compare = (a: Key, b: Key): number => (a < b ? -1 : a > b ? 1 : 0);
  return rows
    .map((row) => ({ row, keys: keys(row) }))
    .sort((a, b) =>
      a.keys.reduce<number>(
        (so, key, at) => so || compare(key, b.keys[at] ?? ""),
        0
      )
    )
    .map(({ row }) => row);
}

interface Listed {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number | null;
}
/** `SortOrder NULLS LAST, Name, Id`; Salesforce sorts names whatever their capitals. */
const setupOrder = <T extends Listed>(rows: readonly T[]): T[] =>
  by(rows, ({ sortOrder, name, id }) => [
    sortOrder ?? Infinity,
    name.toLowerCase(),
    id
  ]);

/** A week's lists in the order its season's setup has them: the store gives them by id. */
export function weekInOrder<W extends object>(week: W, setup: SeasonSetup): W {
  const lists = setup as unknown as Readonly<Record<string, unknown>>;
  return Object.fromEntries(
    Object.entries(week).map(([kind, rows]: [string, unknown]) => {
      const inSetup = lists[kind];
      if (!Array.isArray(rows) || !Array.isArray(inSetup)) {
        return [kind, rows];
      }
      const at = new Map(
        (inSetup as { readonly id?: string }[]).map(({ id }, i) => [id, i])
      );
      return [
        kind,
        by(rows as { readonly id?: string }[], ({ id }) => [at.get(id) ?? 0])
      ];
    })
  ) as W;
}

export function inOrder(camp: SeasonSetup): SeasonSetup {
  const nameOf = (rows: readonly Omit<Listed, "sortOrder">[], id: string) =>
    rows.find((row) => row.id === id)?.name.toLowerCase() ?? "";
  const placeIn = (rows: readonly { readonly id: string }[], id: string) =>
    rows.findIndex((row) => row.id === id);
  const staffMembers = setupOrder(camp.staffMembers);
  const divisions = setupOrder(camp.divisions);
  return {
    ...camp,
    programs: setupOrder(camp.programs),
    weeks: by(camp.weeks, ({ startDate, sortOrder, id }) => [
      startDate,
      sortOrder ?? -Infinity,
      id
    ]),
    divisions,
    groups: by(setupOrder(camp.groups), ({ division }) => [
      placeIn(divisions, division)
    ]),
    timeBlocks: by(camp.timeBlocks, ({ startTime, sortOrder, id }) => [
      startTime,
      sortOrder ?? -Infinity,
      id
    ]),
    locations: setupOrder(camp.locations),
    activities: setupOrder(camp.activities),
    offTimes: by(camp.offTimes, ({ timeBlock, day, id }) => [
      timeBlock,
      WEEKDAYS.indexOf(day),
      id
    ]),
    staffMembers,
    leaders: by(camp.leaders, ({ staffMember, id }) => [
      placeIn(staffMembers, staffMember),
      id
    ]),
    fixedActivities: setupOrder(camp.fixedActivities),
    recurringActivities: setupOrder(camp.recurringActivities),
    electiveSets: by(camp.electiveSets, ({ name, id }) => [
      name.toLowerCase(),
      id
    ]),
    offerings: by(camp.offerings, ({ activity, id }) => [
      nameOf(camp.activities, activity),
      id
    ]),
    whoRows: by(camp.whoRows, ({ id }) => [id]),
    weekExceptions: by(camp.weekExceptions, ({ id }) => [id]),
    specialDays: setupOrder(camp.specialDays),
    specialEvents: setupOrder(camp.specialEvents),
    specialDates: inDayOrder(camp.specialDates, camp.weeks)
  };
}
