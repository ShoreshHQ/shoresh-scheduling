/**
 * The rulebook's progress cases (rulebook/README.md, "A progress case"): what the screen is told
 * while a week builds (docs/engine/protocol.md, "What the build is doing now", and GEN-8.22's
 * halves of the bar). Each pause of generateWeekSteps is one point: how far the bar is, and what
 * the build said it is doing then (watch.now, progress.js), in the order the pauses came.
 */
import { generateWeekSteps } from "c/engine";
import { engineInput, inSeason } from "./adapter";
import { canonical } from "./canonical";
import { fnv64 } from "./steps";
import { SHARDS } from "./weeks";

/**
 * The cases kept point by point: one build (rules-001), the stricter second build (ported-014,
 * GEN-8.4), the build from the imported week (floor-009, GEN-8.22's halves), the last resort's
 * trade (trade-001), a move between days (across-005), and a repair's shift (search-023).
 */
export const FULL = [
  "rules-001",
  "ported-014",
  "floor-009",
  "trade-001",
  "across-005",
  "search-023"
];

/**
 * Every pause of a camp's Generate, in order: [how far the bar is, what it is doing now]. runWork:
 * the most work the run may do (GEN-8.8), the engine's own when left out.
 */
export function pointsOf(camp, runWork = undefined) {
  const points = [];
  const watch = {};
  inSeason(camp, () => {
    const steps = generateWeekSteps(engineInput(camp), watch, runWork);
    for (let s = steps.next(); !s.done; s = steps.next()) {
      points.push(JSON.parse(canonical([s.value, watch.now])));
    }
  });
  return points;
}

/**
 * What a progress case holds of a camp's points: how many, the first and last three (to show
 * where a mismatch is), and a 64-bit FNV-1a over them all, written canonically; with `full`, every
 * point.
 */
export function progressOf(camp, full = false, runWork = undefined) {
  const points = pointsOf(camp, runWork);
  return {
    count: points.length,
    first: points.slice(0, 3),
    last: points.slice(-3),
    digest: fnv64(canonical(points)),
    ...(full ? { points } : {})
  };
}

/**
 * The progress cases for shard n (0-based) of SHARDS, every SHARDS-th case: each week case's camp,
 * built with a watcher, must tell the screen exactly the points its case holds. Shard 0 also holds
 * the file to one case per week case, and FULL's cases point by point.
 */
export function runProgressCases(n) {
  const fs = require("fs");
  const path = require("path");
  const CASES = path.join(__dirname, "..", "cases");
  const camps = new Map(
    fs
      .readdirSync(path.join(CASES, "week"))
      .filter((f) => f.endsWith(".json"))
      .flatMap(
        (f) =>
          JSON.parse(fs.readFileSync(path.join(CASES, "week", f), "utf8")).cases
      )
      .map((c) => [c.id, c.camp])
  );
  const { cases } = JSON.parse(
    fs.readFileSync(path.join(CASES, "progress.json"), "utf8")
  );
  if (n === 0) {
    it("holds one progress case per week case, and every case in FULL point by point", () => {
      expect(cases.map((c) => c.id).sort()).toEqual([...camps.keys()].sort());
      expect(cases.filter((c) => c.points).map((c) => c.id)).toEqual(
        cases.map((c) => c.id).filter((id) => FULL.includes(id))
      );
    });
  }
  const mine = cases.filter((_, i) => i % SHARDS === n);
  it.each(mine.map((c) => [c.id, c]))("%s", (id, c) => {
    const want = { ...c };
    delete want.id;
    expect(canonical(progressOf(camps.get(id), Boolean(c.points)))).toBe(
      canonical(want)
    );
  });
}
