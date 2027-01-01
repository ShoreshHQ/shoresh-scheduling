#!/usr/bin/env node
/**
 * The pre-push block (docs/ci-setup.md, "Ready before a push"): a branch is pushed only when
 * `npm run ready` recorded a pass for that exact commit's files and the remote's main is in it.
 * It runs no checks itself, so a push stays quick. Let through: deleting a branch, branches under
 * wip/ (unfinished work and scratch branches; no pull request is opened from one), and anything
 * that is not a branch (tags: no check on GitHub starts from one).
 *
 *   node scripts/pre-push-ready.js install   copies this file to this clone's hooks/pre-push
 *   node scripts/pre-push-ready.js remove    removes that copy
 *
 * The copy stands alone, so a worktree on an older commit runs it too. The global pre-push hook
 * ends by running it. Install and remove know their own file by the marker: ready-pre-push-block
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const MARKER = "ready-pre-push-block";
const ZERO = /^0+$/;

const git = (...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60000
  }).trim();
const succeeds = (...args) => {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
};

const MERGE =
  "merge origin/main (git fetch origin && git merge origin/main), then run: npm run ready -- --quick";

/** Why this commit may not be pushed, or "" when it may. */
function refusal(sha, { records, main }) {
  let commit;
  try {
    commit = git("rev-parse", "--verify", `${sha}^{commit}`);
  } catch {
    return "it is not a commit here";
  }
  if (!succeeds("cat-file", "-e", `${commit}:scripts/ready.js`)) {
    return `this commit is from before 'npm run ready': ${MERGE}`;
  }
  const tree = git("rev-parse", `${commit}^{tree}`);
  let record;
  try {
    record = JSON.parse(
      fs.readFileSync(path.join(records, `${tree}.json`), "utf8")
    );
  } catch {
    record = null;
  }
  if (record?.tree !== tree || !record.finished) {
    return "there is no readable passing 'npm run ready' for these files: check out this commit, run npm run ready -- --quick, and push when it says Ready";
  }
  const now = main();
  if (now === null) return "could not ask the remote where main is";
  if (now && !succeeds("merge-base", "--is-ancestor", now, commit)) {
    return `main has moved on: ${MERGE}`;
  }
  return "";
}

function check(remote, input) {
  const records = path.resolve(
    git("rev-parse", "--git-common-dir"),
    "ready",
    "pass"
  );
  let asked;
  // The remote's main as it is now, not as last fetched: "" when it has none, null when unasked.
  const main = () => {
    if (asked === undefined) {
      try {
        asked = git("ls-remote", remote, "refs/heads/main").split(/\s/)[0];
      } catch {
        asked = null;
      }
    }
    return asked;
  };
  const refused = [];
  for (const line of input.split("\n").filter(Boolean)) {
    const [, sha, ref] = line.split(" ");
    if (!sha || !ref) {
      refused.push(`${line}: not understood`);
      continue;
    }
    if (
      ZERO.test(sha) ||
      !ref.startsWith("refs/heads/") ||
      ref.startsWith("refs/heads/wip/")
    ) {
      continue;
    }
    const why = refusal(sha, { records, main });
    if (why) refused.push(`${ref.slice("refs/heads/".length)}: ${why}`);
  }
  return refused;
}

function hookFile() {
  return path.resolve(
    git("rev-parse", "--git-common-dir"),
    "hooks",
    "pre-push"
  );
}

function install() {
  const file = hookFile();
  const mine = fs.readFileSync(__filename, "utf8");
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") !== mine) {
    console.log(
      fs.readFileSync(file, "utf8").includes(MARKER)
        ? `An older copy of this hook is at ${file}: remove it first (node scripts/pre-push-ready.js remove).`
        : `A different hook is already at ${file}. Left as it is.`
    );
    return 1;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, mine);
  fs.chmodSync(file, 0o755);
  console.log(`Installed ${file}`);
  return 0;
}

function remove() {
  const file = hookFile();
  if (!fs.existsSync(file)) {
    console.log(`No hook at ${file}.`);
    return 0;
  }
  if (!fs.readFileSync(file, "utf8").includes(MARKER)) {
    console.log(`The hook at ${file} is not this one. Left as it is.`);
    return 1;
  }
  fs.rmSync(file);
  console.log(`Removed ${file}`);
  return 0;
}

function main(argv) {
  if (argv.length === 1 && argv[0] === "install") return install();
  if (argv.length === 1 && argv[0] === "remove") return remove();
  // As git's hook: the remote's name and address, and a line per branch on stdin.
  const refused = check(argv[1] || argv[0], fs.readFileSync(0, "utf8"));
  if (refused.length === 0) return 0;
  console.error(`Push refused:\n${refused.map((r) => `  - ${r}`).join("\n")}`);
  console.error(
    "To save unfinished work, push to a wip/ name: git push origin HEAD:wip/<name>"
  );
  return 1;
}

if (require.main === module) {
  let code = 1;
  try {
    code = main(process.argv.slice(2));
  } catch (e) {
    console.error(
      `Push refused: the check itself failed (${e.message.split("\n")[0]})`
    );
  }
  process.exitCode = code;
}
