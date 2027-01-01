/**
 * Puts a full pass of `npm run ready` on GitHub as a commit status, so GitHub runs only what this
 * computer didn't (docs/ci-setup.md, rule CI-15; ready-record.js holds the words).
 *
 *   npm run ready -- --push      pushes this branch: the commit first, to a throwaway wip/ branch
 *                                (no check starts from one), then its record, then the branch, so
 *                                the run the push starts finds the record
 *   npm run ready -- --publish   only the record, for a commit GitHub already has
 *
 * Refused (exit 2) without a full pass by this copy of ready, on these files and today's main.
 *
 * The full check can run on a cloud machine instead (scripts/cloud-ready.js):
 *
 *   npm run ready -- --to-cloud    pushes HEAD to wip/check-<12>, for the cloud to check
 *   npm run ready -- --from-cloud  takes its pass from wip/pass-<12>, keeps it where a local pass
 *                                  is kept, and deletes the check's branches (a failed run's too,
 *                                  wip/fail-<12>)
 *
 * Some checks read the pull request's text (--pr-body <file>). --to-cloud, --push and --publish
 * run them here first, in seconds, and refuse if one fails; --from-cloud does when given the text.
 * --to-cloud sends it on wip/text-<12>, for the cloud's ready: public from that moment. Which
 * commits each branch sent is kept in this clone's git config, so only those are cleared away.
 *
 * Anyone who can write here could make that pass by hand, as they could set the status. It is read
 * as data: nothing in it is run, or becomes a path or a git argument.
 */
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const record = require("./ready-record");

const CLOUD = {
  check: "wip/check-",
  pass: "wip/pass-",
  file: "pass.json",
  text: "wip/text-",
  body: "pr-body.md",
  fail: "wip/fail-",
  report: "failed.txt"
};

/** A commit holding only `file` as `name`, on top of `parent` when there is one. */
function holding(root, file, name, message, parent = "") {
  const who = { NAME: "Cloud ready", EMAIL: "noreply@anthropic.com" };
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: who.NAME,
    GIT_AUTHOR_EMAIL: who.EMAIL,
    GIT_COMMITTER_NAME: who.NAME,
    GIT_COMMITTER_EMAIL: who.EMAIL
  };
  const git = (args, input) =>
    execFileSync("git", args, {
      cwd: root,
      env,
      input,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"]
    }).trim();
  const blob = git(["hash-object", "-w", file]);
  const tree = git(["mktree"], `100644 blob ${blob}\t${name}\n`);
  return git([
    "commit-tree",
    tree,
    "-m",
    message,
    ...(parent ? ["-p", parent] : [])
  ]);
}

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

const text = (value) => typeof value === "string";
const texts = (value) => Array.isArray(value) && value.every(text);
/** Every field of a record of ready's, and no other. */
const FIELDS = {
  tree: text,
  commit: text,
  version: text,
  main: text,
  base: text,
  finished: text,
  passed: texts,
  parts: Array.isArray,
  notChecked: texts,
  system: (value) =>
    Object.keys(value || {})
      .sort()
      .join() === "arch,node,platform" && Object.values(value).every(text)
};

/** Why a cloud machine's record may not be taken for HEAD, or "". */
function unfit(pass, { tree, sha, main, versionOf }) {
  if (Object.getPrototypeOf(pass ?? "") !== Object.prototype)
    return "the record can't be read";
  if (pass.parts !== undefined && !Array.isArray(pass.parts))
    return "it names parts that are no list";
  const names = Object.keys(pass).sort().join();
  if (
    names !== Object.keys(FIELDS).sort().join() ||
    !Object.entries(FIELDS).every(([name, fits]) => fits(pass[name]))
  )
    return "its fields aren't those of a record";
  if (!pass.parts.every((p) => text(p) && Object.hasOwn(record.PARTS, p)))
    return "it names a part there is none of";
  if (pass.parts.some((part) => part.endsWith("-mac")))
    return "it claims a Mac's part, which a cloud machine can't run";
  if (pass.system.platform !== "linux") return "it isn't from a Linux machine";
  if (pass.tree !== tree) return "it is of other files than HEAD's";
  if (pass.commit !== sha) return "it was made on another commit";
  if (pass.base !== "main") return "its pass is stacked, not on main";
  if (Number.isNaN(Date.parse(pass.finished))) return "it isn't finished";
  if (pass.version !== versionOf(pass.system))
    return "another version of ready made it";
  if (pass.main !== main)
    return "main has moved since: git merge origin/main, then --to-cloud again";
  return "";
}

/** Why this commit's record may not be published, or the record. */
function published(root, { git, version, recordDir }) {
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
    return { why: "there is no full pass for these files: npm run ready" };
  if (pass.base !== "main")
    return {
      why: `its pass is stacked on ${pass.base}: npm run ready -- --base main`
    };
  if (!pass.parts?.length)
    return { why: "nothing GitHub would run passed whole here" };
  const main = git("ls-remote", "origin", "refs/heads/main").split(/\s/)[0];
  if (main !== pass.main)
    return {
      why: "main has moved since: git merge origin/main, then npm run ready"
    };
  return { tree, main, parts: pass.parts };
}

