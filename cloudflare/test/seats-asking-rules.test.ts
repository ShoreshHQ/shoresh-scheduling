/**
 * What Assign Seats asks the core, what it then sends to be saved, and whom it says it moved
 * (`screens/seats/asking.ts`), from the rules in docs/protocol/elect.md themselves. That it is what today's
 * screen asks and sends is `seat-boards.test.ts`'s.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  linkedQuestion,
  seating,
  strayLocks,
  type AskedView,
  type Placed
} from "../../screens/seats/asking.ts";
import {
  readRun,
  type Offering,
  type Seat
} from "../../screens/seats/reading.ts";

const TUESDAY = "2027-07-06";
const WEDNESDAY = "2027-07-07";
const time = (
  key: string,
  day: string,
  offeringIds = ["archery", "drama"]
): AskedView["times"][number] => ({
  key,
  day,
  blockId: "b1",
  blockName: "Period 1",
  startTime: "12:30:00",
  blockOrder: 1,
  divisionId: "d1",
  divisionOrder: 1,
  groupIds: ["cedar"],
  offeringIds
});
const offering = (id: string, over: Partial<Offering> = {}): Offering => ({
  id,
  activityId: `${id}-activity`,
  name: id,
  seats: 2,
  noLimit: false,
  limit: 2,
  minimum: null,
  proposed: false,
  ...over
});
const seat = (
  camperId: string,
  offeringId: string,
  over: Partial<Seat> = {}
): Seat => ({
  id: `${camperId}-${offeringId}`,
  camperId,
  day: TUESDAY,
  blockId: "b1",
  offeringId,
  locked: false,
  ...over
});
const VIEW: AskedView = {
  run: { id: "r1" },
  revision: 7,
  times: [time("tue", TUESDAY), time("wed", WEDNESDAY)],
  closedOfferingIds: [],
  offerings: [offering("archery"), offering("drama")],
  linkedChoices: [],
  groups: [
    { id: "cedar", name: "Cedar", divisionId: "d1", divisionName: "Juniors" }
  ],
  campers: ["ivy", "maya"].map((id) => ({
    id,
    name: id,
    groupId: "cedar",
    choices: "[]"
  })),
  seats: [],
  dropped: []
};
/** Archery is closed that week, so no time offers it. */
const ARCHERY_CLOSED: Partial<AskedView> = {
  closedOfferingIds: ["archery"],
  times: [time("tue", TUESDAY, ["drama"]), time("wed", WEDNESDAY, ["drama"])]
};
const SAVED = { saved: "as the camp keeps them" };
const runOf = (view: Partial<AskedView>) => readRun({ ...VIEW, ...view });
const asked = (view: Partial<AskedView>) => seating(runOf(view), SAVED);
const placed = (
  camperId: string,
  timeId: string,
  activity: string,
  over: Partial<Placed["seats"][number]> = {}
): Placed["seats"][number] => ({
  camperId,
  timeId,
  activityId: `${activity}-activity`,
  locked: false,
  ...over
});
const lock = (camperId: string, timeId: string, activity: string) => ({
  camperId,
  timeId,
  activityId: `${activity}-activity`
});

describe("what the core is asked", () => {
  it("each time's electives with their seats, who takes which time, and the choices as they are kept", () => {
    const { question } = asked({
      offerings: [
        offering("archery", { minimum: 3 }),
        // No limit stands over a number of seats left there.
        offering("drama", { seats: 5, noLimit: true })
      ]
    });
    assert.deepEqual(question.campers, [{ id: "ivy" }, { id: "maya" }]);
    assert.deepEqual(
      question.times.map(({ id, date }) => [id, date]),
      [
        ["tue", TUESDAY],
        ["wed", WEDNESDAY]
      ]
    );
    assert.deepEqual(
      question.offerings.map((one) => [
        one.timeId,
        one.key,
        one.seats,
        one.noLimit,
        one.minimum
      ]),
      ["tue", "wed"].flatMap((id) => [
        [id, "archery-activity", 2, false, 3],
        [id, "drama-activity", null, true, null]
      ])
    );
    assert.deepEqual(question.attendance, {
      ivy: ["tue", "wed"],
      maya: ["tue", "wed"]
    });
    assert.deepEqual(question.locks, []);
    assert.equal(question["saved"], SAVED.saved);
  });

  it("ELECT-5.2, 5.5: a locked seat stays, and one that isn't, by hand or not, is seated again", () => {
    const { question } = asked({
      seats: [
        seat("ivy", "archery", { locked: true }),
        seat("maya", "drama", { byHand: true })
      ]
    });
    assert.deepEqual(question.locks, [lock("ivy", "tue", "archery")]);
  });

  it("a lock that no longer applies is no lock, and nobody is seated over it", () => {
    const view = {
      times: [time("tue", TUESDAY, ["drama"]), time("wed", WEDNESDAY)],
      seats: [seat("ivy", "archery", { locked: true })]
    };
    assert.deepEqual(
      strayLocks(runOf(view)).map(({ id }) => id),
      ["ivy-archery"]
    );
    const { question } = asked(view);
    assert.deepEqual(question.locks, []);
    assert.deepEqual(question.attendance, {
      ivy: ["wed"],
      maya: ["tue", "wed"]
    });
  });

  it("a lock of a camper no longer in the run, or at a time that is gone, doesn't apply", () => {
    const seats = [
      seat("gone", "archery", { locked: true }),
      seat("ivy", "drama", { locked: true, blockId: "b9" })
    ];
    const run = runOf({ seats });
    assert.deepEqual(strayLocks(run), seats);
    assert.deepEqual(asked({ seats }).question.attendance, {
      ivy: ["tue", "wed"],
      maya: ["tue", "wed"]
    });
  });

  it("ELECT-4.13: with one closed, every other seat stays, and its own campers are seated again, a lock there or not", () => {
    const view = {
      ...ARCHERY_CLOSED,
      seats: [
        seat("ivy", "archery", { locked: true }),
        seat("maya", "drama"),
        seat("ivy", "drama", { day: WEDNESDAY })
      ]
    };
    assert.deepEqual(asked(view).question.locks, [
      lock("maya", "tue", "drama"),
      lock("ivy", "wed", "drama")
    ]);
    // A lock in something closed is no lock, so it isn't one that no longer applies either.
    assert.deepEqual(strayLocks(runOf(view)), []);
  });

  it("what became of the linked choices is asked of the seats as they are, only those locked staying", () => {
    const question = linkedQuestion(
      runOf({
        ...ARCHERY_CLOSED,
        seats: [
          seat("ivy", "archery"),
          seat("maya", "drama"),
          seat("maya", "drama", { day: WEDNESDAY, locked: true })
        ]
      }),
      SAVED
    );
    assert.deepEqual(question.locks, [lock("maya", "wed", "drama")]);
  });
});

