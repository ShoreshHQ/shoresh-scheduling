/**
 * The checks may not slow down unnoticed (Greg, 2027-01-01: "How can we enforce this so drifting
 * doesn't happen?"). `npm run ready -- --push` asks GitHub how long its last three batches took and
 * refuses while they are over pace.json's minutes, unless the pull request's text says
 * "Slower checks: <what is being done about it>". scripts/limits-guard.js holds the minutes: they
 * may go down freely, and up only said aloud.
 */
const BUDGET = require("./pace.json");
const { shown } = require("./limits-guard");

const SAID = /^\s*Slower checks:[ \t]*\S/im;
const LAST = 3;
const TESTED = "Apex tests"; // the step of ci-org.yml that runs them
const minutes = (from, to) => (Date.parse(to) - Date.parse(from)) / 60000;
const sorted = (list) => list.toSorted((a, b) => a - b);

/**
 * The newest passing run of each batch. Not one that was run again: GitHub then gives only the last
 * attempt's time, so a slow run would look quick.
 */
function batches(gh, workflow) {
  const { workflow_runs: runs } = JSON.parse(
    gh(
      `actions/workflows/${workflow}/runs?event=pull_request&status=success&per_page=50`
    )
  );
  const newest = new Map();
  for (const run of runs)
    if (
      run.head_branch.startsWith("batch/") &&
      run.run_attempt === 1 &&
      !newest.has(run.head_branch)
    )
      newest.set(run.head_branch, run);
  return [...newest.values()].slice(0, 8);
}

const WATCHED = {
  // The middle one: GitHub's machines are slow some days.
  "GitHub's checks": {
    took: (gh) =>
      batches(gh, "ci.yml").map((run) =>
        minutes(run.run_started_at, run.updated_at)
      ),
    judge: (last) => sorted(last)[Math.floor(LAST / 2)]
  },
  // The longest: most batches run a few classes, and would hide a slow full run. By the job's own
  // clock, as a run may wait in line for the org, and only where tests ran.
  "Salesforce's tests": {
    took: (gh) =>
      batches(gh, "ci-org.yml").flatMap((run) =>
        JSON.parse(gh(`actions/runs/${run.id}/jobs`))
          .jobs.filter((job) =>
            job.steps.some(
              (step) => step.name === TESTED && step.conclusion === "success"
            )
          )
          .map((job) => minutes(job.started_at, job.completed_at))
      ),
    judge: (last) => Math.max(...last)
  }
};

/** Why a push waits, or "". `note` hears what couldn't be judged. */
function tooSlow(gh, prBody, { budget = BUDGET, note = console.log } = {}) {
  if (SAID.test(shown(prBody))) return "";
  const over = Object.entries(budget).flatMap(([name, most]) => {
    const { took, judge } = WATCHED[name];
    const last = took(gh).slice(0, LAST);
    if (last.length < LAST) {
      note(`${name}: too few batches to tell if they got slower.`);
      return [];
    }
    return judge(last) > most
      ? [
          `${name} took ${last.map(Math.round).join(", ")} minutes, over ${most}`
        ]
      : [];
  });
  return over.length
    ? `the last ${LAST} batches were slow (scripts/pace.json): ${over.join("; ")}. Find what grew and cut it, or say in the pull request's text "Slower checks: <what is being done about it>" (--pr-body <file>)`
    : "";
}

module.exports = { tooSlow, TESTED, WATCHED };
