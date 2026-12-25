// Two of the file's time blocks kept as one of the camp's, or two of its groups as one: last year's
// week has that block or group once (INGEST-4.20). Kept twice, a week restored from it can't be
// generated again.
import {
  buildProposal,
  planFor,
  questionCards,
  unplacedLines
} from "./data/engine";
import { buildForAgent } from "../../generatedWeek/build";
import { csv, DAYS, existingSetup, program, terms } from "./data/samples";

const at = (h, m = 0) => h * 60 + m;
const WEEK = {
  Id: "w1",
  Name: "Week 1",
  StartDate__c: "2027-07-05",
  EndDate__c: "2027-07-09"
};

/** The real import of last year's week, every question with "keep" answered so. */
function importOf({ blocks, divisions, rows }) {
  const existing = existingSetup({
    programs: [program("p1", "Main", { blocks, divisions })],
    weeks: [WEEK]
  });
  const files = DAYS.map((day) => csv(`Camp ${day}.csv`, rows));
  const answers = {};
  let proposal = null;
  for (let turn = 0; turn < 4; turn++) {
    proposal = buildProposal({ files, existing, terms, answers });
    questionCards(proposal, terms, answers)
      .filter((card) => card.options)
      .forEach((card) => {
        const values = card.options.map((o) => o.value);
        if (values.includes("keep")) {
          answers[card.id] = "keep";
        } else if (card.id.startsWith("program|")) {
          answers[card.id] = "Main";
        }
      });
  }
  const { days } = planFor(proposal, existing, "s").versions[0];
  return { proposal, existing, days };
}

/** Its Monday, and what the review says of it. */
function imported(camp) {
  const { proposal, days } = importOf(camp);
  const { b, g, i, r } = days[0].grid;
  // Everything listed is in a cell: nothing left out keeps its place in the list.
  i.forEach((_, n) => expect(r.join().split(",")).toContain(String(n + 1)));
  return {
    blocks: b.map(([id]) => id),
    groups: g.map(([id]) => id),
    rows: r.map((row) =>
      row.split(",").map((c) => (/^\d+$/.test(c) ? i[Number(c) - 1][2] : c))
    ),
    said: unplacedLines(proposal, terms).map((l) => [l.name, l.count, l.why])
  };
}

const TAKEN = "something else is already in that cell";
const JUNIORS = ["d1", "Juniors", [["g1", "Bunk 1"]]];

describe("INGEST-4.20: two time blocks kept as one", () => {
  const blocks = [
    ["b1", "Morning", at(9), at(10)],
    ["b2", "Late morning", at(11), at(12)]
  ];
  const week = (first, second, third) =>
    imported({
      blocks,
      divisions: [JUNIORS],
      rows: [
        ["Time", "Bunk 1"],
        ["9:00-9:30", first],
        ["9:30-10:00", second],
        ["11:00-12:00", third]
      ]
    });

  it("are one, holding the first; the other is said in the review", () => {
    expect(week("Swim", "Art", "Music")).toEqual({
      blocks: ["b1", "b2"],
      groups: ["g1"],
      rows: [["Swim", "Music"]],
      said: [["Art", 5, TAKEN]]
    });
  });

  it("hold what only the second had", () => {
    expect(week("", "Art", "Music")).toMatchObject({
      blocks: ["b1", "b2"],
      rows: [["Art", "Music"]],
      said: []
    });
  });

  it("the first in the file's order stays, on a page read by activity", () => {
    // Swim's column is read first, though its 9:30 comes after Art's 9:00.
    expect(
      imported({
        blocks,
        divisions: [JUNIORS],
        rows: [
          ["Time", "Swim", "Art", "Music"],
          ["9:00-9:30", "", "Bunk 1", ""],
          ["9:30-10:00", "Bunk 1", "", ""],
          ["11:00-12:00", "", "", "Bunk 1"]
        ]
      })
    ).toMatchObject({ rows: [["Art", "Music"]], said: [["Swim", 5, TAKEN]] });
  });

  it("the same in both is no clash", () => {
    expect(week("Swim", "Swim", "Music")).toMatchObject({
      blocks: ["b1", "b2"],
      rows: [["Swim", "Music"]],
      said: []
    });
  });
});

