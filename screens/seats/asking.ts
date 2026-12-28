/**
 * What Assign Seats asks the core of a run, and what its answer is to be saved as. The core decides who
 * sits where; here is only which seats it is told to leave, and the answer in the run's own names.
 *
 * `saved`: the run's choices and linked choices as they are kept, which the core reads for itself.
 */
import type {
  Camper,
  ElectiveTime,
  Offering,
  Run,
  RunView,
  Seat
} from "./reading.ts";

/** A run that can be assigned: named, and at the revision its seats were read. */
export interface AskedView extends RunView {
  readonly run: { readonly id: string };
  readonly revision: number;
}
interface Lock {
  readonly camperId: string;
  readonly timeId: string;
  readonly activityId: string;
}
/** The core's `assignSeats` input. */
export interface Question {
  readonly campers: readonly { readonly id: string }[];
  readonly times: readonly {
    readonly id: string;
    readonly date: string;
    readonly blockOrder: number;
    readonly divisionOrder: number;
  }[];
  readonly offerings: readonly {
    readonly timeId: string;
    readonly activityId: string;
    readonly offeringId: string;
    readonly key: string;
    readonly name: string;
    readonly seats: number | null;
    readonly noLimit: boolean;
    readonly minimum: number | null;
  }[];
  /** The times each camper may be seated at. */
  readonly attendance: Readonly<Record<string, readonly string[]>>;
  readonly locks: readonly Lock[];
  readonly [saved: string]: unknown;
}
/** The core's answer. */
export interface Placed {
  readonly seats: readonly (Lock & {
    readonly locked: boolean;
    /** "<id>|<division>": a linked choice is the core's own in each division. */
    readonly linkedChoiceId?: string | null;
  })[];
  /** What had too few campers to run. */
  readonly dropped: readonly {
    readonly timeId: string;
    readonly activityId: string;
    readonly enrolled: number;
    readonly minimum: number;
  }[];
}
interface Spot {
  readonly offeringId: string;
  readonly day: string;
  readonly blockId: string;
}
export interface AssignRequest {
  readonly runId: string;
  readonly revision: number;
  /** Every seat but the locks, which stay as they are. */
  readonly seats: readonly (Spot & {
    readonly camperId: string;
    readonly linkedChoiceId: string | null;
  })[];
  readonly dropped: RunView["dropped"];
  /** What was closed when the seats were read: the save is refused if that has changed (ELECT-4.13). */
  readonly closedOfferingIds: readonly string[];
}
/** A camper Assign moved out of something closed; `to` is null when nothing was found for them. */
export interface Moved {
  readonly camperId: string;
  readonly timeKey: string | null;
  readonly from: Spot;
  readonly to: Spot | null;
  readonly was: "locked" | "hand" | "assigned";
}

const spotOf = ({ offeringId, day, blockId }: Spot): Spot => ({
  offeringId,
  day,
  blockId
});
const placeOf = (seat: Pick<Seat, "camperId" | "day" | "blockId">): string =>
  [seat.camperId, seat.day, seat.blockId].join("|");

/** The linked choice a seat came from, by its own id; null when it is of none. */
const linkedIdOf = ({
  linkedChoiceId: id
}: Pick<Seat, "linkedChoiceId">): string | null =>
  id === undefined || id === null || id === ""
    ? null
    : (id.split("|")[0] ?? null);

/** The time a seat is at, while its camper still takes it. */
function timeOf(run: Run, seat: Seat): ElectiveTime | null {
  const camper = run.camperById.get(seat.camperId);
  return camper ? run.timeOf(camper, seat.day, seat.blockId) : null;
}
/** The seat as the core is told to leave it; null when it is at no time its camper takes, or in nothing offered then. */
function lockOf(run: Run, seat: Seat): Lock | null {
  const time = timeOf(run, seat);
  const activityId = run.offeringById.get(seat.offeringId)?.activityId;
  return time?.offeringIds.includes(seat.offeringId) && activityId !== undefined
    ? { camperId: seat.camperId, timeId: time.key, activityId }
    : null;
}
const locksFor = (run: Run, seats: readonly Seat[]): readonly Lock[] =>
  seats.flatMap((seat) => lockOf(run, seat) ?? []);

