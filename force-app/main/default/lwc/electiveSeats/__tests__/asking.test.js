// What the engine is asked of a run, and what is saved (asking.js), from the seats screen's working (electives slice E7; repo ADR 0018 choices 28 to 37).

import { assignSeats } from "c/electiveEngine";
import { buildTerms } from "c/terms";
import {
  assignRequest,
  closedSeatsOf,
  engineInput,
  heldOf,
  locksOf,
  movedOf
} from "../asking";
import { buildBoard, needsLook, problemSections } from "../board";
import { readRun } from "../reading";
import { MONDAY, TUESDAY, assignedView, runView, seat } from "./data/run";

const t = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true },
  { term: "Seats", singular: "Seats", plural: "Seats", isCustom: false }
]);
describe("the engine's input, and what Assign seats sends", () => {
  it("offers each time its confirmed offerings, keyed by activity; a set with no linked choices sends none", () => {
    const { input } = engineInput(readRun(runView()), t);
    expect(input.campers.map((c) => c.id)).toEqual(["c1", "c2", "c3", "c4"]);
    expect(input.times.map((x) => x.id)).toEqual([
      `${MONDAY}|b1|d1`,
      `${TUESDAY}|b1|d1`
    ]);
    const monday = input.offerings.filter(
      (o) => o.timeId === `${MONDAY}|b1|d1`
    );
    expect(monday.map((o) => [o.key, o.seats, o.noLimit, o.minimum])).toEqual([
      ["a1", 2, false, null],
      ["a2", null, true, null],
      ["a3", 10, false, 3]
    ]);
    expect(input.linkedChoices).toEqual([]);
    expect(input.linkedChoiceTimes).toEqual([]);
    expect(input.attendance.c4).toEqual([
      `${MONDAY}|b1|d1`,
      `${TUESDAY}|b1|d1`
    ]);
  });

  it("passes the locks that still fit, and keeps the others aside", () => {
    const run = readRun(
      assignedView({
        seats: [
          seat("x2", "c2", MONDAY, "o1", { locked: true }),
          // Ceramics is not confirmed: this lock no longer fits.
          seat("x9", "c3", TUESDAY, "o4", { locked: true }),
          // A time the schedule no longer has.
          seat("x8", "c1", "2027-07-09", "o2", { locked: true })
        ]
      })
    );
    const { locks, stray } = locksOf(run);
    expect(locks).toEqual([
      { camperId: "c2", timeId: `${MONDAY}|b1|d1`, activityId: "a1" }
    ]);
    expect(stray.map((s) => s.id)).toEqual(["x9", "x8"]);
  });

  it("never places a camper over a lock that no longer fits, so Assign is not refused", () => {
    const run = readRun(
      assignedView({
        // Ceramics is not confirmed, but c3 still takes Tuesday: the lock still holds it.
        seats: [seat("x9", "c3", TUESDAY, "o4", { locked: true })]
      })
    );
    const { input, stray } = engineInput(run, t);
    expect(stray.map((s) => s.id)).toEqual(["x9"]);
    expect(input.attendance.c3).toEqual([`${MONDAY}|b1|d1`]);
    const result = assignSeats(input);
    expect(result.ok).toBe(true);
    const request = assignRequest(run, result);
    // Nothing sent at the locked seat's camper, day and block (the server refuses a changed lock).
    expect(
      request.seats.filter((s) => s.camperId === "c3" && s.day === TUESDAY)
    ).toEqual([]);
    expect(
      request.seats.filter((s) => s.camperId === "c3" && s.day === MONDAY)
    ).toHaveLength(1);
  });

  it("sends the engine's seats except the locks, and what did not run", () => {
    const run = readRun(runView());
    const { input } = engineInput(run, t);
    const result = assignSeats(input);
    expect(result.ok).toBe(true);
    const request = assignRequest(run, result);
    expect(request.runId).toBe("r1");
    expect(request.revision).toBe(1);
    // Archery holds 2: three asked for it first each day.
    const archeryMonday = request.seats.filter(
      (s) => s.day === MONDAY && s.offeringId === "o1"
    );
    expect(archeryMonday).toHaveLength(2);
    expect(request.seats).toHaveLength(8);
    request.seats.forEach((s) => expect(s.blockId).toBe("b1"));
    // Pottery needs 3 and nobody is left for it: it did not run.
    expect(request.dropped).toEqual(
      expect.arrayContaining([expect.objectContaining({ a: "a3", m: 3 })])
    );
  });

  it("gives the same seats for the same run, whatever order its records came in", () => {
    const first = readRun(runView());
    const shuffled = readRun(
      runView({
        campers: [...runView().campers].reverse(),
        offerings: [...runView().offerings].reverse()
      })
    );
    const a = assignRequest(first, assignSeats(engineInput(first, t).input));
    const b = assignRequest(
      shuffled,
      assignSeats(engineInput(shuffled, t).input)
    );
    const key = (s) => `${s.camperId}|${s.day}|${s.offeringId}`;
    expect(b.seats.map(key).sort()).toEqual(a.seats.map(key).sort());
  });

  it("breaks a tie by record id alone: campers alike in all else get seats by their ids, whatever their names or order", () => {
    const alike = (id, name) => ({
      id,
      name,
      groupId: "g1",
      choices: JSON.stringify([
        { n: "Archery", a: "a1", r: 1, k: "ranked" },
        { n: "Drama", a: "a2", r: 2, k: "ranked" }
      ])
    });
    const seatsFor = (campers) => {
      const run = readRun(runView({ campers }));
      return assignRequest(run, assignSeats(engineInput(run, t).input))
        .seats.filter((s) => s.offeringId === "o1")
        .map((s) => `${s.camperId}|${s.day}`)
        .sort();
    };
    const named = seatsFor([
      alike("c1", "Ana"),
      alike("c2", "Ben"),
      alike("c3", "Cal")
    ]);
    // The same ids under other names, listed in another order: the same ids get Archery.
    expect(
      seatsFor([alike("c3", "Ana"), alike("c1", "Cal"), alike("c2", "Ben")])
    ).toEqual(named);
    expect(named.length).toBeGreaterThan(0);
  });

  // ELECT-4.1
  it("places an offering with blank or 0 seats as no limit, and says so", () => {
    const run = readRun(
      runView({
        offerings: runView().offerings.map((o) => ({
          ...o,
          seats: o.id === "o3" ? null : o.id === "o1" ? 0 : o.seats
        }))
      })
    );
    const result = assignSeats(engineInput(run, t).input);
    expect(result.ok).toBe(true);
    const board = buildBoard(run, t);
    const section = problemSections(board, t).find((s) => s.key === "noSeats");
    expect(section.head).toBe("2 need their seats chosen");
    expect(section.rows.map((r) => [r.text, r.aside])).toEqual([
      ["Archery", 'Choose how many seats "Archery" has'],
      ["Pottery", 'Choose how many seats "Pottery" has']
    ]);
    expect(needsLook(board)).toBe(true);
  });

  it("places 260 campers at every time they take, within the seats", () => {
    const campers = [];
    for (let i = 1; i <= 260; i++) {
      campers.push({
        id: `c${String(i).padStart(3, "0")}`,
        name: `Synthetic Camper ${i}`,
        groupId: i % 2 ? "g1" : "g2",
        choices: JSON.stringify([
          { n: "Archery", a: "a1", r: 1, k: "ranked" },
          { n: "Pottery", a: "a3", r: 2, k: "ranked" }
        ])
      });
    }
    const run = readRun(runView({ campers }));
    const result = assignSeats(engineInput(run, t).input);
    const request = assignRequest(run, result);
    expect(request.seats).toHaveLength(520);
    ["o1", "o3"].forEach((o) => {
      [MONDAY, TUESDAY].forEach((day) => {
        const n = request.seats.filter(
          (s) => s.day === day && s.offeringId === o
        ).length;
        expect(n).toBeLessThanOrEqual(o === "o1" ? 2 : 10);
      });
    });
  });
});

