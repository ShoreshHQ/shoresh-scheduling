/**
 * Elective sets in the engine (repo ADR 0018 slice E5; desktop engine/electiveOccupancy.js and
 * buildSchedule.js registerOverlayOccupancy): a placed set is kept like a lock (never filled over,
 * moved or counted as placed), and takes up the places of its confirmed, open offerings, so the
 * generator puts nothing else there that would not fit and the check dots what doesn't.
 */
import {
  checkGeneratedWeek,
  generateWeek,
  readElectivePlaces
} from "c/shoreshEngine";
import { nsRecord } from "shoresh-jest/namespace";
import { activity, block, camp, cellsOf } from "./data/camp";

const SET = "a0X000000000001AAA";

// Chugim offers Archery (at the Range, which fits one bunk) and Drama (0 seats: not closed, Greg
// 2026-10-26, so it takes up the Stage); Pottery is only proposed, so it doesn't take its place.
const OFFERINGS = nsRecord([
  { Id: "o1", ElectiveSet__c: SET, Activity__c: "archery", Proposed__c: false },
  { Id: "o2", ElectiveSet__c: SET, Activity__c: "pottery", Proposed__c: true },
  {
    Id: "o3",
    ElectiveSet__c: SET,
    Activity__c: "drama",
    Seats__c: 0,
    NoSeatLimit__c: false,
    Proposed__c: false
  }
]);

const spec = {
  groups: [{ id: "g1" }, { id: "g2" }].map((g) => ({
    id: g.id,
    name: `Bunk ${g.id}`,
    division: "div1",
    availability: "AllDay"
  })),
  days: 1,
  blocks: [block(1), block(2)],
  locations: [
    { id: "range", name: "Range", fit: 1 },
    { id: "studio", name: "Studio", fit: 1 },
    { id: "stage", name: "Stage", fit: 1 }
  ],
  activities: [
    activity("archery", { location: "range", min: 0, max: 5 }),
    activity("pottery", { location: "studio", min: 0, max: 5 }),
    activity("drama", { location: "stage", min: 0, max: 5 })
  ],
  // Chugim for Bunk g1 in Period 2.
  cells: [{ day: 0, group: "g1", block: "b1", act: SET, kind: "E", length: 1 }]
};

function input(over = {}) {
  const result = camp({ ...spec, ...over });
  result.days.forEach((day) =>
    day.items.forEach((item) => {
      if (item.kind === "E") {
        item.name = "Chugim";
      }
    })
  );
  return { ...result, electiveOfferings: OFFERINGS };
}

describe("c-shoresh-engine: elective sets", () => {
  it("reads a set's places from its confirmed offerings, 0 seats too, each place once", () => {
    const places = readElectivePlaces(
      [
        ...OFFERINGS,
        ...nsRecord([{ ElectiveSet__c: SET, Activity__c: "archery" }])
      ],
      nsRecord([
        { Id: "archery", Location__c: "range" },
        { Id: "pottery", Location__c: "studio" },
        { Id: "drama", Location__c: "stage" }
      ])
    );
    expect([...places]).toEqual([[SET, ["range", "stage"]]]);
    expect(readElectivePlaces(undefined, undefined).size).toBe(0);
  });

  it("keeps a placed set where it is, and builds around it", () => {
    const result = generateWeek(input());
    expect(result.ok).toBe(true);
    const day = cellsOf(result.days)[0];
    expect(day.g1[0]).toEqual({ kind: "E", id: SET, head: true });
  });

  // GEN-2.2
  it("knows the set has the place: no bunk is sent there, and the cell says it is full", () => {
    // Archery alone, at the Range that fits one bunk: g2's Period 2 could get it only by bending
    // the place's limit, since Chugim (g1) has the Range then, so it stays Open (care plan step 7).
    const result = generateWeek(
      input({
        activities: [activity("archery", { location: "range", min: 0, max: 5 })]
      })
    );
    expect(result.ok).toBe(true);
    expect(result.flags.some((f) => f.bends.includes("placeCapacity"))).toBe(
      false
    );
    expect(
      result.openCells.find((c) => c.groupId === "g2" && c.blockId === "b1")
        .reason
    ).toMatch(/is taken then$/);
    const free = generateWeek({
      ...input({
        activities: [activity("archery", { location: "range", min: 0, max: 5 })]
      }),
      electiveOfferings: []
    });
    const freeFlag = free.flags.find(
      (f) => f.groupId === "g2" && f.blockId === "b1"
    );
    expect((freeFlag && freeFlag.bends) || []).not.toContain("placeCapacity");
  });

  it("dots an activity at the set's place, never the set, and leaves the set out of placed", () => {
    const week = checkGeneratedWeek(
      input({
        cells: [
          ...spec.cells,
          { day: 0, group: "g2", block: "b1", act: "archery" }
        ]
      })
    );
    const dotted = week.checked.flags;
    expect(dotted.get(`${week.days[0].dateValue}|g2|b1`)).toBe(
      "More groups at Range than fit"
    );
    expect(dotted.has(`${week.days[0].dateValue}|g1|b1`)).toBe(false);
    // 2 bunks × 2 blocks = 4 cells, less the set's one; Archery is the one filled.
    expect(week.checked.cells).toEqual({ filled: 1, total: 3 });
  });

  // GEN-9.11
  it("dots a one-division activity beside another division's bunk in the set at one of its places", () => {
    // The Range fits two, so only the same-division rule can dot Archery here. Chugim (g1,
    // Juniors) has the Range then; g3 (Seniors) at Archery, one division at a time, shares it.
    const week = checkGeneratedWeek(
      input({
        groups: [
          ...spec.groups,
          {
            id: "g3",
            name: "Bunk g3",
            division: "div2",
            availability: "AllDay"
          }
        ],
        locations: [
          { id: "range", name: "Range", fit: 2 },
          { id: "studio", name: "Studio", fit: 1 },
          { id: "stage", name: "Stage", fit: 1 }
        ],
        activities: [
          activity("archery", { location: "range", sameDivision: true }),
          activity("pottery", { location: "studio" }),
          activity("drama", { location: "stage" })
        ],
        cells: [
          ...spec.cells,
          { day: 0, group: "g3", block: "b1", act: "archery" }
        ]
      })
    );
    const dotted = week.checked.flags;
    const date = week.days[0].dateValue;
    expect(dotted.get(`${date}|g3|b1`)).toBe(
      "Shares Range with another division"
    );
    // The set itself never carries the dot.
    expect(dotted.has(`${date}|g1|b1`)).toBe(false);
    // The same bunk of the set's own division beside it is no clash.
    const same = checkGeneratedWeek(
      input({
        locations: [
          { id: "range", name: "Range", fit: 2 },
          { id: "studio", name: "Studio", fit: 1 },
          { id: "stage", name: "Stage", fit: 1 }
        ],
        activities: [
          activity("archery", { location: "range", sameDivision: true }),
          activity("pottery", { location: "studio" }),
          activity("drama", { location: "stage" })
        ],
        cells: [
          ...spec.cells,
          { day: 0, group: "g2", block: "b1", act: "archery" }
        ]
      })
    );
    expect(same.checked.flags.size).toBe(0);
  });

  it("counts nothing at a place when there are no offerings", () => {
    const week = checkGeneratedWeek({
      ...input({
        cells: [
          ...spec.cells,
          { day: 0, group: "g2", block: "b1", act: "archery" }
        ]
      }),
      electiveOfferings: []
    });
    expect(week.checked.flags.size).toBe(0);
  });
});
