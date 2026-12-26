/**
 * Areas of camp (ADR 0031 piece C; protocol GEN-4.6, CORE-6.21): a location may have an area. The
 * build prefers fewer back-to-back changes of area for a group as its last tie-break, after
 * every rule and preference it has, so a camp with no areas gets exactly the weeks it got
 * before. Each group's days of many changes are noted apart from the Why list, and never fixed.
 */
import { generateWeek, measureWeek } from "c/engine";
import { buildTerms } from "c/terms";
import { activity, at, block, camp, dateAt, group } from "./data/camp";
import { randomCamp, withHistory } from "./data/randomCamp";

const PLACES = [
  { id: "lake", fit: 10, area: "Lakefront" },
  { id: "dock", fit: 10, area: " lakefront " },
  { id: "field", fit: 10, area: "Upper fields" },
  { id: "hall", fit: 10, area: "" }
];

// The same places with no area set.
const NO_AREAS = PLACES.map((place) => ({ ...place, area: undefined }));

const GROUPS = Array.from({ length: 10 }, (_, i) => group(`g${i}`));

/**
 * Every group swims first each day; the second time block is the build's to fill (one day
 * unless told: across days, "had least" decides first).
 */
function swimThenOpen(places, cells = [], days = 1) {
  return camp({
    mode: "fillOpen",
    groups: GROUPS,
    blocks: [block(0), block(1)],
    days,
    locations: places,
    activities: [
      activity("Swim", { atOnce: null, location: "lake" }),
      activity("Canoe", { atOnce: null, location: "dock" }),
      activity("Soccer", { atOnce: null, location: "field" })
    ],
    cells: [
      ...GROUPS.flatMap((g) =>
        Array.from({ length: days }, (_, day) => ({
          day,
          group: g.id,
          block: "b0",
          act: "Swim"
        }))
      ),
      ...cells
    ]
  });
}

const placedAt = (result, d, b) => GROUPS.map((g) => at(result, d, g.id, b));