// ELECT-4.13: Archery is closed that week, so it is in no time's offerings and the view names it.
describe("a closed elective", () => {
  const closedView = (more = {}) => {
    const base = runView();
    return assignedView({
      closedOfferingIds: ["o1"],
      times: base.times.map((time) => ({
        ...time,
        offeringIds: ["o2", "o3"]
      })),
      ...more
    });
  };
  const seatsIn = (...list) => list;

  it("is no lock, locked or not, and its seats are the draft's to seat again", () => {
    const run = readRun(
      closedView({
        seats: seatsIn(
          seat("x1", "c1", MONDAY, "o1", { locked: true }),
          seat("x2", "c2", MONDAY, "o1"),
          seat("x3", "c3", MONDAY, "o2")
        )
      })
    );
    expect(closedSeatsOf(run).map((x) => x.id)).toEqual(["x1", "x2"]);
    const { locks, stray } = locksOf(run);
    expect(locks).toEqual([]);
    expect(stray).toEqual([]);
  });

  it("shows its campers as not placed, saving nothing", () => {
    const run = readRun(
      closedView({
        seats: seatsIn(seat("x2", "c2", MONDAY, "o1"))
      })
    );
    const board = buildBoard(run, t);
    expect(board.seatAt.has(`c2|${MONDAY}|b1|d1`)).toBe(false);
    expect(board.problems.unplaced.some((p) => p.camper.id === "c2")).toBe(
      true
    );
  });

  it("holds every other seat as a lock, so only those campers are seated again, and sends them as they are", () => {
    const run = readRun(
      closedView({
        seats: seatsIn(
          seat("x2", "c2", MONDAY, "o1"),
          seat("x3", "c3", MONDAY, "o2"),
          seat("x4", "c1", MONDAY, "o3", { byHand: true })
        )
      })
    );
    expect(heldOf(run).map(({ seat: held }) => held.id)).toEqual(["x3", "x4"]);
    const { input } = engineInput(run, t);
    expect(input.locks.map((l) => l.camperId).sort()).toEqual(["c1", "c3"]);
    const request = assignRequest(run, assignSeats(input));
    const held = request.seats.filter(
      (s) => s.day === MONDAY && ["c1", "c3"].includes(s.camperId)
    );
    expect(held.map((s) => [s.camperId, s.offeringId]).sort()).toEqual([
      ["c1", "o3"],
      ["c3", "o2"]
    ]);
    expect(request.seats.some((s) => s.offeringId === "o1")).toBe(false);
    const moved = movedOf(run, request);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({
      camperId: "c2",
      was: "assigned",
      from: { offeringId: "o1", day: MONDAY, blockId: "b1" }
    });
    expect(moved[0].to).not.toBeNull();
  });

  it("names a camper who could not be seated again, and says whether the seat was locked or by hand", () => {
    const run = readRun(
      closedView({
        times: runView().times.map((time) => ({
          ...time,
          offeringIds: ["o1"]
        })),
        seats: seatsIn(seat("x2", "c2", MONDAY, "o1", { locked: true }))
      })
    );
    const moved = movedOf(run, { seats: [] });
    expect(moved).toEqual([
      expect.objectContaining({ camperId: "c2", to: null, was: "locked" })
    ]);
  });

  it("changes nothing for a run with nothing closed", () => {
    const run = readRun(assignedView());
    expect(closedSeatsOf(run)).toEqual([]);
    expect(heldOf(run)).toEqual([]);
  });
});
