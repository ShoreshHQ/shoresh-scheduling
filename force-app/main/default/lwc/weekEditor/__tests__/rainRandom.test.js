import { nsRecord } from "test-support/namespace";
import { planRain, rainModel } from "../rain";
import { toolRuns } from "../tools";
import { slots } from "../slotEdits";

// Rainy day on random made-up weeks (synthetic data only): rain pressed on random days, twice,
// with the director's own placements between, as one run each. After each run, a switch never
// repeats an activity in a bunk's day (CLOSE-4.9), and a switch that isn't the rain plan is the
// first indoor activity that fits and leaves the bunk at or under its weekly maximum, else the
// first that fits (checked against a plain re-statement of the rule, with room never limiting),
// and an activity at most 0 times a week is never taken from the list.

const BLOCKS = ["t1", "t2", "t3", "t4", "t5", "t6"].map((id, i) => ({
  id,
  name: `Period ${i + 1}`,
  startTime: `${9 + i}:00`,
  endTime: `${9 + i}:45`
}));
const GROUPS = ["g1", "g2", "g3", "g4", "g5", "g6"].map((id, i) => ({
  id,
  name: `Bunk ${i + 1}`
}));
const DATES = ["2026-06-29", "2026-06-30", "2026-07-01"];
// Items: 1 Soccer, 2 Gym games, 3 Hiking, 4 Canoeing, 5 Archery, 6 Board games, 7 Art, 8 Movie,
// 9 Crafts (two blocks), 10 Puzzles, 11 Boating (two blocks, outdoors), 12 an elective set.
const KINDS = [
  ["soccer", true, "gym"],
  ["gym", false, null],
  ["hike", true, null],
  ["canoe", true, "board"],
  ["archery", true, "board"],
  ["board", false, null],
  ["art", false, null],
  ["movie", false, null],
  ["crafts", false, null],
  ["puzzle", false, null],
  ["boat", true, "crafts"]
];
const ITEMS = [
  ...KINDS.map(([id]) => ({ kind: "A", id, name: id })),
  { kind: "E", id: "a0E000000000001", name: "Chugim" }
];
const SPAN = { crafts: 2, boat: 2 };
const INDOOR = KINDS.filter(([, out]) => !out).map(([id]) => id);

function makeRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function records(maxes, offs = []) {
  return nsRecord({
    activities: KINDS.map(([id, outdoor, plan]) => ({
      Id: id,
      Name: id,
      Outdoor__c: outdoor,
      RainPlan__c: plan || undefined,
      NoGroupLimit__c: true,
      Length__c: SPAN[id] || 1,
      ...(offs.some((o) => o.id === id)
        ? {
            OffTimes__r: offs
              .filter((o) => o.id === id)
              .map((o, i) => ({
                Id: `o${id}${i}`,
                TimeBlock__c: o.block,
                Day__c: o.day
              }))
          }
        : {}),
      ...(maxes[id] === null || maxes[id] === undefined
        ? { NoWeeklyMax__c: true }
        : { TimesPerWeekMax__c: maxes[id] })
    })),
    locations: []
  });
}

const numberOf = (slot) => ITEMS.findIndex((i) => `A:${i.id}` === slot) + 1;

/** A day's rows, each a bunk's blocks as item numbers, with "^" after a two-block one. */
function rowsOf(grid) {
  return grid.map((row) => row.join(","));
}

function randomDay(random, date) {
  const grid = GROUPS.map(() => {
    const row = Array(BLOCKS.length).fill("");
    for (let b = 0; b < BLOCKS.length; b += 1) {
      if (row[b] !== "" || random() < 0.2) {
        continue;
      }
      const n = 1 + Math.floor(random() * ITEMS.length);
      const span = SPAN[ITEMS[n - 1].id] || 1;
      if (span === 2 && (b === BLOCKS.length - 1 || row[b + 1] !== "")) {
        continue;
      }
      row[b] = String(n);
      if (span === 2) {
        row[b + 1] = "^";
      }
    }
    return row;
  });
  return {
    dateValue: date,
    problem: null,
    blocks: BLOCKS,
    groups: GROUPS,
    items: ITEMS,
    rows: rowsOf(grid)
  };
}

const startsIn = (day, g) =>
  slots(day, g).filter((slot) => slot.startsWith("A:"));

/** The week with a tool's runs made (cells set from each run's `after`). */
function apply(week, runs) {
  return week.map((day, d) => {
    const mine = runs.filter((run) => run.day === d);
    if (!mine.length) {
      return day;
    }
    const rows = day.rows.map((text, g) => {
      const cells = text.split(",");
      runs
        .filter((run) => run.day === d && run.group === g)
        .forEach((run) =>
          run.after.forEach((slot, i) => {
            cells[run.first + i] = slot.startsWith("^")
              ? "^"
              : String(numberOf(slot) || "");
          })
        );
      return cells.join(",");
    });
    return { ...day, rows };
  });
}

function weeklyTimes(week) {
  const times = new Map();
  week.forEach((day) =>
    GROUPS.forEach((grp, g) =>
      startsIn(day, g).forEach((slot) => {
        const key = `${grp.id}|${slot.slice(2)}`;
        times.set(key, (times.get(key) || 0) + 1);
      })
    )
  );
  return times;
}

