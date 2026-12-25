/** How full an offering is, as the core counts it (Apex ElectiveSeatCounts, ELECT-4.1, 4.11), and Roots' seats. */
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { CampInTab } from "./camp.ts";
import { answerOf, type ElectiveTime } from "./elective-core.ts";
import type { Seat } from "./elective-rows.ts";
import { runNow, runsOn } from "./elective-run.ts";
import type { Here, Row } from "./here.ts";
import { shownWeekOf } from "./weeks.ts";

interface At {
  /** The time's key. */
  readonly time: string;
  readonly offering: string;
}
interface Seated {
  readonly day: string;
  readonly blockId: string;
  readonly group: string | null;
  readonly offering: string;
}
interface Counts {
  /** Each offering at each time it has campers. */
  readonly counted: readonly (At & { readonly count: number })[];
  /** The campers at each asked for. */
  readonly at: readonly number[];
}

/** A seat, counted at the time its camper's group takes then. */
export const seatedBy = (
  { date, timeBlock, offering }: Seat,
  group: string | null
): Seated => ({ day: date, blockId: timeBlock, group, offering });

export const countsOf = (
  camp: Pick<CampInTab, "askCoreRaw">,
  times: readonly ElectiveTime[],
  {
    seated = [],
    added = [],
    at = []
  }: {
    readonly seated?: readonly Seated[];
    readonly added?: readonly At[];
    readonly at?: readonly At[];
  }
): Promise<Counts> =>
  answerOf(camp, {
    call: "seatCounts",
    times,
    seated,
    added,
    at: at.map(({ time, offering }) => ({ time, offering }))
  });

/** An offering's seats, and those free beside these locked ones; null for no limit. */
export const limitOf = (
  camp: Pick<CampInTab, "askCoreRaw">,
  offering: SeasonSetup["offerings"][number] | undefined,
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

const SEAT_ROWS = 4;

/**
 * Roots' elective seats (Apex RootsSeats): the shown week's latest run, or the one not final beside it;
 * its first offerings with the most campers each has at one time, and every one kept below its minimum.
 */
export async function rootsSeats(
  here: Here,
  { season, weeks }: SeasonSetup
): Promise<Row> {
  const { camp } = here;
  const schedules = await here.schedules();
  const week = shownWeekOf(weeks, schedules)?.id;
  const runs = runsOn(camp, schedules)
    .filter((run) => run.season === season.id && run.week === week)
    .reverse();
  const [latest] = runs;
  if (latest === undefined) {
    return { seats: [], shortSeats: [] };
  }
  const run =
    runs.find(
      ({ electiveSet, schedule, status }) =>
        electiveSet === latest.electiveSet &&
        schedule === latest.schedule &&
        status === "Committed"
    ) ?? latest;
  const now = await runNow(here, run.id);
  const groupOf = new Map(
    now.choices.map(({ camper, group }) => [camper, group])
  );
  const { counted } = await countsOf(camp, now.shown.times, {
    seated: now.seats.flatMap((seat) => {
      const group = groupOf.get(seat.camper);
      return group === undefined ? [] : [seatedBy(seat, group)];
    })
  });
  const seats = await Promise.all(
    now.offerings
      .filter(({ proposed }) => !proposed)
      .map(async (offering) => {
        const counts = counted.flatMap((one) =>
          one.offering === offering.id ? [one.count] : []
        );
        return {
          name:
            now.setup.activities.find(({ id }) => id === offering.activity)
              ?.name ?? null,
          seats: (await limitOf(camp, offering)).limit,
          minimum: offering.minimumToRun,
          taken: Math.max(0, ...counts),
          fewest: counts.length === 0 ? 0 : Math.min(...counts)
        };
      })
  );
  return {
    seatsSetId: run.electiveSet,
    seatsWeekId: run.week,
    seatsScheduleId: run.schedule,
    seatsRunId: run.id,
    seats: seats.slice(0, SEAT_ROWS),
    shortSeats: seats.filter(
      ({ minimum, fewest }) =>
        minimum !== null && fewest > 0 && fewest < minimum
    )
  };
}
