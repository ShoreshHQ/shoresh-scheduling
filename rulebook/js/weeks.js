/**
 * Runs the rulebook's week cases against today's JavaScript engine (rulebook/README.md): every
 * case's camp, through the adapter, must build exactly the week the case holds, byte for byte.
 * The case files are dealt into SHARDS test files by size, so Jest's workers share them.
 */
import { generateWeek } from "c/engine";
import { engineInput } from "./adapter";
import { canonical, comparedWeek } from "./canonical";

const fs = require("fs");
const path = require("path");

export const SHARDS = 3;
const WEEK = path.join(__dirname, "..", "cases", "week");

/** The case files for shard n (0-based): biggest first, each to the lightest shard so far. */
export function filesFor(n) {
  const files = fs
    .readdirSync(WEEK)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => ({ f, size: fs.statSync(path.join(WEEK, f)).size }))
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
    it.each(cases.map((c) => [c.id, c]))("%s", (id, c) => {
      const built = canonical(comparedWeek(generateWeek(engineInput(c.camp))));
      expect(built).toBe(canonical(c.week));
    });
  });
}
