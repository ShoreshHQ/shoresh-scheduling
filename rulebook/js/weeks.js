/**
 * Runs the rulebook's week cases against today's JavaScript engine (rulebook/README.md): every
 * case's camp, through the adapter, must build exactly the week the case holds, byte for byte.
 * The case files are dealt into SHARDS test files by size, so Jest's workers share them.
 */
import { generateWeek } from "c/engine";
import { engineInput, inSeason } from "./adapter";
import { canonical, comparedWeek } from "./canonical";
import { PORTED_STEPS, stepsOf, watchedBuild } from "./steps";

const fs = require("fs");
const path = require("path");

export const SHARDS = 3;
const WEEK = path.join(__dirname, "..", "cases", "week");
const STEPS = path.join(__dirname, "..", "cases", "steps");
const WHY = path.join(__dirname, "..", "cases", "why");
const WORK = path.join(__dirname, "..", "cases", "work.json");

/** Each week case's run work (cases/work.json): its rule checks over the whole Generate. */
export function workOf() {
  return new Map(JSON.parse(fs.readFileSync(WORK, "utf8")).work);
}

/**
 * The case files for shard n (0-based) of a case folder (the week cases by default): biggest
 * first, each to the lightest shard so far.
 */
export function filesFor(n, dir = WEEK) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => ({ f, size: fs.statSync(path.join(dir, f)).size }))
    .sort((a, b) => b.size - a.size || (a.f < b.f ? -1 : 1));
  const load = Array(SHARDS).fill(0);
  const mine = [];
  for (const { f, size } of files) {
    const lightest = load.indexOf(Math.min(...load));
    load[lightest] += size;
    if (lightest === n) {
      mine.push(f);
    }
  }
  return mine.sort();
}

export function runWeekCases(n) {
  describe.each(filesFor(n))("week cases: %s", (file) => {
    const { cases } = JSON.parse(
      fs.readFileSync(path.join(WEEK, file), "utf8")
    );
    const work = workOf();
    it.each(cases.map((c) => [c.id, c]))("%s", (id, c) => {
      const result = inSeason(c.camp, () => generateWeek(engineInput(c.camp)));
      expect(canonical(comparedWeek(result))).toBe(canonical(c.week));
      // The run's work, compared on its own (rulebook/README.md, "The run's work"): null where
      // setup stops the build at step 1, which counts none.
      expect(work.has(id)).toBe(true);
      expect(result.ruleChecks ?? null).toBe(work.get(id));
    });
  });
}

/**
 * The step cases (rulebook/README.md, "A step case"): each week case's camp, built with a step
 * watcher, must pass through exactly the states its step case holds, byte for byte. A step file
 * is in the same shard as its week file.
 */
export function runStepCases(n) {
  describe.each(filesFor(n))("step cases: %s", (file) => {
    const weeks = new Map(
      JSON.parse(fs.readFileSync(path.join(WEEK, file), "utf8")).cases.map(
        (c) => [c.id, c.camp]
      )
    );
    const { cases } = JSON.parse(
      fs.readFileSync(path.join(STEPS, file), "utf8")
    );
    it.each(cases.map((c) => [c.id, c]))("%s", (id, c) => {
      // Every ported step, whatever the case holds: a case missing one fails.
      expect(canonical(stepsOf(weeks.get(id), PORTED_STEPS))).toBe(
        canonical(c.steps)
      );
    });
  });
}

/**
 * The step 9 cases (rulebook/README.md, "A step 9 case"): each week case's camp, built with a
 * step watcher, must give step 9 exactly what its case holds, and step 9 must say exactly that,
 * byte for byte. A why file is in the same shard as its week file.
 */
export function runWhyCases(n) {
  describe.each(filesFor(n))("step 9 cases: %s", (file) => {
    const weeks = new Map(
      JSON.parse(fs.readFileSync(path.join(WEEK, file), "utf8")).cases.map(
        (c) => [c.id, c.camp]
      )
    );
    const { cases } = JSON.parse(fs.readFileSync(path.join(WHY, file), "utf8"));
    it.each(cases.map((c) => [c.id, c]))("%s", (id, c) => {
      expect(canonical(watchedBuild(weeks.get(id)).why)).toBe(canonical(c.why));
    });
  });
}
