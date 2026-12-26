/**
 * The rulebook's run cases (rulebook/README.md, "A run case"): a camp's whole Generate at chosen
 * amounts of work (GEN-8.8), everything there is to say of it: every step, the progress points,
 * the week, and the rule checks counted. Some hold a camp the core refuses instead (`refused`): its
 * ids can't tell its records or cells apart (GEN-1.14).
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

/**
 * The cases a week is built for. The core's door refuses the rest; this engine is only ever given
 * camps from Salesforce's own records, whose ids are always their own, and doesn't check.
 */
export function builtRunCases() {
  return runCases().filter((c) => !c.refused);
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
