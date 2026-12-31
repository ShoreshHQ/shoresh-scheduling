#!/usr/bin/env node
/**
 * Says whether a push to main may skip a workflow's work, because that same workflow already
 * passed on identical files as a pull request (docs/ci-setup.md, rule CI-12).
 *
 * Proof, all from GitHub's own records: the pushed commit is a merge; a pull_request run of this
 * workflow file, in this repository, for the merged head, finished with success and no job left
 * out (but one a record stands in for, below); and the commit that run tested (its run name starts "tests <sha>", `run-name` in the
 * workflow) is a merge of that head whose tree is the pushed commit's tree. A tree is every file's
 * contents, so the same tree is the same files.
 *
 * Anything else, a question GitHub doesn't answer included, prints `skip=no`: everything runs.
 *
 * On a pull request to main, and that push, it also says which parts a full check recorded on the
 * commit before the push stands in for (`standing`; ready-record.js, rule CI-15).
 *
 * For the test org (ci-org.yml, rule CI-14) it says whether a new commit on a pull request may
 * stand on an earlier run of the same pull request: one that deployed and ran every Apex test, on
 * files that differ from these only where the test org never looks (ci-pr-category.js's `docs`).
 *
 * Usage: node scripts/ci-once.js <workflow file name, such as ci.yml>
 *        node scripts/ci-once.js org   (also PR_NUMBER, HEAD_REF, GITHUB_RUN_ID)
 * (GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_RUN_ATTEMPT, GITHUB_SHA, GITHUB_REPOSITORY, GH_TOKEN; on a
 * pull request HEAD_SHA and HEAD_REPO)
 * Prints `skip=<yes|no>`, `run=<id>`, `why=<...>`, `parts=<...>` and `record=<...>` (for $GITHUB_OUTPUT).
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

/**
 * The parts of the checks that a full `ready`, recorded on the head commit, stands in for: none
 * unless someone who can write here recorded it on these very files, on the main tested here, and
 * the change touches only product code, its tests and words (ready-record.js, `trusted`).
 */
function standing({ env, api, record }) {
  const none = (why) => ({ parts: [], why });
  const push =
    env.GITHUB_EVENT_NAME === "push" && env.GITHUB_REF === "refs/heads/main";
  if (!push && env.GITHUB_EVENT_NAME !== "pull_request")
    return none("not a pull request, nor its merge");
  if (env.GITHUB_RUN_ATTEMPT !== "1")
    return none("run again by hand, so everything runs");
  if (!push && env.HEAD_REPO !== env.GITHUB_REPOSITORY)
    return none("the pull request comes from another repository");
  const tested = api(`git/commits/${env.GITHUB_SHA}`);
  const [main, head] = tested.parents.map((parent) => parent.sha);
  if (tested.parents.length !== 2 || (!push && head !== env.HEAD_SHA))
    return none("not the merge of this pull request's newest commit");
  const [status] = api(`commits/${head}/statuses?per_page=100`)
    .filter((one) => one.context === record.CONTEXT)
    .sort((a, b) => b.id - a.id);
  if (!status) return none(`no full check is recorded on commit ${head}`);
  const said = status.state === "success" && record.parse(status.description);
  if (!said) return none(`the record on commit ${head} isn't one to go by`);
  const files = tested.tree.sha;
  if (
    said.tree !== files ||
    api(`git/commits/${head}`).tree.sha !== files ||
    said.main !== main
  )
    return none("the record is of other files, or main has moved since");
  if (
    status.creator?.type !== "User" ||
    !["admin", "write"].includes(
      api(`collaborators/${status.creator.login}/permission`).permission
    )
  )
    return none("the record wasn't set by a person who can write here");
  const own = differing(filesOf(api, main), filesOf(api, files)).filter(
    (file) => !record.trusted(file)
  );
  if (own.length)
    return none(
      `this change edits files that may decide how checks run (${own.join(", ")})`
    );
  return {
    parts: said.parts,
    why: `it passed in the full check recorded before the push on commit ${head} (files ${files}, main ${main})`
  };
}

function decide({ env, workflow, api, leftOut = [] }) {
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
    } else if (
      jobsOf(api, run.id).some(
        (j) =>
          j.conclusion !== "success" &&
          !(j.conclusion === "skipped" && leftOut.includes(j.name))
      )
    ) {
      seen.push(`run ${run.id} left a job out`);
    } else {
      return {
        skip: true,
        run: run.id,
        why: `run ${run.id} (pull request #${tested.pr}) passed every job${leftOut.length ? ", or stood on the recorded full check," : ""} on these same files (commit ${tested.sha}, tree ${pushed.tree.sha}): ${run.html_url}`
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

/** `api` that asks each question once, a refused one too. */
function asked(api) {
  const answers = new Map();
  return (path) => {
    if (!answers.has(path)) {
      try {
        answers.set(path, { value: api(path) });
      } catch (error) {
        answers.set(path, { error });
      }
    }
    const { value, error } = answers.get(path);
    if (error) throw error;
    return value;
  };
}

function main(workflow) {
  if (workflow === "org") return orgMain();
  const env = process.env;
  const api = asked(github(env.GITHUB_REPOSITORY));
  const couldNot = (e) => `could not tell (${e.message.split("\n")[0]})`;
  let stands = { parts: [], why: "" };
  let leftOut = [];
  try {
    // Beside this file, so both come from main (ci.yml). Not needed for the test org.
    const record = require("./ready-record");
    stands = standing({ env, api, record });
    leftOut = record.leftOut(stands.parts, workflow);
  } catch (e) {
    stands.why = couldNot(e);
  }
  let result;
  try {
    result = decide({ env, workflow, api, leftOut });
  } catch (e) {
    result = no(couldNot(e));
  }
  const line = (text) => text.replace(/[\r\n]/g, " ");
  console.log(`skip=${result.skip ? "yes" : "no"}`);
  console.log(`run=${result.skip ? result.run : ""}`);
  console.log(`why=${line(result.why)}`);
  console.log(`parts=${stands.parts.join(" ")}`);
  console.log(`record=${line(stands.why)}`);
}

if (require.main === module) main(process.argv[2]);

module.exports = {
  decide,
  standing,
  decideOrg,
  filesOf,
  testedBy,
  ours,
  jobsOf,
  github,
  RUN_NAME
};
