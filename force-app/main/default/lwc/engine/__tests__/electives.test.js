/**
 * Elective sets in the engine (repo ADR 0018 slice E5; desktop engine/electiveOccupancy.js and
 * buildSchedule.js registerOverlayOccupancy): a placed set is kept like a lock (never filled over,
 * moved or counted as placed), and takes up the places of its confirmed, open offerings, so the
 * generator puts nothing else there that would not fit and the check dots what doesn't.
 */
import { checkGeneratedWeek, generateWeek, readElectivePlaces } from "c/engine";
import { nsRecord } from "test-support/namespace";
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

describe("c-engine: elective sets", () => {
  it("reads a set's places from its confirmed offerings, 0 seats too", () => {
    const places = readElectivePlaces(
      OFFERINGS,
      nsRecord([
        { Id: "archery", Location__c: "range" },
        { Id: "pottery", Location__c: "studio" },
        { Id: "drama", Location__c: "stage" }
      ])
    );
    expect([...places.keys()]).toEqual([SET]);
    expect(places.get(SET).map((p) => p.locationId)).toEqual([
      "range",
      "stage"
    ]);
    expect(readElectivePlaces(undefined, undefined).size).toBe(0);
  });

  // ELECT-4.13: an offering whose activity or place is closed takes no room; the same cases as
  // core/engine/src/check_inputs.rs elect_4_13_a_closed_activity_or_place_takes_no_room.
  it("leaves out an offering whose activity or place is closed", () => {
    const activities = nsRecord([
      { Id: "archery", Location__c: "range" },
      { Id: "pottery", Location__c: "studio" }
    ]);
    const offerings = nsRecord([
      { Id: "o1", ElectiveSet__c: SET, Activity__c: "archery" },
      { Id: "o2", ElectiveSet__c: SET, Activity__c: "pottery" }
    ]);
    const placesWith = (closed) =>
      (
        readElectivePlaces(offerings, activities, undefined, closed).get(SET) ||
        []
      ).map((p) => p.locationId);
    expect(placesWith([])).toEqual(["range", "studio"]);
    expect(placesWith(["archery"])).toEqual(["studio"]);
    expect(placesWith(["range"])).toEqual(["studio"]);
    expect(placesWith(["archery", "studio"])).toEqual([]);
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

  // ELECT-4.13: the week builds with the closed elective's room free (the shared rulebook holds this
  // week, the first this test builds: an engine that ignores a closed activity builds another).
  it("builds as if a closed elective were not offered: its place is free for another bunk", () => {
    const ropes = [
      activity("archery", { location: "range", min: 0, max: 5 }),
      activity("ropes", { location: "range", min: 1, max: 5 })
    ];
    const at = (result) => cellsOf(result.days)[0].g2[0];
    // Archery closed that week: its offering takes no room at the Range.
    expect(
      at(
        generateWeek(
          input({
            activities: ropes,
            weekExceptions: [
              { Id: "we2", Week__c: "week1", Activity__c: "archery" }
            ]
          })
        )
      )
    ).toEqual(expect.objectContaining({ id: "ropes" }));
  });

  // ELECT-4.13: and open, Chugim (g1) holds the Range with Archery, so g2 can't have Ropes then.
  it("builds with an open elective holding its place, so another bunk can't have it then", () => {
    const ropes = [
      activity("archery", { location: "range", min: 0, max: 5 }),
      activity("ropes", { location: "range", min: 1, max: 5 })
    ];
    expect(
      cellsOf(generateWeek(input({ activities: ropes })).days)[0].g2[0]
    ).not.toEqual(expect.objectContaining({ id: "ropes" }));
  });

  // ELECT-4.13
  it("takes no room at a place for an elective closed that week, by its activity or its place", () => {
    const withRopes = (more = {}) =>
      input({
        activities: [
          ...spec.activities,
          activity("ropes", { location: "range", min: 0, max: 5 })
        ],
        cells: [
          ...spec.cells,
          { day: 0, group: "g2", block: "b1", act: "ropes" }
        ],
        ...more
      });
    const dotOf = (week) =>
      week.checked.flags.get(`${week.days[0].dateValue}|g2|b1`);
    // Archery is offered and open: Chugim (g1) has the Range then, so Ropes there is one too many.
    expect(dotOf(checkGeneratedWeek(withRopes()))).toBe(
      "More groups at Range than fit"
    );
    // Archery closed that week: its offering takes no room at the Range.
    expect(
      dotOf(
        checkGeneratedWeek(
          withRopes({
            weekExceptions: [
              { Id: "we1", Week__c: "week1", Activity__c: "archery" }
            ]
          })
        )
      )
    ).toBeUndefined();
  });

  // ELECT-4.13
  it("takes no room at a closed place, whatever is placed there by hand", () => {
    const week = checkGeneratedWeek(
      input({
        activities: [
          ...spec.activities,
          activity("ropes", { location: "range", min: 0, max: 5 })
        ],
        cells: [
          ...spec.cells,
          { day: 0, group: "g2", block: "b1", act: "ropes" }
        ],
        weekExceptions: [{ Id: "we3", Week__c: "week1", Location__c: "range" }]
      })
    );
    expect(week.checked.flags.get(`${week.days[0].dateValue}|g2|b1`)).not.toBe(
      "More groups at Range than fit"
    );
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

// Greg, 2026-12-11: only the campers who chose an elective are at its place, so the bunks taking
// it together are one group there, however many they are.
describe("c-engine: an elective is one group at its place for each division taking it", () => {
  /**
   * A day of one block at a Range: Chugim (Archery there) for some bunks, Archery alone to place.
   * divisions: { name: [bunks] } ("none" holds each bunk in No division); more: spec overrides.
   */
  function chugim({ divisions, inSet, fit, who, offerings, ...more }) {
    const bunks = Object.entries(divisions).flatMap(([division, ids]) =>
      ids.map((id) => ({
        id,
        name: `Bunk ${id}`,
        division: division === "none" ? `only ${id}` : division,
        availability: "AllDay"
      }))
    );
    const result = camp({
      groups: bunks,
      days: 1,
      blocks: [block(1)],
      locations: [{ id: "range", name: "Range", fit }],
      activities: [
        activity("archery", { location: "range", eligible: who || [] })
      ],
      cells: inSet.map((group) => ({
        day: 0,
        group,
        block: "b1",
        act: SET,
        kind: "E",
        length: 1
      })),
      ...more
    });
    const isNone = (division) => division.startsWith("only ");
    result.days[0].items.forEach((item) => {
      if (item.kind === "E") {
        item.name = "Chugim";
      }
    });
    // As the season's activities are read: with who can do each.
    const activities = result.activities.map((a) => ({
      ...a,
      ...nsRecord({
        Eligibilities__r: result.eligibilities.filter((row) =>
          Object.values(row).includes(a.Id)
        )
      })
    }));
    return {
      ...result,
      activities,
      electiveOfferings: offerings || OFFERINGS,
      programs: [
        {
          divisions: [...new Set(bunks.map((b) => b.division))].map((id) => ({
            division: nsRecord({ Id: id, NoDivision__c: isNone(id) }),
            groups: bunks
              .filter((b) => b.division === id)
              .map((b) => ({ Id: b.id }))
          }))
        }
      ]
    };
  }
  const archeryAt = (given, bunk) => cellsOf(generateWeek(given).days)[0][bunk];
  const overlapping = (given) =>
    checkGeneratedWeek(given).checked.overlapping.map((o) => o.text);
  const FULL = /^Chugim · \w+ · Period 2: More groups at Range than fit$/;

  // GEN-2.2
  it("one division's bunks in a set leave the rest of the place to others when building", () => {
    const build = {
      divisions: { juniors: ["g1", "g2", "g3", "g4"] },
      inSet: ["g1", "g2", "g3"],
      fit: 2
    };
    const built = generateWeek(chugim(build));
    expect(cellsOf(built.days)[0].g4[0]).toMatchObject({ id: "archery" });
    expect(built.flags).toEqual([]);
    // With room for one group, Juniors' Archery is that group: Bunk 4's cell stays Open.
    expect(archeryAt(chugim({ ...build, fit: 1 }), "g4")[0]).toBeNull();
  });

  // GEN-2.2
  it("each division taking the set is a group of its own", () => {
    const two = {
      divisions: { juniors: ["g1", "g2"], seniors: ["g3", "g4"] },
      inSet: ["g1", "g2", "g3"],
      fit: 2
    };
    expect(archeryAt(chugim(two), "g4")[0]).toBeNull();
    expect(archeryAt(chugim({ ...two, fit: 3 }), "g4")[0]).toMatchObject({
      id: "archery"
    });
  });

  // GEN-2.2, ELECT-4.10
  it("bunks in No division take it together, as one group", () => {
    const none = { divisions: { none: ["g1", "g2"] }, inSet: ["g1", "g2"] };
    expect(overlapping(chugim({ ...none, fit: 1 }))).toEqual([]);
  });

  // GEN-2.2
  it("a division the elective isn't open to puts no one there", () => {
    const apart = {
      divisions: { juniors: ["g1"], seniors: ["g2"] },
      inSet: ["g1", "g2"],
      fit: 1
    };
    expect(overlapping(chugim({ ...apart, who: ["juniors"] }))).toEqual([]);
    expect(overlapping(chugim({ ...apart, who: ["g1"] }))).toEqual([]);
    expect(overlapping(chugim(apart))).toHaveLength(1);
  });

  // GEN-2.2
  it("two electives of one set at one place are two groups", () => {
    const both = {
      divisions: { juniors: ["g1", "g2"] },
      inSet: ["g1", "g2"],
      activities: [
        activity("archery", { location: "range" }),
        activity("pottery", { location: "range" })
      ],
      offerings: nsRecord([
        { Id: "o1", ElectiveSet__c: SET, Activity__c: "archery" },
        { Id: "o2", ElectiveSet__c: SET, Activity__c: "pottery" }
      ])
    };
    expect(overlapping(chugim({ ...both, fit: 2 }))).toEqual([]);
    expect(overlapping(chugim({ ...both, fit: 1 }))).toEqual([
      expect.stringMatching(FULL)
    ]);
  });

  // GEN-9.12, CORE-6.1
  it("a place electives alone overfill is listed, once, and never dotted", () => {
    const over = chugim({
      divisions: { juniors: ["g1", "g2"], seniors: ["g3", "g4"] },
      inSet: ["g1", "g2", "g3", "g4"],
      fit: 1
    });
    const { checked } = checkGeneratedWeek(over);
    expect(checked.overlapping).toEqual([
      expect.objectContaining({
        groupId: "g1",
        blockId: "b1",
        text: expect.stringMatching(FULL)
      })
    ]);
    expect(checked.flags.size).toBe(0);
    expect(generateWeek(over).flags).toEqual([]);
  });

  // GEN-9.12
  it("beside an activity the dot says it, and it isn't listed twice", () => {
    const over = chugim({
      divisions: { juniors: ["g1", "g2"] },
      inSet: ["g1"],
      fit: 1
    });
    // Bunk 2 at Archery, by hand.
    over.days[0].items.push({ kind: "A", id: "archery", name: "archery" });
    over.days[0].rows[1] = String(over.days[0].items.length);
    const { checked } = checkGeneratedWeek(over);
    expect(checked.overlapping.map((o) => o.groupId)).toEqual(["g2"]);
  });

  // GEN-9.12
  it("a fixed activity and an elective over a place are listed by the elective set", () => {
    const over = chugim({
      divisions: { juniors: ["g1", "g2"] },
      inSet: ["g1"],
      fit: 1,
      fixed: [
        {
          id: "flag",
          name: "Flagpole",
          block: "b1",
          location: "range",
          groups: ["g2"]
        }
      ]
    });
    expect(overlapping(over)).toEqual([expect.stringMatching(FULL)]);
  });

  // GEN-9.12, ELECT-5.15
  it("fixed activities alone over a place are listed while an elective set is on anywhere", () => {
    const flag = (id, bunk) => ({
      id,
      name: "Flagpole",
      block: "b1",
      location: "field",
      groups: [bunk]
    });
    const over = (inSet) =>
      chugim({
        divisions: { juniors: ["g1", "g2", "g3"] },
        inSet,
        fit: 1,
        locations: [
          { id: "range", name: "Range", fit: 1 },
          { id: "field", name: "Field", fit: 1 }
        ],
        fixed: [flag("f1", "g1"), flag("f2", "g2")]
      });
    expect(overlapping(over(["g3"]))).toEqual([
      expect.stringMatching(
        /^Flagpole · \w+ · Period 2: More groups at Field than fit$/
      )
    ]);
    // With no elective set on then, Finalize doesn't look there.
    expect(overlapping(over([]))).toEqual([]);
  });

  // GEN-9.12
  it("is named by an elective set that has someone there, in its bunk's cell", () => {
    const { checked } = checkGeneratedWeek(
      chugim({
        // Archery is for Seniors, so Bunk 1's Chugim (first on the grid) puts no one there.
        divisions: { juniors: ["g1"], seniors: ["g2"] },
        inSet: ["g1", "g2"],
        who: ["seniors"],
        fit: 1,
        fixed: [
          {
            id: "flag",
            name: "Flagpole",
            block: "b1",
            location: "range",
            groups: ["g3"]
          }
        ],
        groups: ["g1", "g2", "g3"].map((id) => ({
          id,
          name: `Bunk ${id}`,
          division: id === "g2" ? "seniors" : "juniors",
          availability: "AllDay"
        }))
      })
    );
    expect(checked.overlapping.map((o) => o.groupId)).toEqual(["g2"]);
  });

  // GEN-9.12: Finalize counts an activity wherever it is still placed.
  it("an activity off this week but left on the grid still counts at its place", () => {
    const left = chugim({
      divisions: { juniors: ["g1", "g2"] },
      inSet: ["g1"],
      fit: 1,
      offerings: nsRecord([
        { Id: "o1", ElectiveSet__c: SET, Activity__c: "archery" }
      ]),
      activities: [
        activity("archery", { location: "range" }),
        activity("slings", { location: "range" })
      ]
    });
    left.days[0].items.push({ kind: "A", id: "slings", name: "Slings" });
    left.days[0].rows[1] = String(left.days[0].items.length);
    left.weekExceptions = nsRecord([
      { Id: "x1", Week__c: left.weekId, Activity__c: "slings" }
    ]);
    expect(overlapping(left)).toEqual([
      expect.stringMatching(
        /^Bunk g2 · \w+ · Period 2: .*More groups at Range than fit$/
      )
    ]);
  });

  // GEN-2.10: the Range fits one, and Bunk 1's locked Slings is there, off this week or not.
  it("an activity off this week in a locked cell keeps its place when building", () => {
    const kept = (locked, mode) => {
      const given = chugim({
        divisions: { juniors: ["g1", "g2"] },
        inSet: [],
        fit: 1,
        offerings: [],
        activities: [
          activity("archery", { location: "range" }),
          activity("slings", { location: "range" })
        ]
      });
      const [day] = given.days;
      day.items.push({ kind: "A", id: "slings", name: "Slings" });
      day.rows[0] = String(day.items.length);
      given.weekExceptions = nsRecord([
        { Id: "x1", Week__c: given.weekId, Activity__c: "slings" }
      ]);
      given.mode = mode || "full";
      given.locks = locked
        ? [{ date: day.dateValue, groupId: "g1", blockId: "b1" }]
        : [];
      const built = generateWeek(given);
      const [cells] = cellsOf(built.days);
      const shown = checkGeneratedWeek({ ...given, days: built.days });
      expect([...shown.checked.flags]).toEqual([]);
      return [cells.g1[0], cells.g2[0]];
    };
    const slings = expect.objectContaining({ id: "slings" });
    expect(kept(true)).toEqual([slings, null]);
    // "Fill the open cells" keeps it unlocked too.
    expect(kept(false, "fillOpen")).toEqual([slings, null]);
    // A full build clears it, and the Range is free again.
    expect(kept(false)).toContainEqual(
      expect.objectContaining({ id: "archery" })
    );
  });

  // GEN-9.12: Finalize counts no place none of the week's own groups are at.
  it("a place only another program overfills is not listed", () => {
    const given = chugim({
      divisions: { juniors: ["g1"], seniors: ["g2"] },
      inSet: ["g1"],
      who: ["seniors"],
      fit: 1
    });
    const [day] = given.days;
    const [{ startTime, endTime }] = day.blocks;
    const stripWho = (a) => ({ ...a, ...nsRecord({ Eligibilities__r: [] }) });
    const others = (who) => ({
      ...given,
      activities: given.activities.map((a) => (who ? a : stripWho(a))),
      otherPrograms: [
        {
          date: day.dateValue,
          startTime,
          endTime,
          locationId: "range",
          activityId: null,
          groups: 2,
          names: ["Teen swim"]
        }
      ]
    });
    expect(overlapping(others(true))).toEqual([]);
    expect(overlapping(others(false))).toHaveLength(1);
  });

  describe("on a special day", () => {
    // Juniors (Main) and Teens, another program, both in Chugim in the special day's Block 1.
    function onSpecialDay({ whole, fit, programs, ...over }) {
      const given = chugim({
        divisions: { juniors: ["g1"], teens: ["t1"] },
        inSet: [],
        fit,
        groups: [
          {
            id: "g1",
            name: "Bunk 1",
            division: "juniors",
            availability: "AllDay"
          }
        ]
      });
      const block1 = {
        id: "s1",
        name: "Block 1",
        startTime: "09:00",
        endTime: "10:00"
      };
      const planOf = (groups, rows) => ({
        dateValue: given.days[0].dateValue,
        problem: null,
        blocks: [block1],
        groups: groups.map((id) => ({ id, name: id })),
        items: [
          { kind: "E", id: SET, name: "Chugim" },
          { kind: "A", id: "archery", name: "Archery" },
          { kind: "F", id: "teenflag", name: "Teen flag" }
        ],
        rows
      });
      return {
        ...given,
        programs: programs || given.programs,
        replacedDates: [given.days[0].dateValue],
        specials: {
          days: [
            {
              dateValue: given.days[0].dateValue,
              name: "Maccabiah Day",
              plan: planOf(["g1"], ["1"]),
              whole: whole ? planOf(...whole) : null
            }
          ]
        },
        ...over
      };
    }
    const OVER = /^Chugim · \w+ · Block 1: More groups at Range than fit$/;
    const both = [
      ["g1", "t1"],
      ["1", "1"]
    ];

    // GEN-9.12, ELECT-5.15
    it("lists a place two programs' elective sets overfill", () => {
      const { checked } = checkGeneratedWeek(
        onSpecialDay({ whole: both, fit: 1 })
      );
      expect(checked.overlapping).toEqual([
        expect.objectContaining({
          groupId: "g1",
          blockId: "s1",
          text: expect.stringMatching(OVER)
        })
      ]);
      // SPECIAL-6.2: nothing else there is checked or counted, and nothing is dotted.
      expect(checked.flags.size).toBe(0);
      expect(checked.cells.total).toBe(0);
    });

    // GEN-9.12
    it("lists nothing where everyone fits", () => {
      expect(overlapping(onSpecialDay({ whole: both, fit: 2 }))).toEqual([]);
      expect(overlapping(onSpecialDay({ fit: 1 }))).toEqual([]);
    });

    // GEN-9.12
    it("counts the activities and every program's fixed activities there too", () => {
      const withRow = (row) => [
        ["g1", "t1"],
        ["1", row]
      ];
      expect(
        overlapping(onSpecialDay({ whole: withRow("2"), fit: 1 }))
      ).toEqual([expect.stringMatching(OVER)]);
      const teens = nsRecord([
        {
          fixedActivities: [{ Id: "teenflag", Location__c: "range" }],
          divisions: []
        }
      ]);
      expect(
        overlapping(
          onSpecialDay({ whole: withRow("3"), fit: 1, programs: teens })
        )
      ).toEqual([expect.stringMatching(OVER)]);
    });

    // GEN-9.12
    it("counts a bunk deleted since on its own", () => {
      const deleted = [
        ["g1", "gone"],
        ["1", "1"]
      ];
      expect(overlapping(onSpecialDay({ whole: deleted, fit: 1 }))).toEqual([
        expect.stringMatching(OVER)
      ]);
    });

    // ELECT-5.13: a special day replaces every program's day, so Teens' regular use isn't there.
    it("doesn't count other programs' regular use of the day as well", () => {
      const regular = (given) => ({
        ...given,
        otherPrograms: [
          {
            date: given.days[0].dateValue,
            startTime: "09:00",
            endTime: "10:00",
            locationId: "range",
            activityId: null,
            groups: 1,
            names: ["Archery"]
          }
        ]
      });
      expect(
        overlapping(regular(onSpecialDay({ whole: both, fit: 2 })))
      ).toEqual([]);
      expect(
        overlapping(regular(onSpecialDay({ whole: both, fit: 1 })))
      ).toEqual([expect.stringMatching(OVER)]);
    });

    it("lists nothing for a special day that can't be read, has no schedule, or isn't the week's", () => {
      const given = onSpecialDay({ whole: both, fit: 1 });
      const [special] = given.specials.days;
      const having = (change) =>
        overlapping({
          ...given,
          specials: { days: [{ ...special, ...change }] }
        });
      expect(having({ whole: null, plan: { problem: "damaged" } })).toEqual([]);
      expect(
        having({
          whole: null,
          plan: { problem: null, blocks: [], groups: [], items: [], rows: [] }
        })
      ).toEqual([]);
      expect(having({ dateValue: "2020-01-01" })).toEqual([]);
    });
  });

  // GEN-9.11: who is at the place for "same division only" hasn't changed.
  it("a bunk of another division in the set still keeps a one-division activity away", () => {
    const strict = {
      divisions: { juniors: ["g1", "g2"], seniors: ["g3"] },
      inSet: ["g1", "g3"],
      fit: 5,
      // Archery is for Juniors, so Seniors' Chugim puts no group there; Seniors are in the set.
      who: ["juniors"],
      activities: [
        activity("archery", {
          location: "range",
          sameDivision: true,
          eligible: ["juniors"]
        })
      ]
    };
    expect(archeryAt(chugim(strict), "g2")[0]).toBeNull();
    expect(
      archeryAt(chugim({ ...strict, inSet: ["g1"] }), "g2")[0]
    ).toMatchObject({ id: "archery" });
  });

  // GEN-9.8
  it("gives the same week whatever order the groups and offerings are read in", () => {
    const given = chugim({
      divisions: { juniors: ["g1", "g2"], seniors: ["g3", "g4"] },
      inSet: ["g1", "g2", "g3"],
      fit: 3
    });
    const [program] = given.programs;
    const turned = {
      ...given,
      electiveOfferings: [...given.electiveOfferings].reverse(),
      groups: [...given.groups].reverse(),
      programs: [{ divisions: [...program.divisions].reverse() }]
    };
    expect(JSON.stringify(generateWeek(turned).days)).toBe(
      JSON.stringify(generateWeek(given).days)
    );
  });
});
