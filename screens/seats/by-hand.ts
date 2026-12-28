/**
 * A seat changed by hand on Elective Seats, as Undo and Redo know it (ELECT-5.16): one camper's, at one
 * time, before the change and after, and what in setup now keeps it from going back.
 */
import type { Run, RunView } from "./reading.ts";

/** One camper's place at one time. */
export interface SeatAt {
  readonly camperId: string;
  readonly day: string;
  readonly blockId: string;
}
/** What is in it: in no offering, nothing. */
export interface HeldSeat {
  readonly offeringId: string | null;
  readonly locked: boolean;
  /** Put there by a person. Only a locked seat is. */
  readonly byHand: boolean;
  readonly linkedChoiceId: string | null;
}
/** One change made by hand. */
export interface HandStep {
  readonly id: number;
  /** "Locked Ivy · Tue 10:00". */
  readonly label: string;
  readonly at: SeatAt;
  readonly before: HeldSeat;
  readonly after: HeldSeat;
}
/** Whether a seat can still be this linked choice's at that time; true when that isn't known here: the save says. */
export type IsStillLinked = (seat: {
  readonly linkedChoiceId: string;
  readonly offeringId: string;
  readonly timeKey: string;
}) => boolean;

export function seatIn(
  { seats }: Pick<RunView, "seats">,
  at: SeatAt
): HeldSeat {
  const seat = seats.find(
    ({ camperId, day, blockId }) =>
      camperId === at.camperId && day === at.day && blockId === at.blockId
  );
  const isLocked = seat?.locked === true;
  return {
    offeringId: seat?.offeringId ?? null,
    locked: isLocked,
    byHand: isLocked && seat.byHand === true,
    linkedChoiceId: seat?.linkedChoiceId ?? null
  };
}

export const isSameSeat = (a: HeldSeat, b: HeldSeat): boolean =>
  a.offeringId === b.offeringId &&
  a.locked === b.locked &&
  a.byHand === b.byHand &&
  a.linkedChoiceId === b.linkedChoiceId;

/**
 * Why a seat can't go back to its elective as setup is now: "Archery isn't offered then any more." Null
 * when it can, when it goes back to none, and when it is in the same one, only its lock another.
 */
export function whyNotBack(
  run: Run,
  { camperId, day, blockId }: SeatAt,
  { from, to }: { readonly from: HeldSeat; readonly to: HeldSeat },
  isStillLinked: IsStillLinked
): string | null {
  const { offeringId, linkedChoiceId } = to;
  if (offeringId === null || offeringId === from.offeringId) {
    return null;
  }
  const name = run.offeringById.get(offeringId)?.name ?? "It";
  const camper = run.camperById.get(camperId);
  const time = camper ? run.timeOf(camper, day, blockId) : null;
  // Closed that week it is offered at no time, though its time still lists it (ELECT-4.13).
  if (
    time?.offeringIds.includes(offeringId) !== true ||
    run.closedOfferings.has(offeringId)
  ) {
    return `${name} isn't offered then any more.`;
  }
  return linkedChoiceId === null ||
    isStillLinked({ linkedChoiceId, offeringId, timeKey: time.key })
    ? null
    : `${name} isn't linked the same way any more.`;
}
