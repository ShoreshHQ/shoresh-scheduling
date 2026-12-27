/**
 * What Undo and Redo on Elective Seats know of a seat (ELECT-5.16): the seat as it was, whether it
 * still stands as a change left it, and what in setup now keeps it from going back.
 * Pure: from the run's seats as the server sent them.
 */
import { chosenOf } from "./chosen";
import { readRun } from "./reading";

/** A seat as Undo needs it, at one camper's time; null when they have none. */
export function seatIn(view, { camperId, day, blockId }) {
  const seat = (view.seats || []).find(
    (s) => s.camperId === camperId && s.day === day && s.blockId === blockId
  );
  if (!seat || !seat.offeringId) return null;
  const { offeringId, locked, byHand, linkedChoiceId = null } = seat;
  // Only a locked seat is by hand (ElectiveSeatPutBack).
  return {
    offeringId,
    locked: !!locked,
    byHand: !!locked && !!byHand,
    linkedChoiceId
  };
}

export const NO_SEAT = {
  offeringId: null,
  locked: false,
  byHand: false,
  linkedChoiceId: null
};

/** These seats as they now stand: every save, whoever's it is, makes them other ones. */
export const standOf = (view) => `${view.run.id}|${view.revision}`;

/** Whether the seat is still as this change left it: a later change of it may be one Undo passed over. */
export function standsAsLeft(view, { before, ...at }) {
  const [now, then] = [seatIn(view, at) || NO_SEAT, before || NO_SEAT];
  return Object.keys(NO_SEAT).every((field) => now[field] === then[field]);
}

/** Whether a seat then can still be this linked choice's (ElectiveLinkedSeats.add). */
function fitsLinked(run, { offeringId, linkedChoiceId }, time) {
  const { known, linked } = chosenOf(run);
  // Not known here: the save checks it, and says so.
  if (!known) return true;
  const use = linked.get(linkedChoiceId);
  return !!use && use.offering.id === offeringId && use.timeKeys.has(time.key);
}

/**
 * Why a seat can't go back to its elective as setup now stands: it isn't offered then any more, or
 * the linked choice it came from no longer has it. Null when it can, or stays in the same one.
 */
export function whyNotBack(view, change) {
  const { camperId, day, blockId, before, after } = change;
  if (!after || (before && before.offeringId === after.offeringId)) return null;
  const run = readRun(view);
  const camper = run.camperById.get(camperId);
  const time = camper && run.timeOf(camper, day, blockId);
  const offering = run.offeringById.get(after.offeringId);
  const name = offering ? offering.name : "It";
  // Closed that week it is offered at no time, though its time still lists it (ELECT-4.13).
  if (
    !time ||
    !(time.offeringIds || []).includes(after.offeringId) ||
    run.closedOfferings.has(after.offeringId)
  ) {
    return `${name} isn't offered then any more.`;
  }
  return after.linkedChoiceId && !fitsLinked(run, after, time)
    ? `${name} isn't linked the same way any more.`
    : null;
}