/** The run's seats, by what becomes of each. */
function sorted(run: Run) {
  const isClosed = ({ offeringId }: Seat): boolean =>
    run.closedOfferings.has(offeringId);
  const { seats } = run.view;
  const closed = seats.filter(isClosed);
  const open = seats.filter((seat) => !isClosed(seat));
  const locked = open.filter((seat) => seat.locked);
  return {
    /** Seated again, a lock there or not (ELECT-4.13). */
    closed,
    locked,
    /** With any closed, whoever else has a seat keeps it; without, Assign seats them all again. */
    kept:
      closed.length === 0
        ? []
        : open.filter((seat) => !seat.locked && lockOf(run, seat) !== null)
  };
}

/** The locks that no longer apply: shown, and never undone here. */
export const strayLocks = (run: Run): readonly Seat[] =>
  sorted(run).locked.filter((seat) => lockOf(run, seat) === null);

function questionOf(run: Run, saved: object, locks: readonly Lock[]): Question {
  // Its camper is offered no time there, so nobody is seated over it.
  const strayAt = new Set(
    strayLocks(run).map((seat) =>
      [seat.camperId, timeOf(run, seat)?.key].join("|")
    )
  );
  const timesOf = (camper: Camper): readonly string[] =>
    run
      .timesOf(camper)
      .map(({ key }) => key)
      .filter((key) => !strayAt.has([camper.id, key].join("|")));
  const offeredAt = (time: ElectiveTime): readonly Offering[] =>
    time.offeringIds.flatMap((id) => run.offeringById.get(id) ?? []);
  return {
    campers: run.campers.map(({ id }) => ({ id })),
    times: run.times.map((time) => ({
      id: time.key,
      date: time.day,
      blockOrder: time.blockOrder,
      divisionOrder: time.divisionOrder
    })),
    offerings: run.times.flatMap((time) =>
      offeredAt(time).map((one) => ({
        timeId: time.key,
        activityId: one.activityId,
        offeringId: one.id,
        key: one.activityId,
        name: one.name,
        seats: one.noLimit ? null : one.seats,
        noLimit: one.noLimit,
        minimum: one.minimum
      }))
    ),
    attendance: Object.fromEntries(
      run.campers.map((camper) => [camper.id, timesOf(camper)])
    ),
    locks,
    ...saved
  };
}

/** What the core is asked of a run's linked choices, its seats as they are. */
export const linkedQuestion = (run: Run, saved: object): Question =>
  questionOf(run, saved, locksFor(run, sorted(run).locked));

/** Assign Seats: what the core is asked, and what its answer is saved as. */
export function seating(run: Run<AskedView>, saved: object) {
  const { closed, locked, kept } = sorted(run);

  function requestOf(placed: Placed): AssignRequest {
    const seated = placed.seats.flatMap((seat) => {
      const time = run.timeByKey.get(seat.timeId);
      const offering = run.offeringByActivity.get(seat.activityId);
      return seat.locked || !time || !offering
        ? []
        : [
            {
              camperId: seat.camperId,
              day: time.day,
              blockId: time.blockId,
              offeringId: offering.id,
              linkedChoiceId: linkedIdOf(seat)
            }
          ];
    });
    return {
      runId: run.view.run.id,
      revision: run.view.revision,
      // Those kept are sent too: a seat left out is taken away.
      seats: [
        ...seated,
        ...kept.map((seat) => ({
          camperId: seat.camperId,
          day: seat.day,
          blockId: seat.blockId,
          offeringId: seat.offeringId,
          linkedChoiceId: linkedIdOf(seat)
        }))
      ],
      dropped: placed.dropped.map((one) => ({
        t: one.timeId,
        a: one.activityId,
        h: one.enrolled,
        m: one.minimum
      })),
      closedOfferingIds: [...run.closedOfferings].sort()
    };
  }
  function movedBy({ seats }: AssignRequest): readonly Moved[] {
    const now = new Map(seats.map((seat) => [placeOf(seat), seat]));
    return closed.map((seat) => {
      const to = now.get(placeOf(seat));
      return {
        camperId: seat.camperId,
        timeKey: timeOf(run, seat)?.key ?? null,
        from: spotOf(seat),
        to: to ? spotOf(to) : null,
        was: seat.locked ? "locked" : seat.byHand ? "hand" : "assigned"
      };
    });
  }
  return {
    question: questionOf(run, saved, [
      ...locksFor(run, locked),
      ...locksFor(run, kept)
    ]),
    answered(placed: Placed) {
      const request = requestOf(placed);
      return { request, moved: movedBy(request) };
    }
  };
}
