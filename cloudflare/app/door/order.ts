/** The camp's rows in the order Salesforce gives them to a screen (SeasonSetupReader, ElectiveMenus). */
import type { Camp } from "./set-times.ts";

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

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
] as const;

export function inOrder(camp: Camp): Camp {
  const nameOf = (rows: readonly Omit<Listed, "sortOrder">[], id: string) =>
    rows.find((row) => row.id === id)?.name.toLowerCase() ?? "";
  const staffMembers = setupOrder(camp.staffMembers);
  return {
    ...camp,
    divisions: setupOrder(camp.divisions),
    groups: setupOrder(camp.groups),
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
      staffMembers.findIndex((one) => one.id === staffMember),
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
    coverages: by(camp.coverages, ({ id }) => [id]),
    weekExceptions: by(camp.weekExceptions, ({ id }) => [id])
  };
}
