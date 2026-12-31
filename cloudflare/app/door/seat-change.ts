/**
 * One seat by hand (Apex ElectiveSeatChange). A locked seat isn't moved. A move is a hand move and locked, and may put an offering
 * over its seats, which the screen then shows; the padlock locks or unlocks a seat as it is. Undo and
 * Redo put a seat back as it was, its lock with it, or take it away again (putBack, ELECT-5.16).
 */
import {
  date,
  id,
  orNull,
  record,
  typed,
  whole,
  yes
} from "../../../screens/records/shape.ts";
import { sayDay } from "../../../screens/setup/day-words.ts";
import { weekdayOf } from "../../../screens/setup/weekdays.ts";
import type { KeptRow } from "./shared/camp.ts";
import type { ElectiveTime } from "../../../screens/seats/reading.ts";
import type { Seat } from "./shared/elective-rows.ts";
import { heldAsLock, type RunNow } from "./elective-run.ts";
import { refusalFromServer, type FromServer } from "./shared/errors.ts";
import type { Here } from "./shared/here.ts";
import {
  activityOf,
  groupOf,
  linkedDontMatch,
  NOT_FINAL,
  notSent,
  offeredAt,
  saveRun,
  seatRow,
  sentSeats,
  type CheckedSeat,
  type SentSeat
} from "./seat-checks.ts";
import { newId } from "./shared/setup-edit.ts";
import type { Words } from "./shared/words.ts";

const change = record({
  runId: orNull(id),
  revision: orNull(whole(0, 1_000_000_000)),
  camperId: orNull(id),
  day: orNull(date),
  blockId: orNull(typed),
  /** The offering to move to, or else its lock. */
  offeringId: orNull(id),
  locked: orNull(yes),
  /** The seat as it was: in no offering when the camper had none. */
  putBack: orNull(
    record({
      offeringId: orNull(id),
      locked: yes,
      byHand: yes,
      linkedChoiceId: orNull(id)
    })
  )
});
const LEFT_OUT = Object.fromEntries(
  change.fields.map((field) => [field, null])
);

const isGone = (words: Words): FromServer =>
  refusalFromServer(
    `That ${words.sIn("Seats")} is no longer there. Reload the page.`
  );

const nameOf = ({ camp }: Here, camper: string): string =>
  camp.kept("campers").find(({ id }) => id === camper)?.name ?? "";

/** A seat of the run's, not yet in an offering. */
const newSeat = ({ run }: RunNow, { camper, group, at }: CheckedSeat) => ({
  ...NOT_FINAL,
  id: newId(),
  run: run.id,
  camper,
  group,
  date: at.day,
  timeBlock: at.blockId
});

/** "Ivy is already in Art then; nothing changed." */
const alreadyThere = (here: Here, now: RunNow, seat: Seat): FromServer =>
  refusalFromServer(
    `${nameOf(here, seat.camper)} is already in ${activityOf(now, seat.offering)} then; nothing changed.`
  );

/** Whether a seat at this time can be one of its linked choice's (Apex ElectiveLinkedSeats.add). */
function fitsLinked(
  { linkedChoices }: RunNow,
  linked: string,
  offering: string,
  at: ElectiveTime
): boolean {
  const choice = linkedChoices.find((one) => one.id === linked);
  if (choice?.offering !== offering) {
    return false;
  }
  const named =
    at.divisionId !== null && choice.divisions.includes(at.divisionId);
  const applies =
    choice.appliesTo === "All" || named === (choice.appliesTo === "OnlyThese");
  return (
    applies &&
    choice.periods.some(
      ({ weekday, timeBlock }) =>
        weekday === weekdayOf(at.day) && timeBlock === at.blockId
    )
  );
}

type PutBack = NonNullable<ReturnType<typeof change>["putBack"]>;

/** The seat as it was, checked as any seat saved is where it goes to another offering. */
function putBackAs(
  now: RunNow,
  words: Words,
  seat: Seat | undefined,
  at: Pick<SentSeat, "camperId" | "day" | "blockId">,
  back: PutBack
): KeptRow {
  const { offeringId, linkedChoiceId } = back;
  if (offeringId === null) {
    if (seat === undefined) {
      throw isGone(words);
    }
    return { ...seatRow(seat), row: null };
  }
  // Only a locked seat is by hand (the padlock, below).
  const lock = { locked: back.locked, byHand: back.locked && back.byHand };
  if (seat?.offering === offeringId) {
    return seatRow({ ...seat, ...lock });
  }
  const checked = offeredAt(now, words, { ...at, offeringId });
  // Its other times may have been moved by hand since, so only this one is checked.
  if (
    linkedChoiceId !== null &&
    !fitsLinked(now, linkedChoiceId, offeringId, checked.at)
  ) {
    throw linkedDontMatch(words);
  }
  return seatRow({
    ...(seat ?? newSeat(now, checked)),
    ...lock,
    offering: offeringId,
    linkedChoice: linkedChoiceId
  });
}

export async function changeSeat(here: Here, sent: unknown): Promise<string> {
  const {
    runId,
    revision,
    camperId,
    day,
    blockId,
    offeringId,
    locked,
    putBack
  } = sentSeats(sent, change, LEFT_OUT);
  if (runId === null || camperId === null || day === null || blockId === null) {
    throw notSent("The change");
  }
  await saveRun(here, { runId, revision }, (now, words) => {
    groupOf(now, camperId);
    const seat = now.seats.find(
      (one) =>
        one.camper === camperId && one.date === day && one.timeBlock === blockId
    );
    if (putBack !== null) {
      const at = { camperId, day, blockId };
      return Promise.resolve({
        seats: [putBackAs(now, words, seat, at, putBack)]
      });
    }
    if (offeringId !== null && seat?.offering !== offeringId) {
      const checked = offeredAt(now, words, {
        camperId,
        day,
        blockId,
        offeringId
      });
      if (seat !== undefined && heldAsLock(now, seat)) {
        // ELECT-5.2, LOCK-4.13: a lock in something closed that week is no lock (ELECT-4.13).
        throw refusalFromServer(
          `Locked: ${nameOf(here, camperId)} · ${sayDay(now.setup, checked.at.day)} · ${checked.at.blockName}`
        );
      }
      // Moved by hand, it is no longer one period of a linked choice taken as a set.
      const moved = {
        ...(seat ?? newSeat(now, checked)),
        offering: offeringId,
        linkedChoice: null,
        byHand: true,
        locked: true
      };
      return Promise.resolve({ seats: [seatRow(moved)] });
    }
    if (seat === undefined) {
      throw isGone(words);
    }
    if (locked === null) {
      // Nothing was asked for, or a move to where the camper is.
      throw offeringId === null ? isGone(words) : alreadyThere(here, now, seat);
    }
    // Unlocked, a hand move is Assign's again.
    const byHand = seat.byHand && locked;
    return Promise.resolve({ seats: [seatRow({ ...seat, locked, byHand })] });
  });
  return runId;
}
