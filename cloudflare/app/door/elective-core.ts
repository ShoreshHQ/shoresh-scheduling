/** What electives ask the Rust core, which holds the rules of seats (core/engine/src/seat_rules). */
import type { Answer } from "../../../screens/records/failure.ts";
import type { Day } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { ElectiveTime } from "../../../screens/seats/reading.ts";
import { CoreNotStarted } from "../../../screens/week/open-week.ts";
import type { CampInTab } from "./shared/camp.ts";
import { thrown } from "./shared/errors.ts";

/** The core's answer, or why it refused. */
export async function asked<T>(
  { askCoreRaw }: Pick<CampInTab, "askCoreRaw">,
  request: object
): Promise<Answer<T>> {
  try {
    return JSON.parse(await askCoreRaw(JSON.stringify(request))) as Answer<T>;
  } catch (error) {
    throw thrown(
      error instanceof CoreNotStarted ? error.failure : { kind: "noAnswer" }
    );
  }
}

/** The core's answer to what it never refuses. */
export async function answerOf<T>(
  camp: Pick<CampInTab, "askCoreRaw">,
  request: object
): Promise<T> {
  const reply = await asked<T>(camp, request);
  if ("failure" in reply) {
    throw thrown(reply.failure);
  }
  return reply.answer;
}

export interface ElectiveTimes {
  readonly times: readonly ElectiveTime[];
  /** Every cell that holds the set, "2026-07-08|<block>|<division>|<group>". */
  readonly cells: readonly string[];
}

/**
 * The activities closed in a week: their own week mark, or their place's (CLOSE-4.2, 4.4). A closed
 * offering is offered at no time (ELECT-4.13).
 */
export function closedIn(
  setup: Pick<SeasonSetup, "weekExceptions" | "activities">,
  week: string
): string[] {
  const marks = setup.weekExceptions.filter((mark) => mark.week === week);
  const activities = new Set(marks.flatMap(({ activity }) => activity ?? []));
  const places = new Set(marks.flatMap(({ location }) => location ?? []));
  return setup.activities
    .filter(
      ({ id, location }) =>
        activities.has(id) || (location !== null && places.has(location))
    )
    .map(({ id }) => id);
}

/** Where a set sits on these days, and which of its offerings each time offers. */
export const electiveTimes = (
  camp: Pick<CampInTab, "askCoreRaw">,
  setup: Pick<SeasonSetup, "divisions" | "eligibilities">,
  about: {
    readonly electiveSet: string;
    /** Activities closed that week (`closedIn`); none when left out. */
    readonly closed?: readonly string[];
    readonly days: readonly Day[];
    readonly groups: readonly {
      readonly id: string;
      readonly division: string | null;
    }[];
    readonly offerings: SeasonSetup["offerings"];
  }
): Promise<ElectiveTimes> =>
  answerOf(camp, {
    call: "electiveTimes",
    electiveSet: about.electiveSet,
    groups: about.groups.map(({ id, division }) => {
      const its = setup.divisions.find((one) => one.id === division);
      return {
        id,
        division,
        noDivision: its?.noDivision ?? false,
        divisionOrder: its?.sortOrder ?? null
      };
    }),
    days: about.days.map(({ date, blocks, groups, items, rows }) => ({
      day: date,
      grid: {
        blocks: blocks.map(({ id, name, startTime }) => ({
          id,
          name,
          startTime
        })),
        groups: groups.map(({ id }) => id),
        items: items.map(({ kind, id }) => ({ kind, id })),
        rows: rows.map((row) => row.split(","))
      }
    })),
    closed: about.closed ?? [],
    offerings: about.offerings.map(({ id, activity, proposed }) => ({
      id,
      activity,
      proposed
    })),
    eligibility: setup.eligibilities.map(({ activity, division, group }) => ({
      activity,
      division,
      group
    }))
  });

/** An offering's seats, and those free beside these locked ones; null for no limit. */
export const limitOf = (
  camp: Pick<CampInTab, "askCoreRaw">,
  offering:
    Pick<SeasonSetup["offerings"][number], "seats" | "noSeatLimit"> | undefined,
  locked = 0
): Promise<{ readonly limit: number | null; readonly free: number | null }> =>
  answerOf(camp, {
    call: "seatLimit",
    offering: {
      seats: offering?.seats ?? null,
      noLimit: offering?.noSeatLimit ?? false
    },
    locked
  });