describe("rainy day on random weeks", () => {
  it("never repeats an activity in a bunk's day, and takes the first indoor activity at or under its weekly maximum", () => {
    const tally = { switched: 0, overTaken: 0, underSkipped: 0 };
    for (let seed = 1; seed <= 300; seed += 1) {
      const random = makeRandom(seed);
      const maxes = {
        gym: [null, 1, 2][Math.floor(random() * 3)],
        art: [null, 1, 2][Math.floor(random() * 3)],
        movie: [null, 1][Math.floor(random() * 2)],
        crafts: [null, 1][Math.floor(random() * 2)],
        board: 0,
        puzzle: 0
      };
      // Some indoor activities don't run in some blocks on some days (When it runs).
      const offs = [];
      INDOOR.forEach((id) => {
        BLOCKS.forEach((block) => {
          ["Monday", "Tuesday", "Wednesday"].forEach((weekday) => {
            if (random() < 0.08) {
              offs.push({ id, block: block.id, day: weekday });
            }
          });
        });
      });
      const off = (id, d, b) =>
        offs.some(
          (o) =>
            o.id === id &&
            o.block === BLOCKS[b].id &&
            o.day === ["Monday", "Tuesday", "Wednesday"][d]
        );
      const locked = new Set();
      const order = [...INDOOR].sort(() => random() - 0.5);
      const state = {
        week: DATES.map((date) => randomDay(random, date))
      };
      const draft = {
        activityRecords: records(maxes, offs).activities,
        locationRecords: [],
        fixedActivityRecords: [],
        recurringActivityRecords: [],
        otherPrograms: [],
        activities: order.map((id) => ({ id }))
      };
      for (let step = 0; step < 6; step += 1) {
        if (random() < 0.15) {
          // The director locks a random cell.
          const day = state.week[Math.floor(random() * DATES.length)];
          locked.add(
            `${day.dateValue}|${GROUPS[Math.floor(random() * GROUPS.length)].id}|${BLOCKS[Math.floor(random() * BLOCKS.length)].id}`
          );
          continue;
        }
        if (random() < 0.3) {
          // The director's own placement: an activity into a one-block cell.
          const d = Math.floor(random() * DATES.length);
          const g = Math.floor(random() * GROUPS.length);
          const b = Math.floor(random() * BLOCKS.length);
          const n = 1 + Math.floor(random() * 8);
          const cells = state.week[d].rows[g].split(",");
          if (
            !["^"].includes(cells[b]) &&
            !(cells[b + 1] === "^") &&
            !SPAN[ITEMS[n - 1].id]
          ) {
            cells[b] = String(n);
            const rows = [...state.week[d].rows];
            rows[g] = cells.join(",");
            state.week = state.week.map((day, i) => {
              return i === d ? { ...day, rows } : day;
            });
          }
          continue;
        }
        const d = Math.floor(random() * DATES.length);
        const model = rainModel(draft, state.week);
        const tool = {
          kind: "rain",
          dates: [DATES[d]],
          label: "Rainy",
          model,
          locks: locked
        };
        const before = state.week;
        const result = toolRuns(tool, state.week);
        const times = weeklyTimes(before);
        // The oracle's own held: what each bunk has that day outside the cells that switch.
        const leaving = new Set(
          result.rain.switches
            .concat(result.rain.full, result.rain.noPlan)
            .map((s) => `${s.g}|${s.b}`)
        );
        const held = new Map();
        before[d].groups.forEach((grp, g) => {
          const row = slots(before[d], g);
          held.set(
            g,
            new Set(
              row
                .map((slot, b) => (leaving.has(`${g}|${b}`) ? "" : slot))
                .filter((slot) => slot.startsWith("A:"))
                .map((slot) => slot.slice(2))
            )
          );
        });
        result.rain.switches.forEach((s) => {
          tally.switched += 1;
          const groupId = GROUPS[s.g].id;
          const named = KINDS.find(([id]) => id === s.from)[2];
          const free = (id) =>
            !SPAN[id] &&
            !held.get(s.g).has(id) &&
            maxes[id] !== 0 &&
            !off(id, d, s.b);
          const fits = order.filter(free);
          const under = fits.filter(
            (id) =>
              maxes[id] === null ||
              maxes[id] === undefined ||
              (times.get(`${groupId}|${id}`) || 0) < maxes[id]
          );
          const ok = (id) =>
            !SPAN[id] && !held.get(s.g).has(id) && !off(id, d, s.b);
          const expected =
            named && ok(named) ? named : under[0] || fits[0] || null;
          expect({ seed, to: s.to }).toEqual({ seed, to: expected });
          if (named && ok(named)) {
            tally.overTaken += 0;
          } else if (!under.length && fits.length) {
            tally.overTaken += 1;
          }
          if (under.length && s.to !== under[0] && !(named && ok(named))) {
            tally.underSkipped += 1;
          }
          held.get(s.g).add(s.to);
          times.set(
            `${groupId}|${s.to}`,
            (times.get(`${groupId}|${s.to}`) || 0) + 1
          );
        });
        state.week = apply(state.week, result.runs);
        // Never twice in a bunk's day from a switch.
        result.rain.switches.forEach((s) => {
          const starts = startsIn(state.week[d], s.g).filter(
            (slot) => slot === `A:${s.to}`
          );
          expect({ seed, to: s.to, starts: starts.length }).toEqual({
            seed,
            to: s.to,
            starts: 1
          });
        });
      }
    }
    // The run really switched cells, and met the over-limit case.
    expect(tally.switched).toBeGreaterThan(300);
    expect(tally.overTaken).toBeGreaterThan(0);
    expect(tally.underSkipped).toBe(0);
  });

  it("is the same every time for the same week (CLOSE-5.1)", () => {
    const random = makeRandom(7);
    const week = DATES.map((date) => randomDay(random, date));
    const model = rainModel(
      {
        activityRecords: records({ gym: 1 }).activities,
        locationRecords: [],
        fixedActivityRecords: [],
        recurringActivityRecords: [],
        otherPrograms: []
      },
      week
    );
    const one = planRain(week[0], model, { week });
    expect(planRain(week[0], model, { week })).toEqual(one);
  });
});
