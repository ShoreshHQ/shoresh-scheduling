/**
 * Whether a save of setup would leave two fixed or recurring activities that can't both happen
 * (Greg, 2026-10-16: clashes "must not be allowed"), whichever side the change comes from. The core
 * finds the first one over the whole season as the save would leave it (`setTimeClash`); here is when
 * it is asked, what it is sent, and its answer as a refusal (Apex `SetTimeTriggers`, `SetTimeGuard`).
 */
import { refused, type Answer, type Failure } from "./failure.ts";
import type { ListKind, SeasonSetup } from "./setup.ts";
import type { Written } from "./setup-store.ts";
import {
  setTimeClashSays,
  type ClashSide,
  type SetTimeClash
} from "../setup/set-time-clash.ts";
import type { SetupWords } from "../setup/words.ts";
import { WEEKDAYS } from "../setup/weekdays.ts";

type Refused = { readonly failure: Failure } | null;

/** A fixed or recurring activity as the core names it. */
interface ItemNamed {
  readonly kind: "F" | "R";
  readonly id: string;
}
/** What the core answers, every record by its id; null when nothing clashes. */
type Found =
  | { readonly says: "pastEnd"; readonly item: ItemNamed }
  | {
      readonly says: "closedDay";
      readonly item: ItemNamed;
      readonly day: string;
    }
  | {
      readonly says: "sameGroup";
      readonly item: ItemNamed;
      readonly other: ItemNamed;
      readonly group: string;
      readonly block: string;
      readonly day: string;
      readonly week: string | null;
    }
  | {
      readonly says: "overLocation";
      readonly item: ItemNamed;
      readonly items: readonly ItemNamed[];
      readonly location: string;
      readonly count: number;
      readonly block: string;
      readonly day: string;
      readonly week: string | null;
    };

/** What the core must be asked before a save is kept. */
export interface ClashQuestion {
  readonly request: string;
  /** Why the save can't be, from the core's reply. Throws when the core refused the question. */
  readonly refusal: (reply: Answer<unknown>) => Refused;
}

const byId = <T extends { readonly id: string }>(
  rows: readonly T[] | undefined,
  id: string
): T | undefined => rows?.find((row) => row.id === id);

/** As the core reads it: one that doesn't say fits one group. */
const fitsAt = (groups: number | null | undefined): number => groups ?? 1;

const sameDays = (one: readonly string[], other: readonly string[]): boolean =>
  WEEKDAYS.every((day) => one.includes(day) === other.includes(day));

/**
 * The side a change comes from, or null when nothing it changes can make a clash. A save that changes
 * several is said from the side that isn't the fixed or recurring activity's own.
 */
function sideOf(
  was: SeasonSetup | null,
  next: SeasonSetup,
  written: Written
): ClashSide | null {
  /** Rows as they were. */
  const before = <K extends "whoRows" | "weekExceptions">(
    kind: K,
    ids: readonly string[]
  ): SeasonSetup[K][number][] =>
    (was?.[kind] ?? []).filter(({ id }) => ids.includes(id));
  const idsOf = (rows: readonly { readonly id: string }[]): string[] =>
    rows.map(({ id }) => id);
  const isThere = (kind: ListKind, id: string | null): boolean =>
    id !== null && next[kind].some((row) => "id" in row && row.id === id);

  const fewerFit = written.locations.put.some(
    ({ id, groupsThatFit }) =>
      fitsAt(groupsThatFit) < fitsAt(byId(was?.locations, id)?.groupsThatFit)
  );
  /** Marks that were, in weeks still there: what each was on runs that week again. */
  const marks = (ids: readonly string[]): SeasonSetup["weekExceptions"] =>
    before("weekExceptions", ids).filter(({ week }) => isThere("weeks", week));
  const { put: marksPut, gone: marksGone } = written.weekExceptions;
  const isPlaceBack = ({
    group,
    location
  }: SeasonSetup["weekExceptions"][number]): boolean =>
    isThere("groups", group) || isThere("locations", location);
  const other =
    written.weeks.put.some(({ id }) => byId(was?.weeks, id) === undefined) ||
    written.timeBlocks.put.length + written.timeBlocks.gone.length > 0 ||
    written.groups.put.some((group) => {
      const old = byId(was?.groups, group.id);
      return (
        old?.availability !== group.availability ||
        old.division !== group.division
      );
    }) ||
    written.programs.put.some(({ id, days }) => {
      const old = byId(was?.programs, id);
      return old !== undefined && !sameDays(old.days, days);
    }) ||
    marks(marksGone).some(isPlaceBack);
  if (other) {
    return "other";
  }
  if (fewerFit) {
    return "location";
  }
  const item =
    written.fixedActivities.put.length > 0 ||
    written.recurringActivities.put.length > 0 ||
    written.whoRows.put.some((row) => row.recurringActivity !== null) ||
    // Fewer of them can widen it to everyone.
    before("whoRows", [
      ...written.whoRows.gone,
      ...idsOf(written.whoRows.put)
    ]).some(({ recurringActivity }) =>
      isThere("recurringActivities", recurringActivity)
    ) ||
    // One changed to be about something else is said from here whatever it was on
    // (Apex `SetTimeTriggers.weekExceptionsMoved`).
    marks(idsOf(marksPut)).some(isPlaceBack) ||
    marks([...marksGone, ...idsOf(marksPut)]).some(
      ({ fixedActivity, recurringActivity }) =>
        isThere("fixedActivities", fixedActivity) ||
        isThere("recurringActivities", recurringActivity)
    );
  return item ? "item" : null;
}

