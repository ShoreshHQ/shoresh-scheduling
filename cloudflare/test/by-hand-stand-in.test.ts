/** The stand-in the open week's tests change by hand (by-hand.ts) keeps to what every place does. */
import { describe, it } from "node:test";
import { byHandCases } from "../../screens/records/test/by-hand-cases.ts";
import { benchCamp } from "../local/made-up.ts";
import { HandRecords, standInUnderTest } from "./by-hand.ts";

describe("changes made by hand, in the stand-in", () => {
  for (const [name, run] of Object.entries(byHandCases)) {
    it(name, async () => {
      await run(standInUnderTest(new HandRecords(benchCamp("small"))));
    });
  }
});