describe("what is sent to be saved", () => {
  it("every seat but the locks, which stay as they are, and what didn't run", () => {
    const { request } = asked({}).answered({
      seats: [
        placed("ivy", "tue", "archery", { locked: true }),
        placed("maya", "tue", "drama"),
        placed("ivy", "wed", "drama", { linkedChoiceId: "k1|d1" })
      ],
      dropped: [
        {
          timeId: "wed",
          activityId: "archery-activity",
          enrolled: 1,
          minimum: 3
        }
      ]
    });
    assert.deepEqual(request, {
      runId: "r1",
      revision: 7,
      seats: [
        {
          camperId: "maya",
          day: TUESDAY,
          blockId: "b1",
          offeringId: "drama",
          linkedChoiceId: null
        },
        {
          camperId: "ivy",
          day: WEDNESDAY,
          blockId: "b1",
          offeringId: "drama",
          // The core's own name for it is by division.
          linkedChoiceId: "k1"
        }
      ],
      dropped: [{ t: "wed", a: "archery-activity", h: 1, m: 3 }],
      closedOfferingIds: []
    });
  });

  it("a seat of no linked choice is sent with none, however the core says so", () => {
    for (const linkedChoiceId of [undefined, null, ""]) {
      const { request } = seating(runOf({}), SAVED).answered({
        seats: [
          {
            camperId: "ivy",
            timeId: "tue",
            activityId: "drama-activity",
            locked: false,
            ...(linkedChoiceId !== undefined && { linkedChoiceId })
          }
        ],
        dropped: []
      });
      assert.equal(request.seats[0]?.linkedChoiceId, null);
    }
  });

  it("ELECT-4.13: the seats that stay beside a closed one are sent as they were, and what was closed with them", () => {
    const { request, moved } = asked({
      ...ARCHERY_CLOSED,
      closedOfferingIds: ["pottery", "archery", "swim"],
      seats: [
        seat("ivy", "archery"),
        seat("maya", "drama", { linkedChoiceId: "k1" })
      ]
    }).answered({
      seats: [
        placed("ivy", "tue", "drama"),
        placed("maya", "tue", "drama", { locked: true })
      ],
      dropped: []
    });
    assert.deepEqual(
      request.seats.map((one) => [
        one.camperId,
        one.offeringId,
        one.linkedChoiceId
      ]),
      [
        ["ivy", "drama", null],
        ["maya", "drama", "k1"]
      ]
    );
    assert.deepEqual(request.closedOfferingIds, ["archery", "pottery", "swim"]);
    assert.deepEqual(
      moved.map(({ camperId }) => camperId),
      ["ivy"]
    );
  });
});

describe("ELECT-4.13: whom Assign moved out of something closed", () => {
  const from = { offeringId: "archery", day: TUESDAY, blockId: "b1" };
  const none: Placed = { seats: [], dropped: [] };

  it("where each was and is now", () => {
    const { moved } = asked({
      ...ARCHERY_CLOSED,
      seats: [seat("ivy", "archery"), seat("maya", "drama")]
    }).answered({ seats: [placed("ivy", "tue", "drama")], dropped: [] });
    assert.deepEqual(moved, [
      {
        camperId: "ivy",
        timeKey: "tue",
        from,
        to: { ...from, offeringId: "drama" },
        was: "assigned"
      }
    ]);
  });

  it("nowhere, when nothing was found for them; and how each had their seat", () => {
    const { moved } = asked({
      ...ARCHERY_CLOSED,
      seats: [
        seat("ivy", "archery", { locked: true, byHand: true }),
        seat("maya", "archery", { byHand: true })
      ]
    }).answered(none);
    assert.deepEqual(
      moved.map(({ camperId, to, was }) => [camperId, to, was]),
      [
        ["ivy", null, "locked"],
        ["maya", null, "hand"]
      ]
    );
  });

  it("nobody, with nothing closed", () => {
    const { moved } = asked({ seats: [seat("ivy", "archery")] }).answered(none);
    assert.deepEqual(moved, []);
  });
});
