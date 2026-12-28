import { seededLines } from "../seeded";
import { buildTerms } from "c/terms";

const t = buildTerms([]);
const seed = (more) => ({
  program: "Main",
  timeBlocks: 3,
  broughtIn: [],
  notEveryDay: [],
  notEveryWeek: [],
  otherTimes: [],
  slotTaken: [],
  ...more
});

describe("a new special day's start, in words", () => {
  it("SPECIAL-2.10: another program's or no time block is said with the ones in other time blocks", () => {
    expect(
      seededLines(seed({ otherTimes: ["Flag", "Lineup"] }), "Field Day", t)
    ).toEqual([
      "Not copied, since they are in other time blocks: Flag and Lineup."
    ]);
  });
});
