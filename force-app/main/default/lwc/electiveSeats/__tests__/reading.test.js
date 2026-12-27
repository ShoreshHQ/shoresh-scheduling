// A run's records matched up (reading.js), from the seats screen's working (electives slice E7; repo ADR 0018 choices 28 to 37).

import { moveTargets, readRun } from "../reading";
import { MONDAY, TUESDAY, runView } from "./data/run";

describe("reading a run", () => {
  it("gives each camper their bunk's times, and one with no bunk the first division's", () => {
    const run = readRun(
      runView({
        times: [
          ...runView().times,
          {
            ...runView().times[0],
            key: `${MONDAY}|b1|d2`,
            divisionId: "d2",
            divisionOrder: 2,
            groupIds: ["g3"]
          }
        ]
      })
    );
    const aspen = run.camperById.get("c1");
    const noBunk = run.camperById.get("c4");
    expect(run.timesOf(aspen).map((x) => x.key)).toEqual([
      `${MONDAY}|b1|d1`,
      `${TUESDAY}|b1|d1`
    ]);
    // No bunk: one time per day and block, never two at once.
    expect(run.timesOf(noBunk).map((x) => x.key)).toEqual([
      `${MONDAY}|b1|d1`,
      `${TUESDAY}|b1|d1`
    ]);
    expect(run.timeOf(aspen, MONDAY, "b9")).toBeNull();
  });
});

describe("moving to another offering", () => {
  it("offers the other offerings of a time to move to", () => {
    const run = readRun(runView());
    expect(moveTargets(run, run.times[0], "o1")).toEqual([
      { value: "o2", label: "Drama" },
      { value: "o3", label: "Pottery" }
    ]);
  });
});
