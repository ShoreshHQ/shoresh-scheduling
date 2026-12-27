/**
 * The week checks (protocol step 9): today's `c/engine` checkGeneratedWeek and the Rust core's
 * door `writeWhy` check the same week just as it is given, and every line, dot, count and order is
 * compared byte for byte (rulebook/differential/README.md). DIFF_CHECKS_SEEDS weeks (default 1,000;
 * DIFF_CHECKS_FROM moves the first) from checkWeeks.js. The JavaScript is the judge, known bugs
 * included; agreement is not a statement that either is right. From 1,000 weeks the run fails
 * unless the weeks reach every kind listed in checkWeeks.js MUST_REACH.
 */
import { firstDifference } from "../compare";
import {
  MUST_REACH,
  PICKED,
  jsChecks,
  jsStops,
  reached,
  rustChecks,
  weekOf
} from "../checkWeeks";
import { canonical } from "../../js/canonical";
import { instance, loadModule } from "../wasmEngine";

const fs = require("fs");
const path = require("path");

const SEEDS = Number(process.env.DIFF_CHECKS_SEEDS || 1000);
const FROM = Number(process.env.DIFF_CHECKS_FROM || 1);

const { module } = loadModule();
/** What step 1 says when it stops a camp (engine.js stopWords), in whatever words the camp has. */
const STEP_1_REASONS =
  /^(No .+ run this .+\.|No .+ are set up yet\.|Every day this .+, so there is nothing to generate\.|This .+ has no days to build\.)$/;
let engine = instance(module);
let asked = 0;

function both(week) {
  const js = jsChecks(week);
  if (++asked % 500 === 0) {
    engine = instance(module);
  }
  const rust = rustChecks(engine, week);
  if (rust.startsWith("trapped:")) {
    engine = instance(module);
  }
  return { js, rust };
}

/** The step 9 cases: each recorded week's camp, week and what the engine's own check said of it. */
function why() {
  const out = [];
  const dir = path.join(__dirname, "../../cases");
  for (const file of fs.readdirSync(path.join(dir, "why")).sort()) {
    const doc = JSON.parse(
      fs.readFileSync(path.join(dir, "why", file), "utf8")
    );
    const weeks = new Map(
      JSON.parse(fs.readFileSync(path.join(dir, doc.week), "utf8")).cases.map(
        (c) => [c.id, c]
      )
    );
    for (const c of doc.cases) {
      out.push({ id: c.id, week: weeks.get(c.id), why: c.why });
    }
  }
  return out;
}

it("the JavaScript side gives step 9's recorded state of every recorded week, and so does the core", () => {
  const cases = why();
  expect(cases.length).toBeGreaterThan(400);
  const differ = [];
  let checked = 0;
  for (const { id, week, why: held } of cases) {
    if (held === null || held.state === null || !week.week.days) {
      continue;
    }
    const given = {
      camp: week.camp,
      days: week.week.days,
      locked: held.given.locked
    };
    const want = canonical({
      answer: Object.fromEntries(PICKED.map((k) => [k, held.state[k]]))
    });
    const { js, rust } = both(given);
    checked++;
    if (js !== want || rust !== want) {
      differ.push(`${id} js ${js === want} core ${rust === want}`);
    }
  }
  expect(checked).toBeGreaterThan(400);
  expect(differ.slice(0, 5)).toEqual([]);
});

it(`checks seeded random weeks the same, and reaches every kind (${SEEDS} weeks from ${FROM})`, () => {
  const differ = [];
  const got = new Map();
  let stopped = 0;
  let cannotBuild = 0;
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const week = weekOf(seed);
    const { js, rust } = both(week);
    const stop = rust === '{"answer":null}' ? jsStops(week) : null;
    if (stop) {
      // Step 1 stops this camp: no week was built from it, so none is checked. Only for one of
      // its own reasons (a new one is a failure, not a count).
      expect(stop).toMatch(STEP_1_REASONS);
      cannotBuild++;
      continue;
    }
    if (js !== rust) {
      if (js.startsWith("threw:") || rust.includes('"failure"')) {
        stopped++;
      }
      differ.push(`seed ${seed} ${firstDifference(js, rust)}`);
      if (differ.length >= 3) {
        break;
      }
      continue;
    }
    if (js.startsWith("{")) {
      reached(week, js, got);
    }
  }
  console.log(
    `checks differential: ${SEEDS} weeks from ${FROM}, ${differ.length} differ. Reached:\n` +
      [...got.entries()]
        .sort()
        .map(([k, n]) => `${String(n).padStart(7)}  ${k}`)
        .join("\n")
  );
  console.log(`${cannotBuild} weeks of camps step 1 stops, not checked`);
  expect(differ.slice(0, 3)).toEqual([]);
  expect(stopped).toBe(0);
  // Most weeks must be checked: at most 1 in 20 skipped (2.7% in 10,000 weeks, 3.5% in the first
  // 1,000).
  expect(cannotBuild * 20).toBeLessThan(SEEDS);
  if (SEEDS >= 1000) {
    expect(MUST_REACH.filter((m) => !got.get(m))).toEqual([]);
  }
});

