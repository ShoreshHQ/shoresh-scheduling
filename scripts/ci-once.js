#!/usr/bin/env node
/**
 * Says whether a push to main may skip a workflow's work, because that same workflow already
 * passed on identical files as a pull request (docs/ci-setup.md, rule CI-12).
 *
 * Proof, all from GitHub's own records: the pushed commit is a merge; a pull_request run of this
 * workflow file, in this repository, for the merged head, finished with success and no job left
 * out; and the commit that run tested (its run name starts "tests <sha>", `run-name` in the
 * workflow) is a merge of that head whose tree is the pushed commit's tree. A tree is every file's
 * contents, so the same tree is the same files.
 *
 * Anything else, a question GitHub doesn't answer included, prints `skip=no`: everything runs.
 *
 * Usage: node scripts/ci-once.js <workflow file name, such as ci.yml>
 * (GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_RUN_ATTEMPT, GITHUB_SHA, GITHUB_REPOSITORY, GH_TOKEN)
 * Prints `skip=<yes|no>`, `run=<id>` and `why=<...>` (for $GITHUB_OUTPUT).
 */
const { execFileSync } = require("child_process");

// What a pull_request run's name starts with: the commit it tested, then its pull request. Both
// come first, so a title can't stand in for them.
const RUN_NAME = /^tests ([0-9a-f]{40}) \(#(\d+)\): /;

const no = (why) => ({ skip: false, why });

/** The pull request number and tested commit a run's name gives, or null. */
function testedBy(run) {
  const found = RUN_NAME.exec(run.display_title || "");
  return found ? { sha: found[1], pr: Number(found[2]) } : null;
}

/** Whether a run is a finished, passing pull_request run of this workflow file, from this repository. */
function ours(run, { repo, workflow }) {
  return (
    run.event === "pull_request" &&
    String(run.path || "").split("@")[0] === `.github/workflows/${workflow}` &&
    run.repository?.full_name === repo &&
    run.head_repository?.full_name === repo &&
    run.status === "completed" &&
    run.conclusion === "success"
  );
}

/** Every job of a run; throws when GitHub's list is not whole. */
function jobsOf(api, id) {
  const answer = api(`actions/runs/${id}/jobs?filter=latest&per_page=100`);
  if (!answer.jobs.length || answer.jobs.length !== answer.total_count) {
    throw new Error(`run ${id}: could not list every job`);
  }
  return answer.jobs;
}

function decide({ env, workflow, api }) {
  if (env.GITHUB_EVENT_NAME !== "push") return no("not a push to main");
  if (env.GITHUB_REF !== "refs/heads/main") return no("not a push to main");
  if (env.GITHUB_RUN_ATTEMPT !== "1") {
    return no("run again by hand, so everything runs");
  }
  const repo = env.GITHUB_REPOSITORY;
  const pushed = api(`git/commits/${env.GITHUB_SHA}`);
  if (pushed.parents.length !== 2) {
    return no("not a pull request's merge commit (a direct push)");
  }
  const head = pushed.parents[1].sha;
  const { workflow_runs: runs } = api(
    `actions/workflows/${workflow}/runs?event=pull_request&head_sha=${head}&per_page=100`
  );
  const seen = [];
  for (const run of runs) {
    if (run.head_sha !== head || !ours(run, { repo, workflow })) continue;
    const tested = testedBy(run);
    if (!tested) {
      seen.push(`run ${run.id} doesn't say what it tested`);
      continue;
    }
    const commit = api(`git/commits/${tested.sha}`);
    if (commit.parents.length !== 2 || commit.parents[1].sha !== head) {
      seen.push(`run ${run.id} names a commit that isn't its own merge`);
    } else if (commit.tree.sha !== pushed.tree.sha) {
      seen.push(`run ${run.id} tested other files`);
    } else if (jobsOf(api, run.id).some((j) => j.conclusion !== "success")) {
      seen.push(`run ${run.id} left a job out`);
    } else {
      return {
        skip: true,
        run: run.id,
        why: `run ${run.id} (pull request #${tested.pr}) passed every job on these same files (commit ${tested.sha}, tree ${pushed.tree.sha}): ${run.html_url}`
      };
    }
  }
  return no(
    seen.length
      ? seen.join("; ")
      : `no passing pull request run of ${workflow} for ${head}`
  );
}

/** GitHub's REST API for one repository, through gh. Every question has a time limit. */
const github = (repo) => (path) =>
  JSON.parse(
    execFileSync("gh", ["api", `repos/${repo}/${path}`], {
      encoding: "utf8",
      timeout: 60000,
      maxBuffer: 64 * 1024 * 1024
    })
  );

function main(workflow) {
  let result;
  try {
    result = decide({
      env: process.env,
      workflow,
      api: github(process.env.GITHUB_REPOSITORY)
    });
  } catch (e) {
    result = no(`could not tell (${e.message.split("\n")[0]})`);
  }
  console.log(`skip=${result.skip ? "yes" : "no"}`);
  console.log(`run=${result.skip ? result.run : ""}`);
  console.log(`why=${result.why.replace(/[\r\n]/g, " ")}`);
}

if (require.main === module) main(process.argv[2]);

module.exports = { decide, testedBy, ours, jobsOf, github, RUN_NAME };
