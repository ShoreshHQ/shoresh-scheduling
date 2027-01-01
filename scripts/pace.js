/**
 * The checks may not slow down unnoticed (Greg, 2027-01-01: "How can we enforce this so drifting
 * doesn't happen?"). `npm run ready -- --push` asks GitHub how long its last three batches took and
 * refuses while they are over pace.json's minutes, unless the pull request's text says
 * "Slower checks: <what is being done about it>". scripts/limits-guard.js holds the minutes: they
 * may go down freely, and up only said aloud.
 *
 * It refuses too while the minutes stand far above what whole runs take now, so a speed-up is kept;
 * and while main's own nightly run is red or missing, which tests what batches leave out and was
 * only a red mark on a page: then the text says "Nightly run: <what is being done about it>".
 */
const BUDGET = require("./pace.json");
const { shown } = require("./limits-guard");

const says = (body, what) =>
  new RegExp(`^\\s*${what}:[ \\t]*\\S`, "im").test(shown(body));
const LAST = 3;
/** The minutes may stand this much above the slowest of the last whole runs: machines vary. */
const ROOM = 1.25;
/** And this much above that before it is asked to come down, so it isn't asked a minute at a time. */
const slack = (enough) => Math.max(2, enough * 0.15);
const DAY = 24 * 60 * 60 * 1000;
const TESTED = "Apex tests"; // the step of ci-org.yml that runs them
const ALL_TESTED = "Every Apex test ran"; // its step that runs only after every class
const minutes = (from, to) => (Date.parse(to) - Date.parse(from)) / 60000;
const sorted = (list) => list.toSorted((a, b) => a - b);

const runsOf = (gh, workflow, asked) =>
  JSON.parse(gh(`actions/workflows/${workflow}/runs?${asked}`)).workflow_runs;
const jobsOf = (gh, run) =>
  JSON.parse(gh(`actions/runs/${run.id}/jobs?per_page=100`)).jobs;
const long = (job) => minutes(job.started_at, job.completed_at);
const did = (job, name) =>
  job.steps.some((step) => step.name === name && step.conclusion === "success");

/**
 * The newest passing run of each batch. Not one that was run again: GitHub then gives only the last
 * attempt's time, so a slow run would look quick.
 */
function batches(gh, workflow) {
  const newest = new Map();
  for (const run of runsOf(
    gh,
    workflow,
    "event=pull_request&status=success&per_page=50"
  ))
    if (
      run.head_branch.startsWith("batch/") &&
      run.run_attempt === 1 &&
      !newest.has(run.head_branch)
    )
      newest.set(run.head_branch, run);
  return [...newest.values()].slice(0, 8);
}

/** Salesforce's job of each of these runs that tested there, by its own clock: it may wait in line. */
const tested = (gh, runs) =>
  runs.flatMap((run) =>
    jobsOf(gh, run)
      .filter((job) => did(job, TESTED))
      .map((job) => ({
        took: long(job),
        whole: did(job, ALL_TESTED),
        at: Date.parse(job.started_at)
      }))
  );

/**
 * `took`: each batch's minutes, newest first, and whether the run was whole (one that left something
 * out says nothing of how fast the whole is). `judge`: which of the last ones counts.
 */
const WATCHED = {
  // The middle one: GitHub's machines are slow some days.
  "GitHub's checks": {
    took: (gh) =>
      batches(gh, "ci.yml").map((run) => ({
        took: minutes(run.run_started_at, run.updated_at),
        whole: jobsOf(gh, run).every((job) => job.conclusion === "success")
      })),
    judge: (last) => sorted(last)[Math.floor(LAST / 2)]
  },
  // The longest job by its own clock: GitHub may take half an hour to find a Mac.
  "GitHub's Mac checks": {
    took: (gh) =>
      batches(gh, "ci-mac.yml").map((run) => {
        const jobs = jobsOf(gh, run);
        return {
          took: Math.max(...jobs.map(long)),
          whole: jobs.every((job) => job.conclusion === "success")
        };
      }),
    judge: (last) => sorted(last)[Math.floor(LAST / 2)]
  },
  // The longest: most batches run a few classes, and would hide a slow full run.
  "Salesforce's tests": {
    took: (gh) => tested(gh, batches(gh, "ci-org.yml")),
    // The nightly run is always whole, and most batches aren't.
    more: (gh) =>
      tested(
        gh,
        runsOf(gh, "ci-org.yml", "event=schedule&status=success&per_page=3")
      ),
    judge: (last) => Math.max(...last)
  }
};

/** Why a push waits for the checks' pace, or "". `note` hears what couldn't be judged. */
function tooSlow(gh, prBody, { budget = BUDGET, note = console.log } = {}) {
  const over = [];
  const loose = [];
  for (const [name, most] of Object.entries(budget)) {
    const { took, more = () => [], judge } = WATCHED[name];
    const runs = took(gh);
    const last = runs.slice(0, LAST).map((run) => run.took);
    if (last.length < LAST)
      note(`${name}: too few batches to tell if they got slower.`);
    else if (judge(last) > most) {
      over.push(
        `${name} took ${last.map(Math.round).join(", ")} minutes, over ${most}`
      );
      continue;
    }
    const whole = [...runs, ...more(gh)]
      .filter((run) => run.whole)
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
      .slice(0, LAST)
      .map((run) => run.took);
    const enough = Math.ceil(Math.max(...whole) * ROOM);
    if (whole.length === LAST && most - enough > slack(enough))
      loose.push(
        `${name} took ${whole.map(Math.round).join(", ")} minutes: put ${enough}, not ${most}`
      );
  }
  if (over.length && !says(prBody, "Slower checks"))
    return `the last ${LAST} batches were slow (scripts/pace.json): ${over.join("; ")}. Find what grew and cut it, or say in the pull request's text "Slower checks: <what is being done about it>" (--pr-body <file>)`;
  return loose.length
    ? `the checks are faster than scripts/pace.json allows, so they could slow down unnoticed: ${loose.join("; ")}`
    : "";
}

/** Why a push waits for main's own whole run, or "". */
function redNight(gh, prBody, now = Date.now()) {
  if (says(prBody, "Nightly run")) return "";
  const bad = ["ci.yml", "ci-mac.yml", "ci-org.yml"].flatMap((workflow) => {
    // One started by hand on main runs everything too, so it can answer for a red night.
    const [newest] = ["schedule", "workflow_dispatch"]
      .flatMap((event) =>
        runsOf(gh, workflow, `event=${event}&branch=main&per_page=10`)
      )
      // The night's own run is good only when it passed: one stopped by a time limit ends
      // "cancelled" (2026-12-26). A person may stop their own, which says nothing.
      .filter((run) =>
        run.event === "schedule"
          ? run.conclusion
          : ["success", "failure"].includes(run.conclusion)
      )
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    if (!newest || now - Date.parse(newest.created_at) > 3 * DAY)
      return [`${workflow} has had no whole run on main for three days`];
    return newest.conclusion === "success"
      ? []
      : [`${workflow} ended ${newest.conclusion} (${newest.html_url})`];
  });
  return bad.length
    ? `main's own nightly run isn't good: ${bad.join("; ")}. Fix it, or start it again by hand (gh workflow run <file> --ref main), or say in the pull request's text "Nightly run: <what is being done about it>" (--pr-body <file>)`
    : "";
}

module.exports = { tooSlow, redNight, TESTED, ALL_TESTED, BUDGET, WATCHED };