/**
 * The setup as the core reads it, without the rows that can't clash. A fixed or recurring activity
 * kept before the records held times has none until someone chooses it (migrations.ts, step 7): it
 * never happens, so it is left out with its rows, and stops no other from being saved.
 */
function requestOf(next: SeasonSetup): string {
  const { programs, weeks, divisions, groups, timeBlocks, locations } = next;
  const timed = <T extends { readonly timeBlock: string | null }>(
    rows: readonly T[]
  ): T[] => rows.filter(({ timeBlock }) => timeBlock !== null);
  const fixedActivities = timed(next.fixedActivities);
  const recurringActivities = timed(next.recurringActivities);
  const isAsked = (
    rows: readonly { readonly id: string }[],
    id: string | null
  ): boolean => id === null || byId(rows, id) !== undefined;
  return JSON.stringify({
    call: "setTimeClash",
    setup: {
      programs,
      weeks,
      divisions,
      groups,
      timeBlocks,
      locations,
      activities: [],
      fixedActivities,
      recurringActivities,
      electiveSets: [],
      coverages: next.whoRows.filter(
        ({ recurringActivity }) =>
          recurringActivity !== null &&
          isAsked(recurringActivities, recurringActivity)
      ),
      weekExceptions: next.weekExceptions.filter(
        ({ activity, fixedActivity, recurringActivity }) =>
          activity === null &&
          isAsked(fixedActivities, fixedActivity) &&
          isAsked(recurringActivities, recurringActivity)
      ),
      specialDates: []
    }
  });
}

/** The clash with every record's name in place of its id. */
function withNames(found: Found, next: SeasonSetup): SetTimeClash {
  const the = <T extends { readonly id: string }>(
    rows: readonly T[],
    id: string
  ): T => {
    const row = byId(rows, id);
    if (row === undefined) {
      throw new Error("the core named a record that wasn't sent");
    }
    return row;
  };
  const rowOf = ({
    kind,
    id
  }: ItemNamed):
    | SeasonSetup["fixedActivities"][number]
    | SeasonSetup["recurringActivities"][number] =>
    kind === "F"
      ? the(next.fixedActivities, id)
      : the(next.recurringActivities, id);
  const setTime = (item: ItemNamed): { name: string; isFixed: boolean } => ({
    name: rowOf(item).name,
    isFixed: item.kind === "F"
  });
  const item = setTime(found.item);
  if (found.says === "pastEnd" || found.says === "closedDay") {
    const { program: its, length } = rowOf(found.item);
    const program = the(next.programs, its).name;
    return found.says === "pastEnd"
      ? { says: found.says, item, program, length: length ?? 1 }
      : { says: found.says, item, program, day: found.day };
  }
  const moment = {
    block: the(next.timeBlocks, found.block).name,
    day: found.day,
    week: found.week === null ? null : the(next.weeks, found.week).name
  };
  if (found.says === "sameGroup") {
    return {
      says: found.says,
      item,
      other: setTime(found.other),
      group: the(next.groups, found.group).name,
      ...moment
    };
  }
  const { name, groupsThatFit } = the(next.locations, found.location);
  return {
    says: found.says,
    item,
    items: found.items.map(setTime),
    location: name,
    fits: fitsAt(groupsThatFit),
    count: found.count,
    ...moment
  };
}

/** Null when there is nothing to ask: nothing here can clash, or the change can't have made it. */
export function clashQuestion(
  was: SeasonSetup | null,
  next: SeasonSetup,
  written: Written,
  words: () => SetupWords
): ClashQuestion | null {
  if (next.fixedActivities.length + next.recurringActivities.length === 0) {
    return null;
  }
  const side = sideOf(was, next, written);
  if (side === null) {
    return null;
  }
  return {
    request: requestOf(next),
    refusal: (reply) => {
      if ("failure" in reply) {
        throw new Error("the core refused the clash question");
      }
      const found = reply.answer as Found | null;
      return found === null
        ? null
        : refused("notAllowed", {
            kind:
              found.item.kind === "F"
                ? "fixedActivities"
                : "recurringActivities",
            id: found.item.id,
            words: setTimeClashSays(withNames(found, next), side, words())
          });
    }
  };
}