function main(flag, root, options) {
  const { version, versionOf, recordDir, bodyFile, pieces } = options;
  const run = (cmd, args, stdio = ["ignore", "pipe", "pipe"]) =>
    (
      execFileSync(cmd, args, {
        cwd: root,
        encoding: "utf8",
        stdio,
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
  const remoteMain = () =>
    git("ls-remote", "origin", "refs/heads/main").split(/\s/)[0];
  const drop = (name) => {
    try {
      gh(`git/refs/heads/${name}`, "--method", "DELETE");
    } catch {
      console.log(`Couldn't delete ${name} on GitHub: delete it.`);
    }
  };
  /** The wip branches of checks and passes now on the remote, name to commit. */
  const cloudBranches = () =>
    new Map(
      git(
        "ls-remote",
        "origin",
        `refs/heads/${CLOUD.check}*`,
        `refs/heads/${CLOUD.pass}*`,
        `refs/heads/${CLOUD.text}*`,
        `refs/heads/${CLOUD.fail}*`
      )
        .split("\n")
        .filter(Boolean)
        .map((line) => line.split("\t"))
        .map(([commit, ref]) => [ref.slice("refs/heads/".length), commit])
    );
  const isAncestor = (of) => {
    try {
      git("merge-base", "--is-ancestor", of, sha);
      return true;
    } catch {
      return false;
    }
  };
  const prBody = bodyFile ? fs.readFileSync(bodyFile, "utf8") : "";
  const readText = (main) => textRefusal(root, { main, prBody, pieces });
  const short = sha.slice(0, 12);
  const check = CLOUD.check + short;
  const passName = CLOUD.pass + short;
  const textName = CLOUD.text + short;
  const failName = CLOUD.fail + short;

  if (flag === "--to-cloud") {
    if (git("status", "--porcelain") !== "")
      return refuse("the tree isn't clean: commit (or remove) every change");
    git("fetch", "--quiet", "origin", "main");
    const main = remoteMain();
    if (git("rev-parse", "--abbrev-ref", "HEAD") === "main" || sha === main)
      return refuse("main itself isn't checked this way");
    if (!isAncestor(main))
      return refuse("main isn't merged in: git merge origin/main");
    const unsaid = readText(main);
    if (unsaid) return refuse(unsaid);
    // What this branch sent before goes: a failed run's, or a pass main has moved past. Only
    // that: another branch's commit under this one may be running now. An old pass of this very
    // commit goes too, so --from-cloud can't take it for the new run's.
    const there = cloudBranches();
    const branch = git("rev-parse", "--abbrev-ref", "HEAD");
    const key = branch === "HEAD" ? "" : `branch.${branch}.readysent`;
    let sent = [];
    try {
      if (key) sent = git("config", "--get-all", key).split("\n");
    } catch {
      // nothing sent from it yet
    }
    // A new branch first sends its parent's commit: that run is the parent's to clear.
    let others = [];
    try {
      others = git("config", "--get-regexp", "\\.readysent$")
        .split("\n")
        .filter((line) => !line.startsWith(`${key} `));
    } catch {
      // no branch has sent anything
    }
    for (const commit of sent) {
      if (!/^[0-9a-f]{40}$/.test(commit) || commit === sha) continue;
      if (others.some((line) => line.endsWith(` ${commit}`))) continue;
      const { check: c, pass: p, text: t, fail: f } = CLOUD;
      for (const kind of [c, p, t, f]) {
        const its = kind + commit.slice(0, 12);
        if (there.has(its)) drop(its);
      }
    }
    for (const name of [passName, textName, failName])
      if (there.has(name)) drop(name);
    if (key) git("config", "--replace-all", key, sha);
    // Before the commit, so the cloud never finds the one without the other.
    if (bodyFile) {
      const made = holding(root, bodyFile, CLOUD.body, `text for ${sha}`);
      push(`${made}:refs/heads/${textName}`);
    }
    push(`${sha}:refs/heads/${check}`);
    console.log(
      `Sent ${sha}. Start the cloud task on ${check}; when it says PASSED: npm run ready -- --from-cloud`
    );
    return 0;
  }

  if (flag === "--from-cloud") {
    if (git("status", "--porcelain") !== "")
      return refuse("the tree isn't clean: commit (or remove) every change");
    const there = cloudBranches();
    if (!there.has(passName))
      return refuse(
        `there is no pass of ${sha} on ${passName}: the cloud run hasn't passed (ask it for its status)`
      );
    git("fetch", "--quiet", "origin", `refs/heads/${passName}`);
    let pass = null;
    try {
      pass = JSON.parse(git("show", `FETCH_HEAD:${CLOUD.file}`));
    } catch {
      // half written, too big or not there
    }
    const tree = git("rev-parse", "HEAD^{tree}");
    const why = unfit(pass, { tree, sha, main: remoteMain(), versionOf });
    if (why) return refuse(why);
    if (bodyFile) {
      git("fetch", "--quiet", "origin", "main");
      const unsaid = readText(pass.main);
      if (unsaid) return refuse(unsaid);
    }
    const to = path.join(recordDir, "pass", `${tree}.json`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    // Under this computer's own version of ready, so the push block and --push take it.
    fs.writeFileSync(
      `${to}.new`,
      JSON.stringify({ ...pass, version, from: "cloud" }, null, 1)
    );
    fs.renameSync(`${to}.new`, to);
    for (const name of [check, passName, textName, failName])
      if (there.has(name)) drop(name);
    console.log(
      `The cloud's pass of ${sha} is recorded (${pass.parts.join(", ") || "no part whole"}). Push it with: npm run ready -- --push`
    );
    return 0;
  }

  let branch = "";
  if (flag === "--push") {
    branch = git("rev-parse", "--abbrev-ref", "HEAD");
    if (["HEAD", "main"].includes(branch) || branch.startsWith("wip/"))
      return refuse(
        "only a branch of its own is pushed this way, not main or wip/"
      );
  }
  const answer = published(root, { git, version, recordDir });
  if (answer.why) return refuse(answer.why);
  const unsaid = readText(answer.main);
  if (unsaid) return refuse(unsaid);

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

module.exports = { CLOUD, holding, main };
