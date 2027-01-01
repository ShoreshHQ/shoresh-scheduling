/**
 * The checks may not slow down unnoticed (Greg, 2027-01-01: "How can we enforce this so drifting
 * doesn't happen?"). `npm run ready -- --push` asks GitHub how long its last three batches took and
 * refuses while the middle one is over pace.json's minutes, unless the pull request's text says
 * "Slower checks: <what is being done about it>". scripts/limits-guard.js holds the minutes: they
 * may go down freely, and up only said aloud.
 */
const BUDGET = require("./pace.json");
const { shown } = require("./limits-guard");

const SAID = /^\s*Slower checks:[ \t]*\S/im;
const LAST = 3;
const minutes = (from, to) => (Date.parse(to) - Date.parse(from)) / 60000;
const middle = (list) =>
  list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];

/** What each budget measures, newest first; `gh(path)` asks GitHub's API for this repository. */
const TOOK = {
  "GitHub's checks": (gh) =>
    batches(gh, "ci.yml").map((run) =>
      minutes(run.run_started_at, run.updated_at)
    ),
  // Only runs that tested there, by the job's own clock: a run may wait in line for the org.
  "Salesforce's tests": (gh) =>
    batches(gh, "ci-org.yml").flatMap((run) =>
      JSON.parse(gh(`actions/runs/${run.id}/jobs`))
        .jobs.filter((job) =>
          job.steps.some(
            (step) =>
              step.name === "Apex tests" && step.conclusion === "success"
          )
        )
        .map((job) => minutes(job.started_at, job.completed_at))
    )
};

const batches = (gh, workflow) =>
  JSON.parse(
    gh(
      `actions/workflows/${workflow}/runs?event=pull_request&status=success&per_page=30`
    )
  )
    .workflow_runs.filter((run) => run.head_branch.startsWith("batch/"))
    .slice(0, 8);

/** Why a push waits, or "". */
function tooSlow(gh, prBody, budget = BUDGET) {
  if (SAID.test(shown(prBody))) return "";
  const over = Object.entries(budget).flatMap(([name, most]) => {
    const last = TOOK[name](gh).slice(0, LAST);
    return last.length === LAST && middle(last) > most
      ? [
          `${name} took ${last.map(Math.round).join(", ")} minutes, over ${most}`
        ]
      : [];
  });
  return over.length
    ? `the last ${LAST} batches were slow (scripts/pace.json): ${over.join("; ")}. Find what grew and cut it, or say in the pull request's text "Slower checks: <what is being done about it>" (--pr-body <file>)`
    : "";
}

module.exports = { tooSlow, BUDGET, TOOK };