describe("INGEST-4.20: a long activity that meets a block kept twice", () => {
  // A short Snack inside a long Trip: the file's two outer rows are both kept as Trip.
  const OPENING = ["b0", "Opening", at(8), at(9)];
  const TRIP = ["b1", "Trip", at(9), at(12)];
  const SNACK = ["b2", "Snack", at(10), at(10, 15)];
  const week = (blocks, ...rows) =>
    imported({
      blocks,
      divisions: [JUNIORS],
      rows: [["Time", "Bunk 1"], ...rows]
    });

  it("starts again after a cell that holds something else, never carrying that on", () => {
    expect(
      week(
        [OPENING, TRIP, SNACK],
        ["8:00-9:00", "Swim"],
        ["9:00-10:00", ""],
        ["10:00-10:15", "Art"],
        ["10:15-12:00", "Art"]
      )
    ).toEqual({
      blocks: ["b0", "b1", "b2"],
      groups: ["g1"],
      rows: [["Swim", "Art", "Art"]],
      said: []
    });
  });

  it("starts in the day's first cell, never carrying on from nothing", () => {
    expect(
      week(
        [TRIP, SNACK],
        ["9:00-10:00", ""],
        ["10:00-10:15", "Art"],
        ["10:15-12:00", "Art"]
      )
    ).toMatchObject({ rows: [["Art", "Art"]], said: [] });
  });

  // Both of the file's first rows are Morning; Art runs over the second and on into Midday.
  const MORNING = ["b1", "Morning", at(9), at(10)];
  const MIDDAY = ["b2", "Midday", at(10), at(11)];
  const LATE = ["b3", "Late", at(11), at(12)];

  it("keeps the part that fits, and says the cell it lost", () => {
    expect(
      week(
        [MORNING, MIDDAY],
        ["9:00-9:30", "Swim"],
        ["9:30-10:00", "Art"],
        ["10:00-11:00", "Art"]
      )
    ).toMatchObject({ rows: [["Swim", "Art"]], said: [["Art", 5, TAKEN]] });
  });

  it("is said when it is a later cell that it lost, by that cell", () => {
    const camp = {
      blocks: [
        ["b1", "Period 1", at(9), at(9, 45)],
        ["b2", "Period 2", at(9, 50), at(10, 35)]
      ],
      divisions: [
        ["d1", "Juniors", [["g3", "Bunk 3"]]],
        ["d2", "Seniors", []],
        ["d3", "Explorers", []]
      ],
      rows: [
        ["Time", "Seniors - Bunk 3", "Explorers - Bunk 3"],
        ["9:00-9:45", "", "Art"],
        ["9:50-10:35", "Swim", "Art"]
      ]
    };
    expect(imported(camp)).toMatchObject({
      rows: [["Art", "Swim"]],
      said: [["Art", 5, TAKEN]]
    });
    const [art] = unplacedLines(importOf(camp).proposal, terms);
    expect(art.whereText).toContain("Monday, Period 2");
  });

  it("keeps its later cells from what comes after it", () => {
    expect(
      imported({
        blocks: [
          ["b1", "Period 1", at(9), at(9, 45)],
          ["b2", "Period 2", at(9, 50), at(10, 35)]
        ],
        divisions: [
          ["d1", "Juniors", [["g3", "Bunk 3"]]],
          ["d2", "Seniors", []],
          ["d3", "Explorers", []]
        ],
        rows: [
          ["Time", "Seniors - Bunk 3", "Explorers - Bunk 3"],
          ["9:00-9:45", "Swim", ""],
          ["9:50-10:35", "Swim", "Art"]
        ]
      })
    ).toMatchObject({ rows: [["Swim", "^"]], said: [["Art", 5, TAKEN]] });
  });

  it("four kept as one: what lost is said once, never what stayed", () => {
    const said = (...names) =>
      week(
        [MORNING, LATE],
        ...names.map((name, i) => [`9:${i}5-9:${i + 1}5`, name]),
        ["11:00-12:00", "Music"]
      );
    expect(said("Swim", "Art", "Drama", "Art")).toMatchObject({
      rows: [["Swim", "Music"]],
      said: [
        ["Art", 5, TAKEN],
        ["Drama", 5, TAKEN]
      ]
    });
    expect(said("Swim", "Art", "Swim")).toMatchObject({
      rows: [["Swim", "Music"]],
      said: [["Art", 5, TAKEN]]
    });
  });
});

