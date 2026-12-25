#!/usr/bin/env node
/**
 * Reruns "CI on GitHub's Macs" when GitHub had no Mac free (docs/ci-setup.md, rule CI-11).
 * .github/workflows/ci-mac-retry.yml runs it each time that workflow finishes.
 *
 * Reruns only when every job that didn't pass is one GitHub never started: cancelled, no runner,
 * no steps, and GitHub's own note that no runner took it. A job that ran any step is a real
 * result and is never rerun. Nor is a run a newer one has replaced, since rerunning it would
 * cancel the newer one, nor one already tried MAX_ATTEMPTS times.
 *
 * Usage: node scripts/ci-mac-retry.js <run id>   (GITHUB_REPOSITORY and GH_TOKEN set)
 */
const { execFileSync } = require("child_process");

// The first try and three reruns.
const MAX_ATTEMPTS = 4;
const NO_RUNNER = /not acquired by Runner/i;

const passed = (job) => ["success", "skipped"].includes(job.conclusion);
const neverStarted = (job) =>
  job.conclusion === "cancelled" &&
  !job.runner_name &&
  Array.isArray(job.steps) &&
  job.steps.length === 0 &&
  job.notes.some((note) => NO_RUNNER.test(note));

/** `jobs` are GitHub's, each with `notes`: its annotations' messages. */
function decide({ run, jobs, newestRunId }) {
  const failed = jobs.filter((job) => !passed(job));
  if (failed.length === 0) return { rerun: false, why: "every job passed" };
  const real = failed.filter((job) => !neverStarted(job));
  if (real.length > 0) {
    return {
      rerun: false,
      why: `not a Mac shortage: ${real.map((job) => job.name).join(", ")}`
    };
  }
  if (newestRunId !== run.id) {
    return { rerun: false, why: "a newer run has replaced this one" };
  }
  if (run.run_attempt >= MAX_ATTEMPTS) {
    return {
      rerun: false,
      why: `GitHub had no Mac free ${run.run_attempt} times; rerun it by hand later`
    };
  }
  return {
    rerun: true,
    why: `GitHub had no Mac free for ${failed.map((job) => job.name).join(", ")}`
  };
}

function main(runId, repo) {
  const api = (path, ...flags) =>
    JSON.parse(
      execFileSync("gh", ["api", ...flags, `repos/${repo}/${path}`], {
        encoding: "utf8"
      })
    );
  const run = api(`actions/runs/${runId}`);
  const { jobs } = api(
    `actions/runs/${runId}/attempts/${run.run_attempt}/jobs?per_page=100`
  );
  for (const job of jobs) {
    job.notes = passed(job)
      ? []
      : api(`check-runs/${job.id}/annotations`).map((note) => note.message);
  }
  const branch = encodeURIComponent(run.head_branch);
  const newest = api(
    `actions/workflows/${run.workflow_id}/runs?branch=${branch}&event=${run.event}&per_page=1`
  ).workflow_runs[0];
  const { rerun, why } = decide({ run, jobs, newestRunId: newest?.id });
  console.log(`${rerun ? "Rerunning" : "Not rerunning"}: ${why}`);
  if (rerun) {
    execFileSync("gh", [
      "api",
      "--method",
      "POST",
      `repos/${repo}/actions/runs/${runId}/rerun-failed-jobs`
    ]);
  }
}

if (require.main === module)
  main(process.argv[2], process.env.GITHUB_REPOSITORY);

module.exports = { decide, MAX_ATTEMPTS };
