/**
 * The last tie-breaks (protocol GEN-8.33, 8.34; Greg, 2026-12-25): once the week is built, and only
 * where nothing else changes, a group has the same activity on back-to-back days less often, then
 * changes area of camp less often.
 */
import { generateWeek } from "c/engine";
import { activity, at, block, camp, dateAt, group } from "./data/camp";

const CAMPS = Array.from({ length: 12 }, (_, i) => `p${i}`);
const any = { atOnce: null };

/** What one group has each day, in a camp of one time block, for 12 camps with their own tie keys. */
function weeksOf(spec) {
  return CAMPS.map((programId) => {
    const days = spec.days || 4;
    const result = generateWeek(
      camp({ programId, groups: [group("g1")], ...spec, days })
    );
    const count = typeof days === "number" ? days : days.length;
    return Array.from({ length: count }, (_, d) => at(result, d, "g1", 0)).join(
      " "
    );
  });
}

const TWICE_EACH = [
  activity("Swim", { ...any, min: 2, max: 2 }),
  activity("Arts", { ...any, min: 2, max: 2 })
];

describe("The last tie-breaks", () => {
  // GEN-8.33
  it("the same activity isn't on back-to-back days when two cells can trade", () => {
    const weeks = new Set(weeksOf({ activities: TWICE_EACH }));
    expect([...weeks].sort()).toEqual([
      "Arts Swim Arts Swim",
      "Swim Arts Swim Arts"
    ]);
  });

  // GEN-8.33: Friday and the Monday after are not back-to-back.
  it("days with a weekend between them aren't back-to-back", () => {
    const days = [3, 4, 7, 8].map(dateAt);
    const weeks = weeksOf({ activities: TWICE_EACH, days });
    weeks.forEach((week) => {
      const [thu, fri, mon, tue] = week.split(" ");
      expect([thu === fri, mon === tue]).toEqual([false, false]);
    });
    expect(weeks.some((week) => /^(\w+) (\w+) \2 \1$/.test(week))).toBe(true);
  });

  // GEN-8.33: an early-week goal is never given up for it.
  it("an early-week goal keeps its days", () => {
    const [swim, arts] = TWICE_EACH;
    const early = { count: 2, day: "Tuesday" };
    const weeks = weeksOf({ activities: [{ ...swim, early }, arts] });
    expect(new Set(weeks)).toEqual(new Set(["Swim Swim Arts Arts"]));
  });

  // GEN-8.33: what the director placed stays, back-to-back or not.
  it("a hand-placed activity never moves", () => {
    const weeks = weeksOf({
      mode: "fillOpen",
      activities: TWICE_EACH,
      cells: [0, 1].map((day) => ({
        day,
        group: "g1",
        block: "b0",
        act: "Swim"
      }))
    });
    expect(new Set(weeks)).toEqual(new Set(["Swim Swim Arts Arts"]));
  });

  // GEN-8.33, CORE-6.20: Dana leads Swim, and Archery on the two days another group has it. A trade that
  // has her lead both at once is refused; with nobody leading, the same camps trade.
  it("a trade never has someone lead two activities at once", () => {
    const weeks = (leaders) =>
      weeksOf({
        mode: "fillOpen",
        groups: [group("g1"), group("g2")],
        activities: [
          { ...TWICE_EACH[0], leaders },
          TWICE_EACH[1],
          activity("Archery", { eligible: ["g2"], leaders, max: 0 })
        ],
        cells: [1, 2].map((day) => ({
          day,
          group: "g2",
          block: "b0",
          act: "Archery"
        }))
      });
    const backToBack = "Swim Arts Arts Swim";
    expect(weeks([])).not.toContain(backToBack);
    expect(weeks([{ id: "s1", name: "Dana" }])).toContain(backToBack);
  });

  // GEN-8.33: a cell left Open doesn't stop two others trading, when its reason stays true.
  it("cells trade on a day with a cell left Open", () => {
    const input = (programId) =>
      camp({
        programId,
        groups: [group("g1"), group("g2")],
        days: 4,
        activities: TWICE_EACH.map((a) => ({ ...a, eligible: ["g1"] }))
      });
    const weeks = CAMPS.map((programId) => {
      const result = generateWeek(input(programId));
      expect(result.openCells.map((c) => c.groupId)).toEqual(
        Array(4).fill("g2")
      );
      return [0, 1, 2, 3].map((d) => at(result, d, "g1", 0)).join(" ");
    });
    expect([...new Set(weeks)].sort()).toEqual([
      "Arts Swim Arts Swim",
      "Swim Arts Swim Arts"
    ]);
  });

  // GEN-8.34: high priority goes in first, a lakefront and a fields activity on Monday, so the low
  // ones leave Tuesday split too, until two cells trade.
  it("then the group changes area less often, when two cells can trade", () => {
    const once = (id, location, priority) =>
      activity(id, { ...any, location, priority, min: 1, max: 1 });
    const lake = ["Swim", "Canoe"];
    const changes = CAMPS.map((programId) => {
      const result = generateWeek(
        camp({
          programId,
          groups: [group("g1")],
          blocks: [block(0), block(1)],
          days: 2,
          locations: [
            { id: "lake", fit: 10, area: "Lakefront" },
            { id: "field", fit: 10, area: "Fields" }
          ],
          activities: [
            once("Swim", "lake", "High"),
            once("Soccer", "field", "High"),
            once("Canoe", "lake", "Low"),
            once("Tag", "field", "Low")
          ]
        })
      );
      const inLake = (d, b) => lake.includes(at(result, d, "g1", b));
      return [0, 1].filter((d) => inLake(d, 0) !== inLake(d, 1)).length;
    });
    expect(changes).toEqual(CAMPS.map(() => 0));
  });

  /**
   * Where the two disagree. One group has Swim by hand on Monday, and two cells to fill, in the
   * middle of Tuesday and of Thursday, with a Swim and a Soccer. Swim on Tuesday is on back-to-back
   * days, with no change of area all week: Tuesday's other cells are by the lake, Thursday's in the
   * fields. Swim on Thursday is not, and each of the two days changes area twice. High priority goes in
   * first, so Swim takes the first empty cell, Tuesday's, and the two cells must trade. The `leaders` lead
   * Swim, and the Archery another group, at camp on Tuesday only, has at that time.
   */
  const disagreeing = (programId, leaders = []) => {
    const byHand = [
      ["Swim", "Arts", "Drama"],
      ["Canoe", null, "Kayak"],
      ["Tag", null, "Hockey"]
    ];
    const once = (id, over) =>
      activity(id, { ...any, min: 1, max: 1, eligible: ["g1"], ...over });
    return camp({
      programId,
      mode: "fillOpen",
      groups: [group("g1"), group("g2")],
      blocks: [block(0), block(1), block(2)],
      days: [0, 1, 3].map(dateAt),
      locations: [
        { id: "lake", fit: 10, area: "Lakefront" },
        { id: "field", fit: 10, area: "Fields" }
      ],
      activities: [
        once("Swim", {
          min: 2,
          max: 2,
          location: "lake",
          leaders
        }),
        once("Soccer", { location: "field", priority: "Low" }),
        ...["Canoe", "Kayak"].map((id) => once(id, { location: "lake" })),
        ...["Tag", "Hockey"].map((id) => once(id, { location: "field" })),
        ...["Arts", "Drama"].map((id) => once(id)),
        once("Archery", { eligible: ["g2"], leaders }),
        ...["Games", "Chess"].map((id) => once(id, { eligible: ["g2"] }))
      ],
      cells: [
        ...byHand.flatMap((acts, day) =>
          acts
            .map((act, b) => ({ day, group: "g1", block: `b${b}`, act }))
            .filter(({ act }) => act)
        ),
        ...["Games", "Archery", "Chess"].map((act, b) => ({
          day: 1,
          group: "g2",
          block: `b${b}`,
          act
        }))
      ],
      away: { g2: [0, 2] }
    });
  };

  // GEN-8.33 before 8.34: Swim goes on Thursday, whatever it costs in changes of area.
  it("back-to-back days come before changes of area", () => {
    const weeks = CAMPS.map((programId) => {
      const result = generateWeek(disagreeing(programId));
      return [1, 2].map((d) => at(result, d, "g1", 1)).join(" ");
    });
    expect(weeks).toEqual(CAMPS.map(() => "Soccer Swim"));
  });

  // GEN-9.1: what is said of the week is said of it as it ends. Each day's changes of area are there,
  // and Dana, who would lead two activities at once with Swim on Tuesday, isn't.
  it("the week is checked as it is after the last trade", () => {
    const dana = [{ id: "s1", name: "Dana" }];
    CAMPS.forEach((programId) => {
      const { walks = [], leading = [] } = generateWeek(
        disagreeing(programId, dana)
      );
      expect(
        walks.flatMap(({ days }) => days.map((d) => [d.dateValue, d.changes]))
      ).toEqual([
        [dateAt(1), 2],
        [dateAt(3), 2]
      ]);
      expect(leading).toEqual([]);
    });
  });

  // GEN-8.33: the hall takes one group at a time and the middle time block overlaps the other two, so a day
  // holds three sessions, and a cell beside each is Open: its group is busy then. High priority goes
  // in first, Swim on Monday and Tuesday. With the two-block Trip, which nothing has room for, only
  // the search of each day shows the day is full, as its groups' activities stand: they stay on their
  // days, back-to-back or not. Without it, counting the day's cells shows it, whatever is in them, and
  // g1's trade. (g2's don't: the search moved them to fill the day, and says so.)
  it("a day proven full as it stands keeps its activities", () => {
    const trip = activity("Trip", { ...any, span: 2, priority: "Low" });
    const inHall = (id, over) =>
      activity(id, { ...any, location: "hall", ...over });
    const swimDays = (others) =>
      CAMPS.flatMap((programId) => {
        const result = generateWeek(
          camp({
            programId,
            groups: [group("g1"), group("g2")],
            blocks: [
              block(0),
              block(1, { startTime: "08:30", endTime: "09:30" }),
              block(2, { startTime: "09:15", endTime: "10:00" })
            ],
            days: 4,
            locations: [{ id: "hall", fit: 1 }],
            activities: [
              inHall("Swim", { max: 2 }),
              inHall("Arts", { max: 2, priority: "Low" }),
              inHall("Drama", { priority: "Low" }),
              ...others
            ]
          })
        );
        expect(new Set(result.openCells.map((c) => c.why))).toEqual(
          new Set(["overlap"])
        );
        const has = (d, g) =>
          [0, 1, 2].some((b) => at(result, d, g, b) === "Swim");
        return ["g1", "g2"].map((g) =>
          [g, ...[0, 1, 2, 3].filter((d) => has(d, g))].join(" ")
        );
      });
    expect(new Set(swimDays([trip]))).toEqual(new Set(["g1 0 1", "g2 0 1"]));
    expect(swimDays([])).not.toContain("g1 0 1");
  });

  // GEN-8.34: the two days count together, also when one of them has no change of area before or after.
  // Monday's other two activities have no place. Thursday starts and ends at the lake, by hand. High priority goes in
  // first, so Swim, by the lake too, takes Monday, and Soccer, in the fields, is left Thursday's middle.
  it("a day with no change of area can still trade with one that has some", () => {
    const once = (id, over) =>
      activity(id, { ...any, min: 1, max: 1, location: "lake", ...over });
    const weeks = CAMPS.map((programId) => {
      const result = generateWeek(
        camp({
          programId,
          mode: "fillOpen",
          groups: [group("g1")],
          blocks: [block(0), block(1), block(2)],
          days: [0, 3].map(dateAt),
          locations: [
            { id: "lake", fit: 10, area: "Lakefront" },
            { id: "field", fit: 10, area: "Fields" }
          ],
          activities: [
            once("Swim"),
            once("Soccer", { location: "field", priority: "Low" }),
            ...["Canoe", "Kayak"].map((id) => once(id)),
            ...["Arts", "Drama"].map((id) => once(id, { location: null }))
          ],
          cells: [
            ["Arts", null, "Drama"],
            ["Canoe", null, "Kayak"]
          ].flatMap((acts, day) =>
            acts
              .map((act, b) => ({ day, group: "g1", block: `b${b}`, act }))
              .filter(({ act }) => act)
          )
        })
      );
      return [0, 1].map((d) => at(result, d, "g1", 1)).join(" ");
    });
    expect(weeks).toEqual(CAMPS.map(() => "Soccer Swim"));
  });
});
