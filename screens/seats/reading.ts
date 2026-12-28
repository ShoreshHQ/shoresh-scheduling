/**
 * One run of an elective set as its place reads it, matched up: the times each camper takes, and what
 * their group is called. Each time says its groups, as the core gave them (`electiveTimes`). One seat rule is
 * still here, as today's reading has it (register 213): a camper takes their group's time, and one in no
 * group the first at that day and time block (`takenOf`; the core's is `takenBy`).
 */
import type { SeatWords } from "./words.ts";

/** A day, a time block and a division where the set sits (ELECT-4.10). */
export interface ElectiveTime {
  readonly key: string;
  readonly day: string;
  readonly blockId: string;
  readonly blockName: string;
  readonly startTime: string | null;
  readonly blockOrder: number;
  readonly divisionId: string | null;
  readonly divisionOrder: number;
  readonly groupIds: readonly string[];
  /** What is offered then: nothing closed that week (ELECT-4.13). */
  readonly offeringIds: readonly string[];
}
export interface Offering {
  readonly id: string;
  readonly activityId: string;
  readonly name: string;
  /** As setup has them; how many may sit there is `limit`. */
  readonly seats: number | null;
  readonly noLimit: boolean;
  /** The core's `seatLimit`: null for no limit, seats not chosen yet included (ELECT-4.1). */
  readonly limit: number | null;
  readonly minimum: number | null;
  readonly proposed: boolean;
}
export interface Group {
  readonly id: string;
  readonly name: string;
  readonly divisionId: string | null;
  /** Null for a group in no division (DIV-1.1). */
  readonly divisionName: string | null;
}
interface CamperRead {
  readonly id: string;
  readonly name: string;
  readonly groupId: string | null;
  /** As they were saved: the core reads them. */
  readonly choices: string | null;
}
export interface Camper extends CamperRead {
  readonly group: Group | null;
}
export interface Seat {
  readonly id: string;
  readonly camperId: string;
  readonly day: string;
  readonly blockId: string;
  readonly offeringId: string;
  readonly locked: boolean;
  /** Put there by a person. */
  readonly byHand?: boolean;
  /** The linked choice it came from. */
  readonly linkedChoiceId?: string | null;
}
export interface LinkedChoice {
  readonly id: string;
  readonly name: string;
  readonly offeringId: string;
}
/** What a place answers about a run, in as much as is read here. */
export interface RunView {
  /** In the week's order, then the divisions'. */
  readonly times: readonly ElectiveTime[];
  readonly closedOfferingIds: readonly string[];
  readonly offerings: readonly Offering[];
  readonly linkedChoices: readonly LinkedChoice[];
  /** In setup's order. */
  readonly groups: readonly Group[];
  readonly campers: readonly CamperRead[];
  readonly seats: readonly Seat[];
  /** What didn't run when seats were last assigned: activity `a` at time `t` had `h` and needed `m`. */
  readonly dropped: readonly {
    readonly t: string;
    readonly a: string;
    readonly h: number;
    readonly m: number;
  }[];
}

/** A run matched up. `View`: all its place answered. */
export interface Run<View extends RunView = RunView> {
  readonly view: View;
  readonly times: readonly ElectiveTime[];
  readonly timeByKey: ReadonlyMap<string, ElectiveTime>;
  readonly groups: ReadonlyMap<string, Group>;
  readonly offerings: readonly Offering[];
  readonly offeringById: ReadonlyMap<string, Offering>;
  readonly offeringByActivity: ReadonlyMap<string, Offering>;
  readonly closedOfferings: ReadonlySet<string>;
  readonly campers: readonly Camper[];
  readonly camperById: ReadonlyMap<string, Camper>;
  /** The time a camper takes on a day in a time block; null when they have none. */
  readonly timeOf: (
    camper: Pick<Camper, "groupId">,
    day: string,
    blockId: string
  ) => ElectiveTime | null;
  /** Every time a camper takes, in the week's order. */
  readonly timesOf: (camper: Pick<Camper, "groupId">) => ElectiveTime[];
}

/** A day and a time block, which divisions may share. */
export const slotOf = (day: string, blockId: string): string =>
  `${day}|${blockId}`;

const byId = <T extends { readonly id: string }>(
  rows: readonly T[]
): Map<string, T> => new Map(rows.map((row) => [row.id, row]));

export function readRun<View extends RunView>(view: View): Run<View> {
  const { times, offerings } = view;
  const groups = byId(view.groups);
  const campers = view.campers.map((camper) => ({
    ...camper,
    group: groups.get(camper.groupId ?? "") ?? null
  }));
  const slots = Map.groupBy(times, ({ day, blockId }) => slotOf(day, blockId));
  /** One of a slot's times: their group's, or the first for a camper in no group. */
  const takenOf = (
    here: readonly ElectiveTime[],
    { groupId }: Pick<Camper, "groupId">
  ): ElectiveTime | null =>
    (groupId === null
      ? here[0]
      : here.find(({ groupIds }) => groupIds.includes(groupId))) ?? null;
  return {
    view,
    times,
    timeByKey: new Map(times.map((time) => [time.key, time])),
    groups,
    offerings,
    offeringById: byId(offerings),
    offeringByActivity: new Map(offerings.map((one) => [one.activityId, one])),
    closedOfferings: new Set(view.closedOfferingIds),
    campers,
    camperById: byId(campers),
    timeOf: (camper, day, blockId) =>
      takenOf(slots.get(slotOf(day, blockId)) ?? [], camper),
    timesOf: (camper) =>
      [...slots.values()].flatMap((here) => takenOf(here, camper) ?? [])
  };
}

/**
 * A group's name as electives say it: "Cedar (Juniors)" where two of the run's groups are called Cedar
 * (DIV-1.5). `name` may be one kept at Finalize: no longer the group's, it stays as it was kept.
 */
export function bunkName(
  { groups }: Pick<Run, "groups">,
  name: string,
  groupId: string | null
): string {
  const group = groups.get(groupId ?? "");
  const isShared =
    group?.name === name &&
    [...groups.values()].some((one) => one !== group && one.name === name);
  return isShared && group.divisionName
    ? `${name} (${group.divisionName})`
    : name;
}

/** "Cedar", or "No bunk". */
export const bunkOf = (
  run: Pick<Run, "groups">,
  { group }: Pick<Camper, "group">,
  words: Pick<SeatWords, "sIn">
): string =>
  group === null
    ? `No ${words.sIn("Group")}`
    : bunkName(run, group.name, group.id);

/** What tells campers of one name apart, by camper: their bunk. Nobody else is in it. */
export function toldApart(
  run: Pick<Run, "groups" | "campers">,
  words: Pick<SeatWords, "sIn">
): Map<string, string> {
  const alike = Map.groupBy(run.campers, ({ name }) =>
    name.trim().toLowerCase()
  );
  return new Map(
    [...alike.values()]
      .filter(({ length }) => length > 1)
      .flat()
      .map((camper) => [camper.id, bunkOf(run, camper, words)])
  );
}
