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
    name: "so many Open cells that the notes kept with the week are trimmed (GEN-9.7)",
    protocol: ["GEN-9.7", "GEN-9.6"],
    camp: camp({
      groups: 80,
      blocks: 10,
      activities: [{ id: "swim", name: "Swim" }],
      eligibilities: [{ id: "e1", activity: "swim", group: "nobody" }]
    })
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