describe("Areas of camp", () => {
  // GEN-4.6: same area, capitals and spacing aside, beats a walk when nothing else decides.
  it("a group stays in its area when nothing else decides", () => {
    const result = generateWeek(swimThenOpen(PLACES));
    expect(result.ok).toBe(true);
    expect(placedAt(result, 0, 1)).toEqual(GROUPS.map(() => "Canoe"));
  });

  // GEN-4.6: without areas the same cells are decided by the stable key alone, so the test above
  // shows the areas deciding.
  it("without areas the stable key decides those cells", () => {
    const plain = generateWeek(swimThenOpen(NO_AREAS));
    expect(placedAt(plain, 0, 1)).toContain("Soccer");
    expect(placedAt(plain, 0, 1)).toContain("Canoe");
  });

  // GEN-4.6: a multi-block session goes on the day it walks least (4.3) when nothing else
  // decides: one group, one session a week, in 12 camps (each its own tie keys); without areas,
  // the stable key puts some on the other day.
  it("a multi-block session goes where it walks least", () => {
    const hikeDays = (places) =>
      Array.from({ length: 12 }, (_, i) => {
        const result = generateWeek(
          camp({
            mode: "fillOpen",
            programId: `p${i}`,
            groups: [group("g1")],
            blocks: [block(0), block(1), block(2)],
            days: 2,
            locations: places,
            activities: [
              activity("Swim", { atOnce: null, location: "lake", max: 0 }),
              activity("Soccer", { atOnce: null, location: "field", max: 0 }),
              activity("Hike", {
                atOnce: null,
                location: "dock",
                span: 2,
                min: 1,
                max: 1
              }),
              // Fill the other day (each once a day), so never-blank needn't bend Hike's max.
              // No area: never a walk.
              activity("Song", { atOnce: null }),
              activity("Games", { atOnce: null })
            ],
            cells: [
              { day: 0, group: "g1", block: "b0", act: "Swim" },
              { day: 1, group: "g1", block: "b0", act: "Soccer" }
            ]
          })
        );
        return at(result, 0, "g1", 1) === "Hike" ? 0 : 1;
      });
    expect(hikeDays(PLACES)).toEqual(Array(12).fill(0));
    expect(hikeDays(NO_AREAS)).toContain(1);
  });

  // GEN-4.6: last, after "the one the group has had least".
  it("a walk never costs an earlier preference", () => {
    const result = generateWeek(
      swimThenOpen(
        PLACES,
        GROUPS.map((g) => ({ day: 0, group: g.id, block: "b1", act: "Canoe" })),
        2
      )
    );
    expect(placedAt(result, 1, 1)).toEqual(GROUPS.map(() => "Soccer"));
  });

  // GEN-4.6: with no area set, or every place in one area, nothing is ever a walk.
  it("a camp builds exactly the same week with no areas or one area (60 random camps)", () => {
    const changed = [];
    for (let seed = 1; seed <= 60; seed++) {
      const spec = withHistory(randomCamp(seed), seed);
      const plain = JSON.stringify(generateWeek(camp(spec)));
      for (const area of ["", "Main camp"]) {
        const zoned = generateWeek(
          camp({
            ...spec,
            locations: spec.locations.map((l) => ({ ...l, area }))
          })
        );
        if (JSON.stringify(zoned) !== plain) {
          changed.push(`${seed}:${area}`);
        }
      }
    }
    expect(changed).toEqual([]);
  });

  /** A week whose groups' days are placed as given: days[group][day] = activity per block (or { act, kind }). */
  function placedWeek(byGroup, places = PLACES, more = {}) {
    const days = Object.values(byGroup);
    const blocks = Math.max(...days.flat().map((day) => day.length));
    return generateWeek(
      camp({
        mode: "fillOpen",
        groups: Object.keys(byGroup).map((id) => group(id)),
        blocks: Array.from({ length: blocks }, (_, b) => block(b)),
        days: Math.max(...days.map((week) => week.length)),
        locations: places,
        activities: [
          activity("Swim", { atOnce: null, location: "lake", max: 0 }),
          activity("Canoe", { atOnce: null, location: "dock", max: 0 }),
          activity("Soccer", { atOnce: null, location: "field", max: 0 }),
          activity("Arts", { atOnce: null, location: "hall", max: 0 }),
          activity("Song", { atOnce: null, max: 0 })
        ],
        cells: Object.entries(byGroup).flatMap(([g, week]) =>
          week.flatMap((day, d) =>
            day
              .map((act, b) => ({
                day: d,
                group: g,
                block: `b${b}`,
                ...(typeof act === "string" ? { act } : act)
              }))
              .filter((cell) => cell.act)
          )
        ),
        ...more
      })
    );
  }
  const totals = (result) =>
    (result.walks || []).map(({ groupId, total }) => [groupId, total]);

  it("CORE-6.21: a row per group with a day of two changes or more: the most first, then the groups' order", () => {
    const back = ["Swim", "Soccer", "Swim"];
    const result = placedWeek({
      g1: [back, ["Swim", "Soccer", "Soccer"]],
      g2: [back, ["Soccer", "Swim", "Soccer"]],
      g3: [["Swim", "Soccer", "Soccer"], back],
      g4: [["Swim", "Canoe", "Canoe"], ["Swim"]]
    });
    // Monday's one change for g3 isn't noted, nor counted in its total.
    expect(totals(result)).toEqual([
      ["g2", 4],
      ["g1", 2],
      ["g3", 2]
    ]);
    expect(result.walks[0]).toEqual({
      groupId: "g2",
      name: "Bunk g2",
      total: 4,
      text: "Bunk g2: 4 changes of area. Monday: 2, Tuesday: 2.",
      days: [
        { dateValue: dateAt(0), changes: 2 },
        { dateValue: dateAt(1), changes: 2 }
      ]
    });
  });

  // Greg, 2026-12-25.
  it("CORE-6.21: a place with no area is the rest of camp, once one place has an area", () => {
    const lakeOnly = PLACES.map((place) => ({
      ...place,
      area: place.id === "lake" ? "Lakefront" : ""
    }));
    const day = ["Soccer", "Swim", "Arts"];
    expect(totals(placedWeek({ g1: [day] }, lakeOnly))).toEqual([["g1", 2]]);
    // Two places with no area are both the rest of camp.
    expect(
      placedWeek({ g1: [["Soccer", "Arts", "Soccer"]] }, lakeOnly).walks
    ).toBeUndefined();
    expect(placedWeek({ g1: [day] }, NO_AREAS).walks).toBeUndefined();
  });

  // Lake, fields and lake is two changes; then lake, lake and fields is one.
  it("CORE-6.21: an activity with no place is no change, and the one after it is counted from before it", () => {
    expect(
      totals(placedWeek({ g1: [["Swim", "Song", "Soccer", "Swim"]] }))
    ).toEqual([["g1", 2]]);
    expect(
      placedWeek({ g1: [["Swim", "Song", "Canoe", "Soccer"]] }).walks
    ).toBeUndefined();
  });

  // No schedule can save the change to a set time, so the count starts again after it.
  it.each(["fixed", "recurring"])(
    "CORE-6.21: a %s activity starts the count again, its own place aside",
    (kind) => {
      const lunch = { id: "x1", name: "Lunch", block: "b1", location: "hall" };
      const result = placedWeek(
        {
          g1: [["Swim", null, "Soccer"]],
          g2: [["Swim", null, "Soccer", "Swim", "Soccer"]]
        },
        PLACES,
        { [kind]: [lunch] }
      );
      expect(totals(result)).toEqual([["g2", 2]]);
    }
  );

  // Noted, never something to look at: no row among them, and no count moved.
  it("CORE-6.21: movement is beside what needs a look, never in it", () => {
    const day = ["Swim", "Soccer", "Swim"];
    const moved = placedWeek({ g1: [day] });
    const measured = measureWeek(moved, []);
    expect(measured.movement).toEqual([
      { key: "walks|g1", kind: "walks", ...moved.walks[0] }
    ]);
    const { movement, ...rest } = measured;
    expect(movement).toHaveLength(1);
    expect(rest).toEqual(measureWeek({ ...moved, walks: undefined }, []));
    expect(measured.look.filter((l) => l.kind === "walks")).toEqual([]);
  });

  // A camp whose location types are Areas reads "area of camp", never one word for two.
  it("CORE-6.21: a camp that calls its location types Areas (punctuation aside) reads area of camp", () => {
    const result = generateWeek({
      ...camp({
        mode: "fillOpen",
        groups: [group("g1")],
        blocks: [block(0), block(1), block(2)],
        locations: PLACES,
        activities: [
          activity("Swim", { atOnce: null, location: "lake" }),
          activity("Soccer", { atOnce: null, location: "field" })
        ],
        cells: [
          { day: 0, group: "g1", block: "b0", act: "Swim" },
          { day: 0, group: "g1", block: "b1", act: "Soccer" },
          { day: 0, group: "g1", block: "b2", act: "Swim" }
        ]
      }),
      terms: buildTerms([
        {
          term: "LocationType",
          singular: "Area.",
          plural: "Areas.",
          isCustom: true
        }
      ])
    });
    expect(result.walks.map((l) => l.text)).toEqual([
      "Bunk g1: 2 changes of area of camp. Monday: 2."
    ]);
  });

  // A camp with no areas reads exactly as before.
  it("CORE-6.21: no areas, no movement", () => {
    const result = generateWeek(swimThenOpen(NO_AREAS));
    expect(result.walks).toBeUndefined();
  });

  // Where these are isn't asked: the count starts again after one, as after a set time.
  it.each([
    ["an elective set", "E"],
    ["a special event", "S"],
    ["a trip", "T"]
  ])("CORE-6.21: %s starts the count again", (name, kind) => {
    // A placed set is told by its record id's shape (checks.js PLACED_ELECTIVE), so it has a real one's.
    const between = { act: kind === "E" ? "a0E000000000001" : "x1", kind };
    const result = placedWeek({
      g1: [["Swim", "Soccer", between, "Swim"]],
      g2: [["Swim", between, "Soccer", "Swim", "Soccer"]]
    });
    expect(totals(result)).toEqual([["g2", 2]]);
  });
});
