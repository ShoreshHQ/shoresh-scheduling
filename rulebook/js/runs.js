/**
 * The rulebook's run cases (rulebook/README.md, "A run case"): a camp's whole Generate at chosen
 * amounts of work (GEN-8.8), everything there is to say of it: every step, the progress points,
 * the week, and the rule checks counted.
 */
import { canonical, comparedWeek } from "./canonical";
import { progressOf } from "./progress";
import { PORTED_STEPS, watchedBuild } from "./steps";

const fs = require("fs");
const path = require("path");

export const RUNS = path.join(__dirname, "..", "cases", "runs.json");

export function runCases() {
  return JSON.parse(fs.readFileSync(RUNS, "utf8")).cases;
}

/** One run of a camp with this much work to spend, as a run case holds it. */
export function runOf(camp, work) {
  const { steps, result } = watchedBuild(camp, PORTED_STEPS, work);
  return JSON.parse(
    canonical({
      work,
      steps,
      progress: progressOf(camp, false, work),
      week: comparedWeek(result),
      ruleChecks: result.ruleChecks ?? null
    })
  );
}
