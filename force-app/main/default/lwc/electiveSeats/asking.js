/**
 * What the seat engine is asked of a run (c/electiveEngine, ADR 0016) and what is saved from its
 * answer: the engine's input, the locks, the seats held beside a closed elective, what Assign sends
 * and who it moved. Pure: no server calls, no clock, no chance.
 */
import { assignSeats } from "c/electiveEngine";
import { choicesOf } from "./choiceTimes";
import { linkedIdOf, linkedOf } from "./linked";
import { readRun } from "./reading";

/**
 * The seat engine's input for this run (ADR 0016 choice 3): campers by Id, the times, each time's
 * offerings (keyed by their activity, as choices name them), choices, who takes which time, and
 * the locked seats that still fit, and the set's linked choices (slice E8, ./linked.js). Also the
 * locks that no longer fit (shown, never sent); the camper is not placed at their day and block,
 * which they still hold.
 */
export function engineInput(run, terms) {
  const linked = linkedOf(run);
  const { choices, unmatched } = choicesOf(run, linked, terms || undefined);
  const { locks: locked, stray } = locksOf(run);
  // Seats held beside the closed ones' campers, who alone are seated again (ELECT-4.13).
  const locks = locked.concat(
    heldOf(run).map(({ seat, time, offering }) => ({
      camperId: seat.camperId,
      timeId: time.key,
      activityId: offering.activityId
    }))
  );
  return {
    input: inputOf(run, linked, choices, { locks, stray }),
    unmatched,
    stray
  };
}

/**
 * What the engine is asked of a run's linked choices as it stands (linkedGiven): its input, with
 * only the seats someone locked as locks, never those held for Assign (ELECT-4.13). The camp's words
 * change only what is said of a choice, never which time it is for, so none are asked for.
 */
export function linkedQuestion(run) {
  const linked = linkedOf(run);
  return inputOf(run, linked, choicesOf(run, linked).choices, locksOf(run));
}

export function inputOf(run, linked, choices, { locks, stray }) {
  const offerings = [];
  run.times.forEach((t) => {
    (t.offeringIds || []).forEach((id) => {
      const o = run.offeringById.get(id);
      if (!o) return;
      offerings.push({
        timeId: t.key,
        activityId: o.activityId,
        offeringId: o.id,
        key: o.activityId,
        name: o.name,
        seats: o.noLimit ? null : o.seats == null ? null : Number(o.seats),
        noLimit: !!o.noLimit,
        minimum: o.minimum == null ? null : Number(o.minimum)
      });
    });
  });
  return {
    campers: run.campers.map((c) => ({ id: c.id })),
    times: run.times.map((t) => ({
      id: t.key,
      date: t.day,
      blockOrder: t.blockOrder,
      divisionOrder: t.divisionOrder
    })),
    offerings,
    choices,
    // A lock that no longer fits still holds its camper's day and block: the engine gets no time
    // there, so nothing it places can trip over or replace the locked seat (ADR 0016).
    attendance: attendanceOf(run, stray),
    locks,
    linkedChoices: linked.linkedChoices,
    linkedChoiceTimes: linked.linkedChoiceTimes
  };
}

/** The times each camper is given to the engine: those they take, less those a stray lock holds. */
function attendanceOf(run, stray) {
  const held = new Set();
  stray.forEach((seat) => {
    const camper = run.camperById.get(seat.camperId);
    const time = camper ? run.timeOf(camper, seat.day, seat.blockId) : null;
    if (time) held.add(`${seat.camperId}|${time.key}`);
  });
  const attendance = {};
  run.campers.forEach((camper) => {
    attendance[camper.id] = run
      .timesOf(camper)
      .map((t) => t.key)
      .filter((key) => !held.has(`${camper.id}|${key}`));
  });
  return attendance;
}

/**
 * The draft's seats in something closed in the run's week (ELECT-4.13), locked or not, by hand or
 * not: their campers show as not placed until Assign seats them again. Nothing is saved by asking.
 */
export function closedSeatsOf(run) {
  return ((run.view && run.view.seats) || []).filter((seat) =>
    run.closedOfferings.has(seat.offeringId)
  );
}

/**
 * While anything is seated in something closed, Assign moves only those campers: every other seat
 * the run holds that still fits goes to the engine as a lock, so nobody else moves. Without a
 * closed seat this is empty, and Assign is as it always was.
 */
