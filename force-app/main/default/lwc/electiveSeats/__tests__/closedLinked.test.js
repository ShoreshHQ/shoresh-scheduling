// ELECT-4.13 with a camper's two days and with a linked choice: closing one elective takes only the
// seats in it, and a linked choice whose elective is closed closes whole. Every name is made up.
import { assignSeats } from "c/electiveEngine";
import { buildTerms } from "c/terms";
import { assignRequest, engineInput, heldOf, movedOf } from "../asking";
import { readRun } from "../reading";
import { MONDAY, TUESDAY, assignedView, runView, seat } from "./data/run";

const t = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
]);

const without = (offering) =>
  runView().times.map((time) => ({
    ...time,
    offeringIds: time.offeringIds.filter((id) => id !== offering)
  }));

describe("a camper with seats on two days, one elective closed", () => {
  it("keeps the other day's seat as it is, and seats again only the closed one", () => {
    // Maya: Archery on Monday, Drama on Tuesday. Archery is closed that week.
    const run = readRun(
      assignedView({
        closedOfferingIds: ["o1"],
        times: without("o1"),
        seats: [seat("m1", "c1", MONDAY, "o1"), seat("m2", "c1", TUESDAY, "o2")]
      })
    );
    expect(heldOf(run).map(({ seat: held }) => held.id)).toEqual(["m2"]);
    const request = assignRequest(run, assignSeats(engineInput(run, t).input));
    const tuesday = request.seats.filter(
      (s) => s.camperId === "c1" && s.day === TUESDAY
    );
    expect(tuesday).toEqual([
      expect.objectContaining({ offeringId: "o2", blockId: "b1" })
    ]);
    const monday = request.seats.filter(
      (s) => s.camperId === "c1" && s.day === MONDAY
    );
    expect(monday.every((s) => s.offeringId !== "o1")).toBe(true);
    expect(movedOf(run, request).map((m) => m.from.day)).toContain(MONDAY);
    expect(movedOf(run, request).map((m) => m.from.day)).not.toContain(TUESDAY);
  });
});

describe("a linked choice whose elective is closed", () => {
  const BOTH_DAYS = {
    id: "lc1",
    name: "Drama both days",
    offeringId: "o2",
    appliesTo: "All",
    divisionIds: [],
    periods: [
      { weekday: "Monday", blockId: "b1" },
      { weekday: "Tuesday", blockId: "b1" }
    ]
  };

  it("closes whole: both days' seats are seated again, none is kept half", () => {
    const run = readRun(
      assignedView({
        linkedChoices: [BOTH_DAYS],
        closedOfferingIds: ["o2"],
        times: without("o2"),
        seats: [
          seat("l1", "c1", MONDAY, "o2", { linkedChoiceId: "lc1" }),
          seat("l2", "c1", TUESDAY, "o2", { linkedChoiceId: "lc1" })
        ]
      })
    );
    expect(heldOf(run)).toEqual([]);
    const request = assignRequest(run, assignSeats(engineInput(run, t).input));
    expect(request.seats.some((s) => s.offeringId === "o2")).toBe(false);
    expect(
      movedOf(run, request)
        .filter((m) => m.camperId === "c1")
        .map((m) => m.from.day)
        .sort()
    ).toEqual([MONDAY, TUESDAY]);
  });
});
