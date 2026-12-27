// Which time each choice is for (choiceTimes.js), from the seats screen's working (electives slice E7; repo ADR 0018 choices 28 to 37).

import { buildTerms } from "c/terms";
import { rankWords } from "../board";
import { awayWords } from "../chosenWords";
import { choicesOf, rankAt, timeOfChoice } from "../choiceTimes";
import { readRun } from "../reading";
import { MONDAY, TUESDAY, runView } from "./data/run";

describe("choices", () => {
  it("matches a choice for a day and period to that time, by the period's name or number", () => {
    const run = readRun(runView());
    const camper = run.camperById.get("c1");
    expect(timeOfChoice(run, camper, { d: "Tuesday", p: "Period 1" })).toEqual({
      timeKey: `${TUESDAY}|b1|d1`
    });
    expect(timeOfChoice(run, camper, { d: "Tue", p: "1" })).toEqual({
      timeKey: `${TUESDAY}|b1|d1`
    });
    expect(timeOfChoice(run, camper, { d: "Monday", p: "12:30" })).toEqual({
      timeKey: `${MONDAY}|b1|d1`
    });
    // For the whole week: no day or period.
    expect(timeOfChoice(run, camper, {})).toEqual({ timeKey: null });
  });

  it("uses a choice for a time this schedule doesn't have for the whole week, and says so", () => {
    const run = readRun(runView());
    const camper = run.camperById.get("c1");
    const said = (choice) => {
      const { timeKey, away } = timeOfChoice(run, camper, choice);
      return [timeKey, awayWords({ choice, away }, buildTerms([]))];
    };
    expect(said({ d: "Friday", p: "Period 9" })).toEqual([
      null,
      "No session at Friday Period 9 on this schedule."
    ]);
    expect(said({ d: "Friday" })).toEqual([
      null,
      "Day or time block missing: Friday (no time block)."
    ]);
    expect(said({ p: "2" })).toEqual([
      null,
      "Day or time block missing: (no day) 2."
    ]);
  });

  it("never makes choices in no order into ranks: each is one of their choices", () => {
    const run = readRun(runView());
    const { choices } = choicesOf(run);
    const bea = choices.filter((c) => c.camperId === "c4");
    expect(bea.map((c) => [c.key, c.rank, c.rankKind])).toEqual([
      ["a2", 1, "unordered-set"],
      ["a3", 1, "unordered-set"]
    ]);
    expect(rankWords(rankAt(choices, "c4", `${MONDAY}|b1|d1`, "a3"))).toBe(
      "One of their choices"
    );
    expect(rankWords(rankAt(choices, "c1", `${MONDAY}|b1|d1`, "a1"))).toBe("");
    expect(rankWords(rankAt(choices, "c1", `${MONDAY}|b1|d1`, "a2"))).toBe(
      "2nd"
    );
    expect(rankWords(rankAt(choices, "c1", `${MONDAY}|b1|d1`, "a3"))).toBe(
      "Not chosen"
    );
  });

  it("prefers a choice for the time itself over one for the week", () => {
    const choices = [
      {
        camperId: "c1",
        key: "a1",
        timeId: null,
        rank: 1,
        rankKind: "ordered-fallback"
      },
      {
        camperId: "c1",
        key: "a1",
        timeId: "T2",
        rank: 3,
        rankKind: "cell-choice"
      }
    ];
    expect(rankAt(choices, "c1", "T2", "a1").rank).toBe(3);
    expect(rankAt(choices, "c1", "T1", "a1").rank).toBe(1);
  });
});
