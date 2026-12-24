/**
 * Makes the rulebook's made-up week cases (cases/week/synthetic.json): camps written here, never
 * a real camp's, for the paths no engine test's camp reaches, each built by today's engine
 * exactly as a week case is checked (js/weeks.js). Run by `npm run rulebook:synthetic`, then
 * `npm run rulebook:steps` and `npm run rulebook:why` for their step 1 and step 9 cases.
 */
import { generateWeek } from "c/engine";
import { engineInput, inSeason } from "../js/adapter";
import { canonical, comparedWeek } from "../js/canonical";

const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..", "cases", "week", "synthetic.json");
const FROM = "rulebook/harvest/makeSynthetic.js";

const DATES = [
  "2026-07-06",
  "2026-07-07",
  "2026-07-08",
  "2026-07-09",
  "2026-07-10"
];

function camp({
  groups,
  blocks,
  dates = DATES,
  activities,
  eligibilities = [],
  ...rest
}) {
  const blockList = Array.from({ length: blocks }, (_, b) => ({
    id: `b${b}`,
    name: `Period ${b + 1}`,
    startTime: `${String(8 + b).padStart(2, "0")}:00`,
    endTime: `${String(8 + b).padStart(2, "0")}:45`
  }));
  const groupList = Array.from({ length: groups }, (_, g) => ({
    id: `g${g + 1}`,
    name: `Bunk ${g + 1}`
  }));
  return {
    programId: "prog1",
    weekId: "week1",
    option: 1,
    mode: "full",
    days: dates.map((dateValue) => ({
      dateValue,
      blocks: blockList,
      groups: groupList,
      items: [],
      rows: groupList.map(() => Array(blocks).fill("").join(","))
    })),
    groups: groupList.map((g, i) => ({
      ...g,
      division: "div1",
      availability: "AllDay",
      sortOrder: i + 1
    })),
    timeBlocks: blockList.map((b, i) => ({
      id: b.id,
      name: b.name,
      partOfDay: "Morning",
      sortOrder: i + 1
    })),
    activities: activities.map((a, i) => ({
      location: null,
      length: 1,
      timesPerWeekMin: 0,
      timesPerWeekMax: 5,
      noWeeklyMax: false,
      groupsAtOnce: 2,
      noGroupLimit: false,
      sameDivisionOnly: false,
      priority: "Low",
      earlyWeekCount: null,
      earlyWeekByDay: null,
      sortOrder: i + 1,
      ...a
    })),
    eligibilities,
    locations: [],
    fixedActivities: [],
    recurringActivities: [],
    weekExceptions: [],
    locks: [],
    otherPrograms: [],
    ...rest
  };
}

function numberedCamp(firstDay) {
  const naming = { numbered: true };
  if (firstDay !== undefined) {
    naming.firstDay = firstDay;
  }
  return camp({
    groups: 1,
    blocks: 1,
    dates: ["2026-07-08", "2026-07-09"],
    activities: [
      {
        id: "swim",
        name: "Swim",
        timesPerWeekMin: 3,
        earlyWeekCount: 3,
        earlyWeekByDay: "Thursday"
      }
    ],
    firstDay: 3,
    dayNaming: naming
  });
}

/** Three bunks in two divisions all in a placed elective set whose offerings use Range and Stage. */
function electiveCamp() {
  const set = "a0000000000001E";
  const base = camp({
    groups: 3,
    blocks: 2,
    dates: DATES.slice(0, 1),
    activities: [
      { id: "archery", name: "Archery", location: "range", groupsAtOnce: 3 },
      { id: "drama", name: "Drama", location: "stage", groupsAtOnce: 3 }
    ]
  });
  return {
    ...base,
    mode: "fillOpen",
    days: base.days.map((day) => ({
      ...day,
      items: [
        { kind: "E", id: set, name: "Chugim" },
        { kind: "A", id: "archery", name: "Archery" }
      ],
      rows: ["1,2", "1,", "1,"]
    })),
    locations: [
      { id: "range", name: "Range", groupsThatFit: 1, sortOrder: 1 },
      { id: "stage", name: "Stage", groupsThatFit: 1, sortOrder: 2 }
    ],
    electiveOfferings: [
      { id: "o1", electiveSet: set, activity: "archery", proposed: false },
      { id: "o2", electiveSet: set, activity: "drama", proposed: false }
    ],
    programs: [
      {
        divisions: [
          {
            division: { id: "div1", noDivision: false },
            groups: [{ id: "g1" }, { id: "g3" }]
          },
          {
            division: { id: "div2", noDivision: false },
            groups: [{ id: "g2" }]
          }
        ]
      }
    ]
  };
}

/**
 * A week kept from the import (step 8's floor) that holds three of the director's own cells, each
 * where the import has another activity: Bunk 1's locked Archery, Bunk 2's locked Open cell and
 * Bunk 2's Canoe put there by hand (which locks it), an activity Bunk 2 isn't set up for. Swim and
 * Drama share the pool, so the first build, placing Swim, leaves Bunk 2 two cells emptier.
 */
