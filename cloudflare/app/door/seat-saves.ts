/**
 * Assign seats, and Assign again (Apex ElectiveSeatSaves): the seats the screen's engine worked out, in
 * place of the run's unlocked ones. What is sent is never trusted: each seat is checked here, and the
 * core says whether a linked choice is whole, whether an offering has room beside the locks, and what
 * there is to write.
 */
import {
  date,
  id,
  list,
  orNull,
  record,
  typed,
  whole
} from "../../../screens/records/shape.ts";
import { sayDay } from "../../../screens/setup/day-words.ts";
import type { CampInTab } from "./camp.ts";
import { answerOf, asked } from "./elective-core.ts";
import { fingerprint, type RunNow } from "./elective-run.ts";
import { refusalFromServer, thrown } from "./errors.ts";
import type { Here } from "./here.ts";
import {
  activityOf,
  capitalized,
  groupOf,
  NOT_FINAL,
  notSent,
  offeredAt,
  saveRun,
  seatRow,
  sentSeats,
  type CheckedSeat,
  type RunEdit
} from "./seat-checks.ts";
import { countsOf, limitOf, seatedBy } from "./seat-counts.ts";
import { newId } from "./setup-edit.ts";
import type { Words } from "./words.ts";

const MANY = 100_000;
const count = orNull(whole(-MANY, MANY));
const assigned = record({
  runId: orNull(id),
  revision: orNull(whole(0, 1_000_000_000)),
  seats: orNull(
    list(
      record({
        camperId: orNull(id),
        day: orNull(date),
        blockId: orNull(typed),
        offeringId: orNull(id),
        linkedChoiceId: orNull(id)
      }),
      MANY
    )
  ),
  /** An offering that did not run at a time (t): its activity (a), had (h) and needed (m). */
  dropped: orNull(
    list(record({ t: orNull(typed), a: orNull(id), h: count, m: count }), MANY)
  )
});
type Assigned = ReturnType<typeof assigned>;
const LEFT_OUT = { runId: null, revision: null, seats: [], dropped: [] };

interface NewSeat extends CheckedSeat {
  readonly linkedChoice: string | null;
}

/** Every seat sent that isn't a lock staying as it is, each checked in turn. */
async function checked(
  camp: CampInTab,
  now: RunNow,
  words: Words,
  sent: NonNullable<Assigned["seats"]>
): Promise<NewSeat[]> {
  const keyOf = (...parts: readonly (string | null)[]): string =>
    parts.join("|");
  const locked = new Map(
    now.seats
      .filter((seat) => heldAsLock(now, seat))
      .map((seat) => [keyOf(seat.camper, seat.date, seat.timeBlock), seat])
  );
  const { added } = await answerOf<{ readonly added: readonly boolean[] }>(
    camp,
    {
      call: "seatsSeen",
      seats: sent.map(({ camperId, day, blockId }) => ({
        camper: camperId,
        day,
        blockId
      }))
    }
  );
  return sent.flatMap((seat, i) => {
    if (added[i] !== true) {
      throw refusalFromServer(
        `Two ${words.pIn("Seats")} were sent for one camper at one time. Assign again.`
      );
    }
    const held = locked.get(keyOf(seat.camperId, seat.day, seat.blockId));
    if (held === undefined) {
      const linkedChoice = seat.linkedChoiceId;
      return [{ ...offeredAt(now, words, seat), linkedChoice }];
    }
    if (held.offering !== seat.offeringId) {
      throw refusalFromServer(
        `A locked ${words.sIn("Seats")} was changed. Reload the page and assign again.`
      );
    }
    return [];
  });
}

/** A camper placed in a linked choice has it whole, at its own periods, or the seats are refused. */
async function refuseBrokenLinks(
  camp: CampInTab,
  { linkedChoices, live }: RunNow,
  words: Words,
  seats: readonly NewSeat[]
): Promise<void> {
  const reply = await asked<object>(camp, {
    call: "linkedSeats",
    linkedChoices: linkedChoices.map((one) => ({
      id: one.id,
      offering: one.offering,
      appliesTo: one.appliesTo,
      divisions: one.divisions,
      times: one.periods.map(({ weekday, timeBlock }) => ({
        weekday,
        block: timeBlock
      }))
    })),
    times: live.times,
    sent: seats.map(({ camper, offering, linkedChoice, at }) => ({
      camper,
      offering,
      linkedChoice,
      time: at.key
    }))
  });
  if ("answer" in reply) {
    return;
  }
  const { failure } = reply;
  throw failure.kind === "refused" &&
    failure.problem.says === "linkedSeatsDontMatch"
    ? refusalFromServer(
        `${capitalized(words.aIn("Seats"))} sent as part of ${words.aIn("LinkedChoice")} doesn't match it. Reload the page and assign again.`
      )
    : thrown(failure);
}

