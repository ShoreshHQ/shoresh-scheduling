import { buildTerms } from "c/terms";
import {
  activityCells,
  clearedDays,
  editedKeys,
  hasCellsToFill,
  openCells
} from "../week";

const terms = buildTerms([
  { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
]);

// A made-up Monday: Flagpole fixed, a two-block Hike, an elective (not set up yet), Swim.
const DAY = {
  dateValue: "2026-06-29",
  blocks: [
    { id: "b1", name: "Flag", startTime: "08:30", endTime: "09:00" },
    { id: "b2", name: "Period 1", startTime: "09:00", endTime: "10:00" },
    { id: "b3", name: "Period 2", startTime: "10:00", endTime: "11:00" },
    { id: "b4", name: "Period 3", startTime: "11:00", endTime: "12:00" }
  ],
  groups: [
    { id: "g1", name: "Bunk 1" },
    { id: "g2", name: "Bunk 2" }
  ],
  items: [
    { kind: "F", id: "f1", name: "Flagpole" },
    { kind: "A", id: "a1", name: "Hike" },
    { kind: "E", id: "", name: "Electives" },
    { kind: "A", id: "a2", name: "Swim" }
  ],
  rows: ["1,2,^,4", "1,3,4,"]
};

describe("clearedDays (Start over)", () => {
  it("clears every activity, a multi-block one whole, and keeps fixed and not-set-up items", () => {
    const [day] = clearedDays([DAY]);
    expect(day.rows).toEqual(["1,,,", "1,2,,"]);
    expect(day.items).toEqual([
      { kind: "F", id: "f1", name: "Flagpole" },
      { kind: "E", id: "", name: "Electives" }
    ]);
    // The frame is the day's own.
    expect(day.blocks).toBe(DAY.blocks);
    expect(day.groups).toBe(DAY.groups);
  });

  it("reads a damaged row as Open, as every screen reads it (engine readRow)", () => {
    const [day] = clearedDays([{ ...DAY, rows: ["^,1,^,x", "9,3,^,"] }]);
    expect(day.rows).toEqual([",1,^,", ",2,^,"]);
  });

  it("leaves a week with nothing to clear as it is", () => {
    const [day] = clearedDays([{ ...DAY, rows: ["1,,,", "1,3,,"] }]);
    expect(day.rows).toEqual(["1,,,", "1,2,,"]);
  });
});

describe("activityCells (what Start over says it clears)", () => {
  it("counts each block of an activity, never fixed or not-set-up items", () => {
    // Bunk 1: Hike (2 blocks) and Swim; Bunk 2: Swim. Flagpole and Electives aren't counted.
    expect(activityCells([DAY])).toBe(4);
    expect(activityCells(clearedDays([DAY]))).toBe(0);
    // Not counted where the bunk isn't at camp.
    expect(activityCells([DAY], (groupId) => groupId === "g2")).toBe(3);
  });
});

describe("openCells", () => {
  const atCamp = () => false;

  it("lists each Open cell where the bunk is at camp, in the camp's words", () => {
    expect(openCells([DAY], atCamp, terms)).toEqual([
      {
        dateValue: "2026-06-29",
        groupId: "g2",
        blockId: "b4",
        reason: null,
        kept: false,
        text: "Bunk 2 · Monday · Period 3"
      }
    ]);
  });

  it("says No activity fits here when the run of Open cells is shorter than every activity", () => {
    // Bunk 2's Period 3 is a one-block gap; the shortest activity takes two.
    expect(openCells([DAY], atCamp, terms, 2)[0].text).toBe(
      "Bunk 2 · Monday · Period 3: No activity fits here"
    );
    // One block fits a one-block activity: no reason (it is just not built yet).
    expect(openCells([DAY], atCamp, terms, 1)[0].reason).toBeNull();
    // A cleared day: the run is long enough, so nothing is said to fit nothing.
    const cleared = clearedDays([DAY]);
    expect(
      openCells(cleared, atCamp, terms, 2).filter((c) => c.reason)
    ).toEqual([]);
  });

  it("leaves out cells where the bunk isn't at camp", () => {
    const away = (groupId, blockId) => groupId === "g2" && blockId === "b4";
    expect(openCells([DAY], away, terms)).toEqual([]);
  });

  it("says Already busy then when the bunk holds something at an overlapping time", () => {
    const overlapping = {
      ...DAY,
      blocks: [
        ...DAY.blocks.slice(0, 3),
        { id: "b4", name: "Late", startTime: "10:30", endTime: "11:30" }
      ]
    };
    expect(openCells([overlapping], atCamp, terms)[0].text).toBe(
      "Bunk 2 · Monday · Late: Already busy then"
    );
  });

  it("a cell locked empty is neither listed nor room for an activity", () => {
    // Bunk 2's Periods 2 and 3 are Open; with Period 2 locked empty, Period 3 is a one-block
    // gap, so a two-block activity can't fit it.
    const day = { ...DAY, rows: ["1,2,^,4", "1,3,,"] };
    const locked = (dateValue, groupId, blockId) =>
      ({ "g2|b3": "1" })[`${groupId}|${blockId}`] || "";
    const open = openCells([day], atCamp, terms, 2, locked);
    expect(open.map((c) => c.blockId)).toEqual(["b4"]);
    expect(open[0].reason).toBe("No activity fits here");
    // Cleared by hand it is listed, with why, whatever the engine once said; still no room.
    const byHand = (...cell) => locked(...cell).replace("1", "2");
    const why = new Map([["2026-06-29|g2|b3", "Already busy then"]]);
    const said = openCells([day], atCamp, terms, 2, byHand, why);
    expect(said.map((c) => c.text)).toEqual([
      "Bunk 2 · Monday · Period 2: Cleared by hand",
      "Bunk 2 · Monday · Period 3: No activity fits here"
    ]);
    expect(hasCellsToFill(said)).toBe(true);
    expect(hasCellsToFill(said.slice(0, 1))).toBe(false);
    expect(openCells([day], () => true, terms, 2, byHand)).toEqual([]);
    // Without the lock, Periods 2 and 3 make room for it.
    expect(openCells([day], atCamp, terms, 2).every((c) => !c.reason)).toBe(
      true
    );
  });

  it("skips a day that could not be read", () => {
    expect(openCells([{ ...DAY, problem: "bad row" }], atCamp, terms)).toEqual(
      []
    );
  });
});

describe("editedKeys: the cells a hand edit changes lose the engine's reason", () => {
  const DAYS = [
    {
      dateValue: "2026-06-29",
      blocks: [{ id: "t1" }, { id: "t2" }, { id: "t3" }]
    }
  ];

  it("names every cell a run covers, before or after, and no other", () => {
    const keys = editedKeys(
      [
        {
          runs: [
            {
              day: "2026-06-29",
              groupId: "g1",
              firstBlockId: "t2",
              before: ["O", "O"],
              after: ["A:a1"]
            }
          ]
        }
      ],
      DAYS
    );
    expect([...keys]).toEqual(["2026-06-29|g1|t2", "2026-06-29|g1|t3"]);
  });

  it("a run on a time block the week doesn't have still names its own cell", () => {
    const keys = editedKeys(
      [{ runs: [{ day: "2026-06-29", groupId: "g2", firstBlockId: "tX" }] }],
      DAYS
    );
    expect([...keys]).toEqual(["2026-06-29|g2|tX"]);
  });
});