function lockedImportCamp() {
  const base = camp({
    groups: 2,
    blocks: 4,
    dates: DATES.slice(0, 1),
    activities: [
      {
        id: "swim",
        name: "Swim",
        location: "pool",
        length: 2,
        timesPerWeekMin: 1,
        groupsAtOnce: 1,
        priority: "High"
      },
      { id: "canoe", name: "Canoe", groupsAtOnce: 1 },
      { id: "hike", name: "Hike", groupsAtOnce: 1 },
      {
        id: "drama",
        name: "Drama",
        location: "pool",
        length: 2,
        groupsAtOnce: 1
      },
      { id: "archery", name: "Archery", groupsAtOnce: 1 },
      { id: "music", name: "Music", groupsAtOnce: 1 }
    ],
    eligibilities: [
      { id: "e1", activity: "swim", group: "g1" },
      { id: "e2", activity: "canoe", group: "g1" },
      { id: "e3", activity: "hike", group: "g1" },
      { id: "e4", activity: "drama", group: "g2" },
      { id: "e5", activity: "music", group: "g1" }
    ]
  });
  const item = (id, name) => ({ kind: "A", id, name });
  const lock = (groupId, blockId) => ({ date: DATES[0], groupId, blockId });
  return {
    ...base,
    locations: [{ id: "pool", name: "Pool", groupsThatFit: 1, sortOrder: 1 }],
    days: base.days.map((day) => ({
      ...day,
      items: [item("archery", "Archery"), item("canoe", "Canoe")],
      rows: [",,1,", ",,,2"]
    })),
    locks: [lock("g1", "b2"), lock("g2", "b2"), lock("g2", "b3")],
    imported: base.days.map((day) => ({
      ...day,
      items: [
        item("canoe", "Canoe"),
        item("hike", "Hike"),
        item("music", "Music"),
        item("drama", "Drama"),
        item("archery", "Archery")
      ],
      rows: ["1,2,3,3", "4,^,5,5"]
    })),
    importedName: "Week 1 (imported)"
  };
}

const CASES = [
  {
    name: "a short week whose minimums the camp chose to lower (WEEK-4.2)",
    protocol: ["WEEK-4.2", "GEN-9.4"],
    camp: camp({
      groups: 2,
      blocks: 2,
      dates: DATES.slice(0, 3),
      activities: [
        { id: "swim", name: "Swim", timesPerWeekMin: 4 },
        { id: "arts", name: "Arts", timesPerWeekMin: 2 }
      ],
      shortWeek: { shrink: true, campDays: 5 }
    })
  },
  {
    name: "a season that numbers its days, its early-week goals said by day number (WEEK-1.7)",
    protocol: ["WEEK-1.7", "GEN-9.4"],
    camp: camp({
      groups: 2,
      blocks: 1,
      dates: ["2026-07-08", "2026-07-09", "2026-07-10"],
      activities: [
        {
          id: "swim",
          name: "Swim",
          timesPerWeekMin: 3,
          earlyWeekCount: 2,
          earlyWeekByDay: "Thursday",
          groupsAtOnce: 1
        },
        { id: "arts", name: "Arts", timesPerWeekMin: 3, groupsAtOnce: 1 }
      ],
      firstDay: 3,
      dayNaming: { numbered: true, firstDay: 3 }
    })
  },
  {
    name: "a season that numbers its days from a first day given as text (WEEK-1.7)",
    protocol: ["WEEK-1.7"],
    camp: numberedCamp("3")
  },
  {
    name: "a season that numbers its days with no first day: as JavaScript says it (WEEK-1.7)",
    protocol: ["WEEK-1.7"],
    camp: numberedCamp(undefined)
  },
  {
    name: "an elective set placed on the grid overfills its place, and isn't counted to fill (GEN-9.12, GEN-2.2)",
    protocol: ["GEN-9.12", "GEN-9.11", "GEN-2.2"],
    camp: electiveCamp()
  },
  {
    name: "so many Open cells that the notes kept with the week are trimmed (GEN-9.7)",
    protocol: ["GEN-9.7", "GEN-9.6"],
    camp: camp({
      groups: 80,
      blocks: 10,
      activities: [{ id: "swim", name: "Swim" }],
      eligibilities: [{ id: "e1", activity: "swim", group: "nobody" }]
    })
  },
  {
    name: "a week kept from the import holds the director's lock, locked Open cell and hand edit (GEN-8.21)",
    protocol: ["GEN-8.21", "GEN-8.22", "GEN-2.3", "GEN-2.5", "GEN-2.9"],
    camp: lockedImportCamp()
  }
];

it("makes the rulebook's made-up week cases", () => {
  const lines = CASES.map((c, i) =>
    canonical({
      id: `synthetic-${String(i + 1).padStart(3, "0")}`,
      from: [`${FROM} › ${c.name}`],
      protocol: c.protocol,
      camp: c.camp,
      week: comparedWeek(
        inSeason(c.camp, () => generateWeek(engineInput(c.camp)))
      )
    })
  );
  fs.writeFileSync(
    OUT,
    `{"from":"${FROM}","cases":[\n${lines.join(",\n")}\n]}\n`
  );
});