/** Refuses more campers in an offering at one time than its seats leave free beside the locks. */
async function refuseOver(
  camp: CampInTab,
  now: RunNow,
  words: Words,
  seats: readonly NewSeat[]
): Promise<void> {
  const { times } = now.live;
  const { counted } = await countsOf(camp, times, {
    added: seats.map(({ at, offering }) => ({ time: at.key, offering }))
  });
  const { at: locked } = await countsOf(camp, times, {
    seated: now.seats
      .filter((seat) => heldAsLock(now, seat))
      .map((seat) => seatedBy(seat, groupOf(now, seat.camper))),
    at: counted
  });
  for (const [i, { time, offering, count: placed }] of counted.entries()) {
    const { free } = await limitOf(
      camp,
      now.offerings.find(({ id }) => id === offering),
      locked[i]
    );
    if (free !== null && placed > free) {
      const at = times.find(({ key }) => key === time);
      throw refusalFromServer(
        `"${activityOf(now, offering)}" has more campers than ${words.pIn("Seats")} on ${sayDay(now.setup, at?.day ?? "")}, ${at?.blockName ?? ""}. Assign again.`
      );
    }
  }
}

interface Difference {
  readonly inserts: readonly {
    readonly camper: string;
    readonly group: string | null;
    readonly day: string;
    readonly timeBlock: string;
    readonly offering: string;
    readonly linkedChoice: string | null;
  }[];
  readonly updates: readonly {
    readonly id: string;
    readonly offering: string;
    readonly group: string | null;
    readonly linkedChoice: string | null;
  }[];
  readonly deletes: readonly string[];
}

/**
 * A locked seat Assign keeps as it is: not one in something closed that week, whose camper is seated
 * again (ELECT-4.13; Apex ElectiveSeatChecks.held).
 */
const heldAsLock = (
  now: RunNow,
  seat: { readonly locked: boolean; readonly offering: string }
): boolean => seat.locked && !now.closedOfferings.has(seat.offering);

/** The rows that make the run's unlocked seats these, leaving one that is the same as it is. */
async function written(
  camp: CampInTab,
  now: RunNow,
  seats: readonly NewSeat[]
): Promise<RunEdit["seats"]> {
  const { inserts, updates, deletes } = await answerOf<Difference>(camp, {
    call: "seatDifference",
    there: now.seats.map(({ date: day, ...seat }) => ({
      ...seat,
      day,
      locked: heldAsLock(now, seat)
    })),
    sent: seats.map(({ camper, group, at, offering, linkedChoice }) => ({
      camper,
      group,
      day: at.day,
      timeBlock: at.blockId,
      offering,
      linkedChoice
    }))
  });
  const byId = new Map(now.seats.map((seat) => [seat.id, seat]));
  return [
    ...deletes.map((gone) => ({ kind: "seats" as const, id: gone, row: null })),
    ...updates.flatMap((change) => {
      const seat = byId.get(change.id);
      return seat === undefined
        ? []
        : [seatRow({ ...seat, ...change, byHand: false, locked: false })];
    }),
    ...inserts.map(
      ({ camper, group, day, timeBlock, offering, linkedChoice }) =>
        seatRow({
          ...NOT_FINAL,
          id: newId(),
          run: now.run.id,
          camper,
          group,
          date: day,
          timeBlock,
          offering,
          linkedChoice,
          locked: false,
          byHand: false
        })
    )
  ];
}

/** What did not run, kept as sent when it names a time and an activity of this run. */
const droppedIn = (
  { live, offerings }: RunNow,
  dropped: NonNullable<Assigned["dropped"]>
): RunNow["run"]["dropped"] =>
  dropped.flatMap(({ t, a, h, m }) =>
    t !== null &&
    a !== null &&
    h !== null &&
    m !== null &&
    h >= 0 &&
    m >= 0 &&
    live.times.some(({ key }) => key === t) &&
    offerings.some(({ activity }) => activity === a)
      ? [{ t, a, h, m }]
      : []
  );

export async function assignSeats(here: Here, sent: unknown): Promise<string> {
  const { runId, revision, seats, dropped } = sentSeats(
    sent,
    assigned,
    LEFT_OUT
  );
  if (runId === null || seats === null) {
    throw notSent("The seats");
  }
  const { camp } = here;
  await saveRun(here, { runId, revision }, async (now, words) => {
    // A lock of a camper no longer in the run is refused before any seat sent is looked at.
    for (const seat of now.seats) {
      if (heldAsLock(now, seat)) {
        groupOf(now, seat.camper);
      }
    }
    const placed = await checked(camp, now, words, seats);
    await refuseBrokenLinks(camp, now, words, placed);
    await refuseOver(camp, now, words, placed);
    return {
      seats: await written(camp, now, placed),
      run: {
        timesFingerprint: await fingerprint(now.live),
        dropped: droppedIn(now, dropped ?? [])
      }
    };
  });
  return runId;
}
