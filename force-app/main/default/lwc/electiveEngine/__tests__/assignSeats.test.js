/**
 * What the port adds to the desktop engine, in Salesforce's shapes: seat limits ("No limit",
 * blank or 0 seats placed as no limit), what didn't run, and which linked choice a seat came
 * from. What a director is told about a run is the seats screen's (problemSections), tested
 * there (electiveSeats asking.test.js, board.test.js, linked.test.js).
 */
import { assignSeats, linkedSetPlan } from "c/electiveEngine";

const campers = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i}` }));
const offering = (timeId, activityId, more = {}) => ({
  timeId,
  activityId,
  key: activityId,
  name: activityId.charAt(0).toUpperCase() + activityId.slice(1),
  seats: 1,
  ...more
});

describe("seat limits", () => {
  // ELECT-4.1
  it("places an offering with blank seats as no limit", () => {
    const out = assignSeats({
      campers: campers(3),
      times: [{ id: "t1" }, { id: "t2" }],
      offerings: [
        offering("t1", "pottery", { seats: null }),
        offering("t2", "pottery", { seats: undefined }),
        offering("t1", "archery", { seats: 3 })
      ],
      choices: campers(3).map((c) => ({
        camperId: c.id,
        key: "pottery",
        rank: 1
      }))
    });
    expect(out.ok).toBe(true);
    expect(out.seats.filter((x) => x.activityId === "pottery")).toHaveLength(6);
  });

  it("keeps a camper's two locked seats at one time in the same order, whatever order they came in", () => {
    const seated = (locks) =>
      assignSeats({
        campers: campers(1),
        times: [{ id: "t1" }],
        offerings: [offering("t1", "swim"), offering("t1", "arts")],
        locks
      }).seats.map((x) => [x.camperId, x.activityId, x.locked]);
    const swim = { camperId: "c0", timeId: "t1", activityId: "swim" };
    const arts = { camperId: "c0", timeId: "t1", activityId: "arts" };
    expect(seated([swim, arts])).toEqual(seated([arts, swim]));
    expect(seated([swim, arts])).toEqual([
      ["c0", "arts", true],
      ["c0", "swim", true]
    ]);
  });

  it("seats everyone in an offering with no limit", () => {
    const out = assignSeats({
      campers: campers(40),
      times: [{ id: "t1" }],
      offerings: [offering("t1", "swim", { seats: null, noLimit: true })],
      choices: campers(40).map((c) => ({
        camperId: c.id,
        key: "swim",
        rank: 1
      }))
    });
    expect(out.ok).toBe(true);
    expect(out.seats).toHaveLength(40);
    expect(out.dropped).toEqual([]);
  });

  // ELECT-4.1
  it("places an offering with 0 seats as no limit (0 is not closed)", () => {
    const out = assignSeats({
      campers: campers(2),
      times: [{ id: "t1" }],
      offerings: [offering("t1", "ceramics", { seats: 0 })],
      choices: [{ camperId: "c0", key: "ceramics", rank: 1 }]
    });
    expect(out.seats.map((x) => [x.camperId, x.activityId])).toEqual([
      ["c0", "ceramics"],
      ["c1", "ceramics"]
    ]);
  });
});

describe("what didn't run", () => {
  it("is said by the offering that had too few, with what it had and needed; its camper moves on", () => {
    const out = assignSeats({
      campers: campers(1),
      times: [{ id: "t1" }],
      offerings: [
        offering("t1", "a1", { name: "Ropes course", seats: 5, minimum: 3 }),
        offering("t1", "a2", { name: "Drama", seats: 5 })
      ],
      choices: [{ camperId: "c0", key: "a1", rank: 1 }]
    });
    expect(out.dropped).toEqual([
      { timeId: "t1", activityId: "a1", enrolled: 1, minimum: 3 }
    ]);
    expect(out.seats[0]).toMatchObject({
      activityId: "a2",
      flags: ["NOT_REQUESTED"],
      notRequestedReason: "CHOICES_DID_NOT_RUN"
    });
  });
});

describe("linked choices", () => {
  it("say which linked choice each of its seats came from", () => {
    const out = assignSeats({
      campers: campers(1),
      times: [{ id: "t1" }, { id: "t2" }],
      offerings: [offering("t1", "pottery"), offering("t2", "pottery")],
      linkedChoices: [
        { id: "lc", key: "pottery-double", name: "Pottery (double)" }
      ],
      linkedChoiceTimes: [
        { linkedChoiceId: "lc", timeId: "t1", activityId: "pottery" },
        { linkedChoiceId: "lc", timeId: "t2", activityId: "pottery" }
      ],
      choices: [{ camperId: "c0", linkedChoiceId: "lc", rank: 1 }]
    });
    expect(out.seats).toEqual([
      {
        camperId: "c0",
        timeId: "t1",
        activityId: "pottery",
        key: "pottery-double",
        rank: 1,
        flags: [],
        linkedChoiceId: "lc"
      },
      {
        camperId: "c0",
        timeId: "t2",
        activityId: "pottery",
        key: "pottery-double",
        rank: 1,
        flags: [],
        linkedChoiceId: "lc"
      }
    ]);
  });
});

describe("a double period linked for every choice (slice E9)", () => {
  // Pottery and Archery each linked across the same two times: each takes its own seats there.
  const both = (more = {}) => ({
    campers: campers(2),
    times: [{ id: "t1" }, { id: "t2" }],
    offerings: [
      offering("t1", "pottery"),
      offering("t2", "pottery"),
      offering("t1", "archery"),
      offering("t2", "archery")
    ],
    linkedChoices: [
      { id: "lp", key: "pottery", name: "Pottery" },
      { id: "la", key: "archery", name: "Archery" }
    ],
    linkedChoiceTimes: [
      { linkedChoiceId: "lp", timeId: "t1", activityId: "pottery" },
      { linkedChoiceId: "lp", timeId: "t2", activityId: "pottery" },
      { linkedChoiceId: "la", timeId: "t1", activityId: "archery" },
      { linkedChoiceId: "la", timeId: "t2", activityId: "archery" }
    ],
    choices: [
      { camperId: "c0", linkedChoiceId: "lp", rank: 1 },
      { camperId: "c1", linkedChoiceId: "lp", rank: 1 },
      { camperId: "c1", linkedChoiceId: "la", rank: 2 }
    ],
    ...more
  });

  it("two offerings' linked choices at the same times are each placed as a set", () => {
    const out = assignSeats(both());
    const of = (camperId) =>
      out.seats
        .filter((x) => x.camperId === camperId)
        .map((x) => [x.timeId, x.activityId, x.linkedChoiceId]);
    // One Pottery seat a time: one camper has Pottery for both, the other Archery for both.
    expect(of("c0")).toEqual([
      ["t1", "pottery", "lp"],
      ["t2", "pottery", "lp"]
    ]);
    expect(of("c1")).toEqual([
      ["t1", "archery", "la"],
      ["t2", "archery", "la"]
    ]);
  });

  // ELECT-4.3
  it("two linked choices of one offering at one time: the first by name is kept as a set", () => {
    const out = assignSeats(
      both({
        offerings: [
          offering("t1", "pottery", { seats: 5 }),
          offering("t2", "pottery", { seats: 5 })
        ],
        linkedChoices: [
          { id: "lp2", key: "pottery-again", name: "Pottery again" },
          { id: "lp", key: "pottery", name: "Pottery" }
        ],
        linkedChoiceTimes: [
          { linkedChoiceId: "lp", timeId: "t1", activityId: "pottery" },
          { linkedChoiceId: "lp", timeId: "t2", activityId: "pottery" },
          { linkedChoiceId: "lp2", timeId: "t2", activityId: "pottery" },
          { linkedChoiceId: "lp2", timeId: "t1", activityId: "pottery" }
        ],
        choices: [
          { camperId: "c0", linkedChoiceId: "lp", rank: 1 },
          { camperId: "c1", linkedChoiceId: "lp2", rank: 1 }
        ]
      })
    );
    // The kept set is placed as a set; the other camper still gets a seat each period.
    expect(
      out.seats.map((x) => [x.camperId, x.timeId, x.linkedChoiceId ?? null])
    ).toEqual([
      ["c0", "t1", "lp"],
      ["c1", "t1", null],
      ["c0", "t2", "lp"],
      ["c1", "t2", null]
    ]);
  });

  // ELECT-4.3
  it("which set is kept doesn't depend on the order the linked choices arrive in", () => {
    const input = both({
      linkedChoices: [
        { id: "lp", key: "pottery", name: "Pottery" },
        { id: "lp2", key: "pottery-again", name: "Pottery again" }
      ],
      linkedChoiceTimes: [
        { linkedChoiceId: "lp2", timeId: "t1", activityId: "pottery" },
        { linkedChoiceId: "lp2", timeId: "t2", activityId: "pottery" },
        { linkedChoiceId: "lp", timeId: "t2", activityId: "pottery" },
        { linkedChoiceId: "lp", timeId: "t1", activityId: "pottery" }
      ]
    });
    const reversed = {
      ...input,
      linkedChoices: [...input.linkedChoices].reverse(),
      linkedChoiceTimes: [...input.linkedChoiceTimes].reverse()
    };
    expect(assignSeats(reversed)).toEqual(assignSeats(input));
  });
});

describe("a linked choice with a period this run can't give it", () => {
  const input = (more = {}) => ({
    campers: campers(2),
    times: [{ id: "t1" }, { id: "t2" }, { id: "t3" }],
    offerings: [
      offering("t1", "drama", { seats: 5 }),
      offering("t2", "drama", { seats: 5 }),
      offering("t2", "archery", { seats: 5 }),
      offering("t3", "archery", { seats: 5 })
    ],
    linkedChoices: [{ id: "ld", key: "drama-week", name: "Drama all week" }],
    linkedChoiceTimes: [
      { linkedChoiceId: "ld", timeId: "t1", activityId: "drama" },
      { linkedChoiceId: "ld", timeId: "t2", activityId: "drama" },
      // Not in this run, and drama not offered at t3.
      { linkedChoiceId: "ld", timeId: "t9", activityId: "drama" },
      { linkedChoiceId: "ld", timeId: "t3", activityId: "drama" }
    ],
    choices: [{ camperId: "c0", linkedChoiceId: "ld", rank: 1 }],
    ...more
  });

  // ELECT-4.2
  it("is kept whole over the periods it has", () => {
    const out = assignSeats(input());
    expect(
      out.seats
        .filter((x) => x.camperId === "c0")
        .map((x) => [x.timeId, x.activityId, x.linkedChoiceId ?? null])
    ).toEqual([
      ["t1", "drama", "ld"],
      ["t2", "drama", "ld"],
      ["t3", "archery", null]
    ]);
  });

  it("is matched to its own offering when ids are given, not just its activity", () => {
    const out = linkedSetPlan({
      linkedChoices: [{ id: "ld", key: "d", name: "Drama" }],
      linkedChoiceTimes: [
        {
          linkedChoiceId: "ld",
          timeId: "t1",
          activityId: "drama",
          offeringId: "oA"
        },
        {
          linkedChoiceId: "ld",
          timeId: "t2",
          activityId: "drama",
          offeringId: "oA"
        }
      ],
      timeIds: ["t1", "t2"],
      offerings: [
        { timeId: "t1", activityId: "drama", offeringId: "oA" },
        // Another offering of the same activity at t2: not this one.
        { timeId: "t2", activityId: "drama", offeringId: "oB" }
      ]
    });
    expect(out.sets.get("ld")).toEqual({
      members: [
        {
          linkedChoiceId: "ld",
          timeId: "t1",
          activityId: "drama",
          offeringId: "oA"
        }
      ],
      left: ["t2"]
    });
  });

  it("with none of its periods here, places nobody in it", () => {
    const out = assignSeats(
      input({
        linkedChoiceTimes: [
          { linkedChoiceId: "ld", timeId: "t8", activityId: "drama" },
          { linkedChoiceId: "ld", timeId: "t9", activityId: "drama" }
        ]
      })
    );
    expect(out.seats.some((x) => x.linkedChoiceId)).toBe(false);
  });
});

describe("empty input", () => {
  it("returns no seats and nothing dropped", () => {
    expect(assignSeats()).toEqual({ ok: true, seats: [], dropped: [] });
  });
});
