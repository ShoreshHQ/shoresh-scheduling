/**
 * One seat by hand (Apex ElectiveSeatChange). A locked seat isn't moved. A move is a hand move and locked, and may put an offering
 * over its seats, which the screen then shows; the padlock locks or unlocks a seat as it is.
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
import type { Seat } from "./elective-rows.ts";
import type { RunNow } from "./elective-run.ts";
import { refusalFromServer, type FromServer } from "./errors.ts";
import type { Here } from "./here.ts";
import {
  activityOf,
  groupOf,
  NOT_FINAL,
  notSent,
  offeredAt,
  saveRun,
  seatRow,
  sentSeats
} from "./seat-checks.ts";
import { newId } from "./setup-edit.ts";
import type { Words } from "./words.ts";

const change = record({
  runId: orNull(id),
  revision: orNull(whole(0, 1_000_000_000)),
  camperId: orNull(id),
  day: orNull(date),
  blockId: orNull(typed),
  /** The offering to move to, or else its lock. */
  offeringId: orNull(id),
  locked: orNull(yes)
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

/** "Ivy is already in Art then; nothing changed." */
const alreadyThere = (here: Here, now: RunNow, seat: Seat): FromServer =>
  refusalFromServer(
    `${nameOf(here, seat.camper)} is already in ${activityOf(now, seat.offering)} then; nothing changed.`
  );

export async function changeSeat(here: Here, sent: unknown): Promise<string> {
  const { runId, revision, camperId, day, blockId, offeringId, locked } =
    sentSeats(sent, change, LEFT_OUT);
  if (runId === null || camperId === null || day === null || blockId === null) {
    throw notSent("The change");
  }
  await saveRun(here, { runId, revision }, (now, words) => {
    groupOf(now, camperId);
    const seat = now.seats.find(
      (one) =>
        one.camper === camperId && one.date === day && one.timeBlock === blockId
    );
    if (offeringId !== null && seat?.offering !== offeringId) {
      const { group, at } = offeredAt(now, words, {
        camperId,
        day,
        blockId,
        offeringId
      });
      if (seat?.locked === true) {
        // ELECT-5.2, LOCK-4.13.
        throw refusalFromServer(
          `${nameOf(here, camperId)} · ${sayDay(now.setup, at.day)} · ${at.blockName} is locked.`
        );
      }
      const held = seat ?? {
        ...NOT_FINAL,
        id: newId(),
        run: runId,
        camper: camperId,
        group,
        date: day,
        timeBlock: blockId
      };
      // Moved by hand, it is no longer one period of a linked choice taken as a set.
      const moved = {
        ...held,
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
