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
 * For the test org (ci-org.yml, rule CI-14) it says whether a new commit on a pull request may
 * stand on an earlier run of the same pull request: one that deployed and ran every Apex test, on
 * files that differ from these only where the test org never looks (ci-pr-category.js's `docs`).
 *
 * Usage: node scripts/ci-once.js <workflow file name, such as ci.yml>
 *        node scripts/ci-once.js org   (also PR_NUMBER, HEAD_REF, GITHUB_RUN_ID)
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

const ORG_WORKFLOW = "ci-org.yml";
const ORG_JOB = "Scratch org deploy and Apex tests";
// Steps of that job that say what it really did: a job that only passed says neither.
const ORG_STEPS = ["Deploy", "Every Apex test ran"];

/** A commit's or tree's files, path to contents (and mode); throws when GitHub's list is not whole. */
function filesOf(api, tree) {
  const answer = api(`git/trees/${tree}?recursive=1`);
  if (answer.truncated !== false) throw new Error("could not list every file");
  return new Map(
    answer.tree
      .filter((entry) => entry.type !== "tree")
      .map((entry) => [entry.path, `${entry.mode} ${entry.sha}`])
  );
}

const differing = (a, b) =>
  [...new Set([...a.keys(), ...b.keys()])].filter((f) => a.get(f) !== b.get(f));

function decideOrg({ env, api, categorize }) {
  const none = (why) => ({ reuse: false, why });
  if (env.GITHUB_EVENT_NAME !== "pull_request")
    return none("not a pull request");
  if (env.GITHUB_RUN_ATTEMPT !== "1") {
    return none("run again by hand, so everything runs");
  }
  const repo = env.GITHUB_REPOSITORY;
  const pr = Number(env.PR_NUMBER);
  const { workflow_runs: runs } = api(
    `actions/workflows/${ORG_WORKFLOW}/runs?event=pull_request&status=success&branch=${encodeURIComponent(env.HEAD_REF)}&per_page=30`
  );
  if (!runs.length) return none("no earlier passing run of this pull request");
  const current = api(`git/commits/${env.GITHUB_SHA}`);
  const now = filesOf(api, current.tree.sha);
  const workflow = `.github/workflows/${ORG_WORKFLOW}`;
  const seen = [];
  for (const run of runs) {
    const tested = testedBy(run);
    if (String(run.id) === env.GITHUB_RUN_ID || !tested || tested.pr !== pr)
      continue;
    if (!ours(run, { repo, workflow: ORG_WORKFLOW })) continue;
    const commit = api(`git/commits/${tested.sha}`);
    if (commit.parents.length !== 2 || commit.parents[1].sha !== run.head_sha) {
      seen.push(`run ${run.id} names a commit that isn't its own merge`);
      continue;
    }
    const job = jobsOf(api, run.id).find((j) => j.name === ORG_JOB);
    const did = (name) =>
      job?.steps?.some((s) => s.name === name && s.conclusion === "success");
    if (job?.conclusion !== "success" || !ORG_STEPS.every(did)) {
      seen.push(`run ${run.id} did not deploy and run every Apex test`);
      continue;
    }
    // The run's own name says what it tested, and the pull request wrote the workflow that names it:
    // so its own commit's copy of that workflow must be the one judged now.
    const own = api(`git/commits/${run.head_sha}`);
    if (filesOf(api, own.tree.sha).get(workflow) !== now.get(workflow)) {
      seen.push(`run ${run.id} ran another copy of ${ORG_WORKFLOW}`);
      continue;
    }
    const changed = differing(filesOf(api, commit.tree.sha), now);
    const judged = changed.length ? categorize(changed) : { category: "docs" };
    if (judged.category !== "docs") {
      seen.push(`since run ${run.id}, ${judged.reason}`);
      // An older run tested files further from these; only the newest full one is asked about.
      break;
    }
    return {
      reuse: true,
      run: run.id,
      why: `no Apex run again: run ${run.id} deployed and passed every Apex test on commit ${tested.sha} (the pull request's ${run.head_sha}), and ${changed.length ? `the ${changed.length} file(s) changed since never reach the test org` : "no file has changed since"}: ${run.html_url}`
    };
  }
  return none(
    seen.length
      ? seen.join("; ")
      : "no earlier run of this pull request says what it tested"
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

function orgMain() {
  let result;
  try {
    // Beside this file, so both come from the base branch (ci-org.yml).
    const { categorize } = require("./ci-pr-category");
    result = decideOrg({
      env: process.env,
      api: github(process.env.GITHUB_REPOSITORY),
      categorize
    });
  } catch (e) {
    result = {
      reuse: false,
      why: `could not tell (${e.message.split("\n")[0]})`
    };
  }
  console.log(`reuse=${result.reuse ? "yes" : "no"}`);
  console.log(`why=${result.why.replace(/[\r\n]/g, " ")}`);
}

function main(workflow) {
  if (workflow === "org") return orgMain();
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

module.exports = {
  decide,
  decideOrg,
  filesOf,
  testedBy,
  ours,
  jobsOf,
  github,
  RUN_NAME
};