it("compares answers byte for byte: one changed line is a difference", () => {
  const { js } = both(weekOf(4));
  expect(js).not.toBe(js.replace('"flags":[', '"flags":[{},'));
});

// What the two sides answer differently, left out of the random weeks (checkWeeks.js): each
// pinned here with what each side says, so a change to either shows.
describe("where the two sides answer differently", () => {
  const block = (i) => ({
    id: `b${i}`,
    name: `P${i + 1}`,
    startTime: `${String(9 + i).padStart(2, "0")}:00`,
    endTime: `${String(9 + i).padStart(2, "0")}:45`
  });
  const activity = (id, name, location, sortOrder) => ({
    id,
    name,
    location,
    length: 1,
    timesPerWeekMin: 0,
    timesPerWeekMax: id === "swim" ? 1 : 5,
    noWeeklyMax: false,
    groupsAtOnce: 5,
    noGroupLimit: false,
    sameDivisionOnly: false,
    priority: "High",
    earlyWeekCount: null,
    earlyWeekByDay: null,
    outdoor: false,
    rainPlan: null,
    sortOrder
  });
  const camp = (extra = {}) => ({
    programId: "p",
    weekId: "w",
    option: 1,
    mode: "full",
    groups: [
      {
        id: "g1",
        name: "Bunk 1",
        division: "d",
        availability: "AllDay",
        sortOrder: 1
      },
      {
        id: "g2",
        name: "Bunk 2",
        division: "d",
        availability: "AllDay",
        sortOrder: 2
      }
    ],
    timeBlocks: [0, 1, 2, 3].map((i) => ({
      id: `b${i}`,
      name: `P${i + 1}`,
      partOfDay: "Morning",
      sortOrder: i + 1
    })),
    activities: [
      activity("swim", "Swim", "loc0", 1),
      activity("arts", "Arts", "loc1", 2)
    ],
    eligibilities: [],
    locations: [
      {
        id: "loc0",
        name: "Pool",
        groupsThatFit: 1,
        area: "North",
        sortOrder: 1
      },
      {
        id: "loc1",
        name: "Barn",
        groupsThatFit: 3,
        area: "South",
        sortOrder: 2
      }
    ],
    fixedActivities: [],
    recurringActivities: [],
    weekExceptions: [],
    locks: [],
    otherPrograms: [],
    ...extra
  });
  const day = (date, rows, extra = {}) => ({
    dateValue: date,
    blocks: [0, 1, 2, 3].map(block),
    groups: [
      { id: "g1", name: "Bunk 1" },
      { id: "g2", name: "Bunk 2" }
    ],
    items: [
      { kind: "A", id: "swim", name: "Swim" },
      { kind: "A", id: "arts", name: "Arts" }
    ],
    rows,
    ...extra
  });
  const ask = (c, days) => {
    const week = { camp: c, days, locked: [] };
    const { js, rust } = both(week);
    return {
      js: js.startsWith("{") ? JSON.parse(js).answer : js,
      rust: rust.startsWith("{") ? JSON.parse(rust).answer : rust
    };
  };

  it("a plain week is answered the same (so the pins below mean something)", () => {
    const { js, rust } = both({
      camp: camp(),
      days: [day("2026-07-06", ["1,2,1,2", "2,2,,"])],
      locked: []
    });
    expect(js).toBe(rust);
  });

  it("a week with no activity running: the core answers nothing, the screens' check goes on", () => {
    const c = camp({ activities: [] });
    const week = {
      camp: c,
      days: [day("2026-07-06", ["1,2,,", ",,,"])],
      locked: []
    };
    expect(jsStops(week)).toMatch(STEP_1_REASONS);
    expect(rustChecks(engine, week)).toBe('{"answer":null}');
    expect(jsChecks(week).startsWith('{"answer"')).toBe(true);
  });

  it("every day of the week a special day: step 1 stops the week, the core answers nothing (a holiday week)", () => {
    const c = camp({ replacedDates: ["2026-07-06", "2026-07-07"] });
    const week = {
      camp: c,
      days: [
        day("2026-07-06", ["1,,,", ",,,"]),
        day("2026-07-07", ["1,,,", ",,,"])
      ],
      locked: []
    };
    expect(jsStops(week)).toBe(
      "Every day this week is a special day, so there is nothing to generate."
    );
    expect(rustChecks(engine, week)).toBe('{"answer":null}');
    // One day left to build and the week is checked as usual, by both.
    const some = { ...week, camp: camp({ replacedDates: ["2026-07-06"] }) };
    expect(jsStops(some)).toBe(null);
    const { js, rust } = both(some);
    expect(rust).toBe(js);
  });

  it("a day with no date: JavaScript leaves it out of the cells, the core counts it", () => {
    const days = [day("2026-07-06", [",,,", ",,,"]), day("", [",,,", ",,,"])];
    const { js, rust } = ask(camp(), days);
    expect(js.cells).toEqual({ filled: 0, total: 8 });
    expect(rust.cells).toEqual({ filled: 0, total: 16 });
  });

  it("days out of date order: JavaScript sorts them, the core keeps the order given, so the same two dots come in another order", () => {
    // Swim once a week; three sessions: the weekly limit dots the latest ones.
    const days = [
      day("2026-07-08", ["1,,,", ",,,"]),
      day("2026-07-06", ["1,,,", ",,,"]),
      day("2026-07-07", ["1,,,", ",,,"])
    ];
    const { js, rust } = ask(camp(), days);
    expect(js.flags.map((f) => f.date)).toEqual(["2026-07-07", "2026-07-08"]);
    // The same two sessions are dotted; the core lists them in the order the days were given.
    expect(rust.flags.map((f) => f.date)).toEqual(["2026-07-08", "2026-07-07"]);
  });

  it("a row with more cells than the day has blocks: JavaScript stops, the core ignores the extra", () => {
    const { js, rust } = ask(camp(), [day("2026-07-06", ["1,,,,2", ",,,"])]);
    expect(js).toMatch(/^threw: /);
    // The core counts the extra cell as one more to fill (and it holds an activity).
    expect(rust.cells).toEqual({ filled: 2, total: 9 });
  });

  it("a place or a division held whole in a link: JavaScript's adapter reads its id, the core never finds it", () => {
    const held = camp();
    held.activities[0].location = { id: "loc0", name: "Pool" };
    const days = [day("2026-07-06", ["1,,,", "1,,,"])];
    const { js, rust } = ask(held, days);
    expect(js.flags.map((f) => f.bends)).toEqual([
      ["placeCapacity"],
      ["placeCapacity"]
    ]);
    expect(rust.flags).toEqual([]);
    // As an id, as the platform sends it, both say the same.
    expect(ask(camp(), days).js).toEqual(ask(camp(), days).rust);
  });

  it("a group with no name: a walk row's name is the text 'null' in the core, null in JavaScript", () => {
    const days = [
      day("2026-07-06", ["1,2,1,2", ",,,"], {
        groups: [
          { id: "g1", name: null },
          { id: "g2", name: "Bunk 2" }
        ]
      })
    ];
    const { js, rust } = ask(camp(), days);
    expect(js.walks.map((w) => w.name)).toEqual([null]);
    expect(rust.walks.map((w) => w.name)).toEqual(["null"]);
    expect(rust.walks.map((w) => w.text)).toEqual(js.walks.map((w) => w.text));
  });

  // What only the old Rust copy used to catch, and what nothing did: held by the answer of
  // today's JavaScript (register row 210).
  describe("shapes the random weeks seldom draw, pinned", () => {
    it("an activity that may run a negative number of times: the whole week is over its limit", () => {
      const c = camp();
      c.activities[0].timesPerWeekMax = -1;
      const days = [
        day("2026-07-06", ["1,,,", ",,,"]),
        day("2026-07-07", ["1,,,", ",,,"])
      ];
      const { js, rust } = ask(c, days);
      expect(rust).toEqual(js);
      expect(js.flags.map((f) => f.date)).toEqual(["2026-07-06", "2026-07-07"]);
      // One locked, one not: the unlocked one is dotted, and so is the locked one's overshoot.
      const week = { camp: c, days, locked: ["2026-07-07|g1|b0"] };
      const both2 = both(week);
      expect(both2.rust).toBe(both2.js);
    });

    it("activities of one sort order: the id decides who is listed first", () => {
      const c = camp();
      c.activities = [
        { ...activity("zebra", "Zebra", "loc1", 1), timesPerWeekMin: 1 },
        { ...activity("apple", "Apple", "loc1", 1), timesPerWeekMin: 1 }
      ];
      const { js, rust } = ask(c, [day("2026-07-06", [",,,", ",,,"])]);
      expect(rust).toEqual(js);
      expect(
        js.stillNeededBy.map((x) => `${x.activityId}|${x.groupId}`)
      ).toEqual(["apple|g1", "zebra|g1", "apple|g2", "zebra|g2"]);
    });

    it("sort orders that are not numbers (text, nothing): the id lists them, whatever the setup's order", () => {
      const c = camp();
      c.activities = [
        {
          ...activity("zebra", "Zebra", "loc1", "2"),
          timesPerWeekMin: 1
        },
        {
          ...activity("apple", "Apple", "loc1", "3"),
          timesPerWeekMin: 1
        },
        { ...activity("mango", "Mango", "loc1", null), timesPerWeekMin: 1 }
      ];
      const { js, rust } = ask(c, [day("2026-07-06", [",,,", ",,,"])]);
      expect(rust).toEqual(js);
      expect(
        js.stillNeededBy
          .filter((x) => x.groupId === "g1")
          .map((x) => x.activityId)
      ).toEqual(["apple", "mango", "zebra"]);
    });

    it("an activity at its limit exactly is not over it", () => {
      const days = [day("2026-07-06", ["1,,,", ",,,"])];
      const { js, rust } = ask(camp(), days);
      expect(rust).toEqual(js);
      expect(js.flags).toEqual([]);
    });
  });
});
