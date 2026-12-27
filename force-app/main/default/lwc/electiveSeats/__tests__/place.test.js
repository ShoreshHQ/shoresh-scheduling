// Where the seat engine is asked (place.js): awaited, the same answer, and the screen's request the
// same as the connector's (planSeats), which asks the engine at once.
import { assignSeats } from "c/electiveEngine";
import { buildTerms } from "c/terms";
import { placeSeats } from "../place";
import { assignRequest, engineInput, planSeats } from "../asking";
import { readRun } from "../reading";
import { runView } from "./data/run";

describe("placeSeats", () => {
  const terms = buildTerms([]);

  it("answers as the engine does, so what is saved is what the connector saves", async () => {
    const run = readRun(runView());
    const { input } = engineInput(run, terms);
    const placed = await placeSeats(input);
    expect(placed.seats.length).toBeGreaterThan(0);
    expect(placed).toEqual(assignSeats(input));
    expect(assignRequest(run, placed)).toEqual(planSeats(runView(), terms));
  });

  it("fails as an answer that didn't come, never at once", async () => {
    let answer;
    expect(() => {
      answer = placeSeats(null);
    }).not.toThrow();
    await expect(answer).rejects.toThrow();
  });
});