export function heldOf(run) {
  if (!closedSeatsOf(run).length) return [];
  const held = [];
  ((run.view && run.view.seats) || []).forEach((seat) => {
    if (seat.locked || run.closedOfferings.has(seat.offeringId)) return;
    const camper = run.camperById.get(seat.camperId);
    const time = camper ? run.timeOf(camper, seat.day, seat.blockId) : null;
    const offering = run.offeringById.get(seat.offeringId);
    if (time && offering && (time.offeringIds || []).includes(offering.id)) {
      held.push({ seat, time, offering });
    }
  });
  return held;
}

/** Locked seats: those at a time the camper still takes, in something offered then; the rest. */
export function locksOf(run) {
  const locks = [];
  const stray = [];
  ((run.view && run.view.seats) || []).forEach((seat) => {
    // A seat in something closed is no lock, locked or not: its camper is seated again (ELECT-4.13).
    if (!seat.locked || run.closedOfferings.has(seat.offeringId)) return;
    const camper = run.camperById.get(seat.camperId);
    const time = camper ? run.timeOf(camper, seat.day, seat.blockId) : null;
    const offering = run.offeringById.get(seat.offeringId);
    if (time && offering && (time.offeringIds || []).includes(offering.id)) {
      locks.push({
        camperId: seat.camperId,
        timeId: time.key,
        activityId: offering.activityId
      });
    } else {
      stray.push(seat);
    }
  });
  return { locks, stray };
}

/**
 * What Assign seats sends (ElectiveSeatSaves.AssignRequest): every seat the engine placed that is
 * not a lock (locks stay as they are), and what did not run, with how many it had and needed.
 */
export function assignRequest(run, result) {
  const seats = [];
  result.seats.forEach((s) => {
    if (s.locked) return;
    const time = run.timeByKey.get(s.timeId);
    const offering = run.offeringByActivity.get(s.activityId);
    if (!time || !offering) return;
    seats.push({
      camperId: s.camperId,
      day: time.day,
      blockId: time.blockId,
      offeringId: offering.id,
      linkedChoiceId: linkedIdOf(s.linkedChoiceId)
    });
  });
  // The seats held beside the closed ones' campers are sent as they are, so Assign deletes none.
  heldOf(run).forEach(({ seat }) => {
    seats.push({
      camperId: seat.camperId,
      day: seat.day,
      blockId: seat.blockId,
      offeringId: seat.offeringId,
      linkedChoiceId: seat.linkedChoiceId || null
    });
  });
  const dropped = result.dropped.map((f) => ({
    t: f.timeId,
    a: f.activityId,
    h: f.enrolled,
    m: f.minimum
  }));
  return {
    runId: run.view.run.id,
    revision: run.view.revision,
    seats,
    dropped,
    // What was closed when the seats were read: the save refuses if that has changed (ELECT-4.13).
    closedOfferingIds: [...run.closedOfferings].sort()
  };
}

/**
 * Who Assign moved out of something closed, from the seats before and the request it sends
 * (ELECT-4.13): one row for each camper, with where they were and where they are now (null when
 * nothing could be found for them). Worked out, not kept: it is there until the new seats are saved.
 */
export function movedOf(run, request) {
  const nowAt = new Map(
    request.seats.map((s) => [`${s.camperId}|${s.day}|${s.blockId}`, s])
  );
  return closedSeatsOf(run).map((seat) => {
    const camper = run.camperById.get(seat.camperId);
    const time = camper ? run.timeOf(camper, seat.day, seat.blockId) : null;
    const to =
      nowAt.get(`${seat.camperId}|${seat.day}|${seat.blockId}`) || null;
    return {
      camperId: seat.camperId,
      timeKey: time ? time.key : null,
      from: {
        offeringId: seat.offeringId,
        day: seat.day,
        blockId: seat.blockId
      },
      to: to
        ? { offeringId: to.offeringId, day: to.day, blockId: to.blockId }
        : null,
      was: seat.locked ? "locked" : seat.byHand ? "hand" : "assigned"
    };
  });
}

/**
 * Assign seats, worked out at once, as the connector (connect/electives.js) does it: the run read,
 * the engine run on it and what is saved. The screen takes the same steps, waiting for the engine
 * (place.js).
 */
export function planSeats(view, terms) {
  const run = readRun(view);
  return assignRequest(run, assignSeats(engineInput(run, terms).input));
}
