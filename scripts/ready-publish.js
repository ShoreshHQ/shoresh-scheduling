/**
 * Puts a full pass of `npm run ready` on GitHub as a commit status, so GitHub runs only what this
 * computer didn't (docs/ci-setup.md, rule CI-15; ready-record.js holds the words).
 *
 *   npm run ready -- --push      pushes this branch: the commit first, to a throwaway wip/ branch
 *                                (no check starts from one), then its record, then the branch, so
 *                                the run the push starts finds the record
 *   npm run ready -- --publish   only the record, for a commit GitHub already has
 *
 * Refused (exit 2) without a pass by this copy of ready, on these files and today's main.
 *
 * After a quick run (`npm run ready -- --quick`) --push pushes the branch and sets no record, so
 * GitHub runs everything.
 *
 * Some checks read the pull request's text (--pr-body <file>). --push and --publish run them here
 * first, in seconds, and refuse if one fails. So does --push for a batch while GitHub's last
 * batches were slow or main's nightly run is red (pace.js).
 */
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const record = require("./ready-record");

/**
 * What a check that reads the pull request's text says against this one, or "". The checks are
 * ready's own: each of its quick pieces whose command is handed the text.
 */
function textRefusal(root, { main, prBody, pieces }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ready-text-"));
  try {
    const quick = pieces({ root, main, prBody, tmp, seconds: [] }).filter(
      (piece) => !piece.heavy && piece.steps
    );
    for (const piece of quick) {
      for (const [cmd, args, options] of piece.steps([piece.kind])) {
        if (options?.env?.PR_BODY === undefined) continue;
        if (!fs.existsSync(path.resolve(root, args[0]))) continue;
        const ran = spawnSync(cmd, args, {
          cwd: root,
          env: { ...process.env, ...options.env },
          encoding: "utf8",
          timeout: 120000
        });
        if (ran.status !== 0)
          return `the check "${piece.kind}" needs the pull request's text to say more (--pr-body <file>):\n${ran.stdout || ""}${ran.stderr || ""}`;
      }
    }
    return "";
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Why this commit's record may not be published, or the record. */
function published(root, { git, version, recordDir, flag }) {
  if (git("status", "--porcelain") !== "")
    return { why: "the tree isn't clean: commit (or remove) every change" };
  const tree = git("rev-parse", "HEAD^{tree}");
  let pass;
  try {
    pass = JSON.parse(
      fs.readFileSync(path.join(recordDir, "pass", `${tree}.json`), "utf8")
    );
  } catch {
    pass = null;
  }
  if (pass?.tree !== tree || !pass.finished || pass.version !== version)
    return {
      why: "there is no pass for these files: npm run ready -- --quick"
    };
  if (pass.base !== "main")
    return {
      why: `its pass is stacked on ${pass.base}: npm run ready -- --base main`
    };
  const parts = pass.parts || [];
  if (flag === "--publish" && !parts.length)
    return { why: "nothing GitHub would run passed whole here" };
  const main = git("ls-remote", "origin", "refs/heads/main").split(/\s/)[0];
  if (main !== pass.main)
    return {
      why: "main has moved since: git merge origin/main, then npm run ready -- --quick"
    };
  return { tree, main, parts };
}

function main(flag, root, options) {
  const { version, recordDir, bodyFile, pieces } = options;
  const run = (cmd, args, stdio = ["ignore", "pipe", "pipe"]) =>
    (
      execFileSync(cmd, args, {
        cwd: root,
        encoding: "utf8",
        stdio,
        maxBuffer: 16 * 1024 * 1024,
        timeout: 300000
      }) || ""
    ).trim();
  const git = (...args) => run("git", args);
  const push = (spec) =>
    run("git", ["push", "origin", spec], ["ignore", "inherit", "inherit"]);
  const refuse = (why) => {
    console.log(`Not done: ${why}.`);
    return 2;
  };
  const sha = git("rev-parse", "HEAD");
  const repo = () =>
    /([^/:]+\/[^/:]+?)(\.git)?$/.exec(git("remote", "get-url", "origin"))[1];
  const gh = (at, ...more) =>
    run("gh", ["api", ...more, `repos/${repo()}/${at}`]);
  const prBody = bodyFile ? fs.readFileSync(bodyFile, "utf8") : "";
  const readText = (main) => textRefusal(root, { main, prBody, pieces });
  let branch = "";
  if (flag === "--push") {
    branch = git("rev-parse", "--abbrev-ref", "HEAD");
    if (["HEAD", "main"].includes(branch) || branch.startsWith("wip/"))
      return refuse(
        "only a branch of its own is pushed this way, not main or wip/"
      );
  }
  const answer = published(root, { git, version, recordDir, flag });
  if (answer.why) return refuse(answer.why);
  const unsaid = readText(answer.main);
  if (unsaid) return refuse(unsaid);
  if (branch.startsWith("batch/")) {
    const { tooSlow, redNight } = require("./pace");
    for (const ask of [tooSlow, redNight]) {
      let why = "";
      try {
        why = ask((at) => gh(at), prBody);
      } catch (e) {
        console.log(
          `Couldn't ask GitHub about its last runs (${ask.name}): ${e.message.split("\n")[0]}`
        );
      }
      if (why) return refuse(why);
    }
  }
  if (!answer.parts.length) {
    push(`${sha}:refs/heads/${branch}`);
    console.log(
      `Pushed ${branch}: ${sha}. GitHub runs all that no earlier full pass of this commit covers.`
    );
    return 0;
  }

  const there = () => {
    try {
      return JSON.parse(gh(`commits/${sha}`)).sha === sha;
    } catch {
      return false;
    }
  };
  const known = there();
  if (!known && !branch)
    return refuse(
      "GitHub doesn't have this commit yet: npm run ready -- --push"
    );
  const first = known ? "" : `wip/ready-${sha.slice(0, 12)}`;
  // Ctrl-C ends the command under way, which throws, so the throwaway branch still goes.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.on(signal, () => {});
  try {
    if (first) push(`${sha}:refs/heads/${first}`);
    const description = record.describe(answer);
    gh(
      `statuses/${sha}`,
      ...["--method", "POST", "-f", "state=success"],
      ...["-f", `context=${record.CONTEXT}`],
      ...["-f", `description=${description}`]
    );
    const seen = JSON.parse(gh(`commits/${sha}/statuses?per_page=100`));
    if (!seen.some((status) => status.description === description))
      throw new Error("GitHub took the record but doesn't show it yet");
    if (branch) push(`${sha}:refs/heads/${branch}`);
  } finally {
    if (first) {
      try {
        gh(`git/refs/heads/${first}`, "--method", "DELETE");
      } catch {
        console.log(
          `Couldn't delete ${first} on GitHub: if it is there, delete it.`
        );
      }
    }
  }
  const missing = Object.keys(record.PARTS).filter(
    (part) => !answer.parts.includes(part)
  );
  console.log(
    `${branch ? `Pushed ${branch}` : "Recorded"}: ${sha} stands on this computer's full check for: ${answer.parts.join(", ")}.`
  );
  if (missing.length)
    console.log(
      `GitHub still runs, not passed whole here: ${missing.join(", ")}.`
    );
  const own = git("diff", "--name-only", "--no-renames", answer.main, sha)
    .split("\n")
    .filter((file) => file && !record.trusted(file));
  if (own.length)
    console.log(
      `But GitHub runs everything: this change edits files that may decide how checks run (${own.join(", ")}).`
    );
  return 0;
}

module.exports = { main };