describe("INGEST-4.20: two groups kept as one", () => {
  const week = (seniors, explorers) =>
    imported({
      blocks: [
        ["b1", "Period 1", at(9), at(9, 45)],
        ["b2", "Period 2", at(9, 50), at(10, 35)]
      ],
      divisions: [
        ["d1", "Juniors", [["g3", "Bunk 3"]]],
        ["d2", "Seniors", []],
        ["d3", "Explorers", []]
      ],
      rows: [
        ["Time", "Seniors - Bunk 3", "Explorers - Bunk 3"],
        ["9:00-9:45", seniors[0], explorers[0]],
        ["9:50-10:35", seniors[1], explorers[1]]
      ]
    });

  it("are one row, each cell the first's where both have something", () => {
    expect(week(["Swim", ""], ["Art", "Music"])).toEqual({
      blocks: ["b1", "b2"],
      groups: ["g3"],
      rows: [["Swim", "Music"]],
      said: [["Art", 5, TAKEN]]
    });
  });

  it("the group the file names first stays first, on a page read by activity", () => {
    // Period 2 is read Swim (Seniors), then Art (Explorers); the file named Explorers first.
    expect(
      imported({
        blocks: [
          ["b1", "Period 1", at(9), at(9, 45)],
          ["b2", "Period 2", at(9, 50), at(10, 35)]
        ],
        divisions: [
          ["d1", "Juniors", [["g3", "Bunk 3"]]],
          ["d2", "Seniors", []],
          ["d3", "Explorers", []]
        ],
        rows: [
          ["Time", "Swim", "Art"],
          ["9:00-9:45", "Explorers - Bunk 3", ""],
          ["9:50-10:35", "Seniors - Bunk 3", "Explorers - Bunk 3"]
        ]
      })
    ).toMatchObject({ rows: [["Swim", "Art"]], said: [["Swim", 5, TAKEN]] });
  });
});

describe("INGEST-4.20: a week restored from it is generated again", () => {
  const ACTIVITIES = ["Swim", "Art", "Music", "Soccer"];
  const BLOCK_TWICE = {
    blocks: [
      ["b1", "Morning", at(9), at(10)],
      ["b2", "Late morning", at(11), at(12)]
    ],
    divisions: [JUNIORS],
    rows: [
      ["Time", "Bunk 1"],
      ["9:00-9:30", "Swim"],
      ["9:30-10:00", "Art"],
      ["11:00-12:00", "Music"]
    ]
  };
  const GROUP_TWICE = {
    blocks: [
      ["b1", "Period 1", at(9), at(9, 45)],
      ["b2", "Period 2", at(9, 50), at(10, 35)]
    ],
    divisions: [
      ["d1", "Juniors", [["g3", "Bunk 3"]]],
      ["d2", "Seniors", []],
      ["d3", "Explorers", []]
    ],
    rows: [
      ["Time", "Seniors - Bunk 3", "Explorers - Bunk 3"],
      ["9:00-9:45", "Swim", "Art"],
      ["9:50-10:35", "", "Music"]
    ]
  };

  /** The week as Restore saves it (each activity by its record), and as it is generated again. */
  function generatedAgain(camp, isLocked) {
    const { existing, days } = importOf(camp);
    const entry = existing.programs[0];
    const restored = days.map(({ date, grid }) => ({
      dateValue: date,
      blocks: grid.b.map(([id, name, startTime, endTime]) => ({
        id,
        name,
        startTime,
        endTime
      })),
      groups: grid.g.map(([id, name]) => ({ id, name })),
      items: grid.i.map(([kind, , name]) => ({ kind, id: `a-${name}`, name })),
      rows: grid.r,
      locks: grid.r.map((row) =>
        row
          .split(",")
          .map((cell) => (cell && isLocked ? "1" : ""))
          .join(",")
      )
    }));
    const built = buildForAgent({
      inputs: {
        programId: "p1",
        weekId: "w1",
        scheduleId: "s1",
        option: 1,
        revision: "r",
        days: restored,
        groups: entry.divisions.flatMap(({ division, groups }) =>
          groups.map((group) => ({ ...group, Division__c: division.Id }))
        ),
        timeBlocks: entry.timeBlocks.map((block) => ({
          ...block,
          PartOfDay__c: "Morning"
        })),
        activities: ACTIVITIES.map((name, i) => ({
          Id: `a-${name}`,
          Name: name,
          Length__c: 1,
          TimesPerWeekMin__c: 1,
          TimesPerWeekMax__c: 5,
          NoGroupLimit__c: true,
          SortOrder__c: i
        }))
      },
      setup: existing,
      labels: []
    });
    expect(built).toMatchObject({ ok: true });
    const shown = (day) =>
      day.rows.map((row) =>
        row
          .split(",")
          .map((cell) => (/^\d+$/.test(cell) ? day.items[cell - 1].name : cell))
      );
    return { was: restored.map(shown), is: built.save.days.map(shown) };
  }

  it.each([
    ["time blocks", BLOCK_TWICE],
    ["groups", GROUP_TWICE]
  ])("two %s kept as one: every locked cell stays as it was", (_, camp) => {
    const { was, is } = generatedAgain(camp, true);
    expect(is).toEqual(was);
    expect(was[0]).toEqual([["Swim", "Music"]]);
  });

  it.each([
    ["time blocks", BLOCK_TWICE],
    ["groups", GROUP_TWICE]
  ])("two %s kept as one: unlocked, nothing is in it twice", (_, camp) => {
    const { is } = generatedAgain(camp, false);
    is.forEach((day) => {
      expect(day).toHaveLength(1);
      expect(day[0]).toHaveLength(2);
    });
  });
});
