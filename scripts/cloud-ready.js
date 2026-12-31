#!/usr/bin/env node
/**
 * The long check, `npm run ready`, on a cloud machine instead of the shared Mac
 * (docs/ci-setup.md, "Ready on a cloud machine"). Run there, from a fresh clone:
 *
 *   node scripts/cloud-ready.js start wip/check-<12 of the sha>   checks that commit out, sets the
 *                                      machine up and runs ready, in the background
 *   node scripts/cloud-ready.js status [--wait <minutes>]         exit 3 still running, 0 passed,
 *                                      1 failed, 2 nothing was started
 *
 * Only a full pass pushes anything: wip/pass-<12>, one commit holding the record ready wrote, for
 * `npm run ready -- --from-cloud` on the Mac.
 */
const { execFileSync, spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { CLOUD } = require("./ready-publish");

const root = process.cwd();
const git = (args, options = {}) =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    ...options
  }).trim();
const home = () =>
  path.resolve(root, git(["rev-parse", "--git-dir"]), "cloud-ready");
const at = (name) => path.join(home(), name);
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
const writeJson = (file, value) => {
  fs.writeFileSync(`${file}.new`, JSON.stringify(value));
  fs.renameSync(`${file}.new`, file);
};

/** When the process `pid` started, or "" when it has ended: a number is used again. */
function born(pid) {
  const ps = spawnSync("ps", ["-o", "stat=", "-o", "lstart=", "-p", `${pid}`], {
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC", LC_ALL: "C" }
  });
  const [stat = "", ...started] = (ps.stdout || "").trim().split(/\s+/);
  return stat.startsWith("Z") ? "" : started.join(" ");
}

/** What the run started last says now; null when none was started. */
function now() {
  const run = readJson(at("state.json"));
  if (!run) return null;
  const alive = born(run.pid) === run.born && run.born !== "";
  // Read after asking: a run that has just ended wrote its result first.
  const result = readJson(at("result.json"));
  if (result) return { ...run, ...result };
  return alive
    ? { ...run, running: true }
    : { ...run, why: "the run stopped without a result: start it again" };
}

const log = () => {
  try {
    return fs.readFileSync(at("log"), "utf8").split("\n");
  } catch {
    return [];
  }
};

/** The lines of a failed run's output that say what failed. */
function failures(lines) {
  const picked = [];
  let listing = false;
  for (const line of lines) {
    if (/^(FAILED \(|Not checked here:|Not run:|Not ready)/.test(line)) {
      listing = line.endsWith(":");
      picked.push(line);
    } else if (listing && line.startsWith("  - ")) picked.push(line);
    else listing = false;
  }
  const broke = lines.filter((l) => /^\s*(✖|●|not ok)|\bError:/.test(l));
  return [...broke.slice(0, 40), ...picked, "", ...lines.slice(-15)].map((l) =>
    l.slice(0, 300)
  );
}

function start(branch) {
  const name = new RegExp(`^${CLOUD.check}([0-9a-f]{12})$`).exec(branch || "");
  const refuse = (why) => {
    console.log(`Not started: ${why}.`);
    return 2;
  };
  if (!name) return refuse(`name the branch: ${CLOUD.check}<12 of the sha>`);
  if (now()?.running) return refuse("a run is still going: ask for its status");
  if (git(["status", "--porcelain"]) !== "")
    return refuse("this clone has changes of its own");
  git(["fetch", "--quiet", "origin", `refs/heads/${branch}`]);
  const sha = git(["rev-parse", "FETCH_HEAD"]);
  if (!sha.startsWith(name[1]))
    return refuse(`${branch} holds ${sha}, not the commit it is named for`);
  git(["checkout", "--quiet", "--detach", sha]);
  fs.rmSync(home(), { recursive: true, force: true });
  fs.mkdirSync(home(), { recursive: true });
  const out = fs.openSync(at("log"), "w");
  const child = spawn(process.execPath, [__filename, "run", sha], {
    cwd: root,
    detached: true,
    stdio: ["ignore", out, out]
  });
  child.unref();
  writeJson(at("state.json"), {
    sha,
    pid: child.pid,
    born: born(child.pid),
    began: Date.now()
  });
  console.log(
    `Started on ${sha}. Ask: node scripts/cloud-ready.js status --wait 9`
  );
  return 0;
}

/** Sets this machine up as ci.yml sets GitHub's, runs ready, and pushes its record. */
function work(sha) {
  const pin = (name) => {
    const found = new RegExp(`${name}@([\\d.]+)`).exec(
      fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8")
    );
    if (!found) throw new Error(`ci.yml names no version of ${name}`);
    return `${name}@${found[1]}`;
  };
  const env = {
    ...process.env,
    PATH: `${process.env.PATH}:${path.join(os.homedir(), ".cargo/bin")}`
  };
  const step = (cmd, args, dir = "") => {
    console.log(`\n$ ${cmd} ${args.join(" ")}`);
    const ran = spawnSync(cmd, args, {
      cwd: path.join(root, dir),
      env,
      stdio: "inherit"
    });
    if (ran.status !== 0)
      throw new Error(`${cmd} ${args.join(" ")} ${dir} failed`);
  };
  if (git(["rev-parse", "--is-shallow-repository"]) === "true")
    step("git", ["fetch", "--quiet", "--unshallow", "origin"]);
  step("git", [
    "fetch",
    "--quiet",
    "origin",
    "+refs/heads/main:refs/remotes/origin/main"
  ]);
  step("npm", ["ci"]);
  step("npm", ["ci"], "cloudflare");
  step("rustup", ["toolchain", "install"], "core");
  step("npm", ["install", "--global", pin("@salesforce/cli")]);
  step("sf", ["plugins", "install", pin("code-analyzer")]);

  const tree = git(["rev-parse", "HEAD^{tree}"]);
  const record = path.resolve(
    root,
    git(["rev-parse", "--git-common-dir"]),
    "ready/pass",
    `${tree}.json`
  );
  // An earlier run's record of these files must not pass for this one's.
  fs.rmSync(record, { force: true });
  step("npm", ["run", "ready"]);
  const pass = readJson(record);
  if (pass?.commit !== sha || !pass.finished)
    throw new Error("ready ended well but wrote no record of this commit");

  const blob = git(["hash-object", "-w", record]);
  const holding = git(["mktree"], {
    input: `100644 blob ${blob}\t${CLOUD.file}\n`
  });
  const who = { NAME: "Cloud ready", EMAIL: "noreply@anthropic.com" };
  const made = git(["commit-tree", holding, "-m", `ready passed on ${sha}`], {
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: who.NAME,
      GIT_AUTHOR_EMAIL: who.EMAIL,
      GIT_COMMITTER_NAME: who.NAME,
      GIT_COMMITTER_EMAIL: who.EMAIL
    }
  });
  step("git", [
    "push",
    "origin",
    `+${made}:refs/heads/${CLOUD.pass}${sha.slice(0, 12)}`
  ]);
}

function run(sha) {
  try {
    work(sha);
    writeJson(at("result.json"), { passed: true, ended: Date.now() });
    return 0;
  } catch (e) {
    console.log(e.message);
    writeJson(at("result.json"), { why: e.message, ended: Date.now() });
    return 1;
  }
}

async function status(minutes) {
  const until = Date.now() + Math.min(minutes, 9) * 60000;
  let state = now();
  while (state?.running && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 500));
    state = now();
  }
  if (!state) {
    console.log("NOT STARTED: no run here.");
    return 2;
  }
  const { sha, began, ended = Date.now() } = state;
  const took = `${Math.round((ended - began) / 60000)} min`;
  if (state.running) {
    console.log(
      `RUNNING: ${sha}, ${took} so far. Last line: ${log().filter(Boolean).at(-1)?.slice(0, 300) || "none yet"}`
    );
    return 3;
  }
  if (state.passed) {
    console.log(
      `PASSED: ${sha} in ${took}; its pass is on ${CLOUD.pass}${sha.slice(0, 12)}. On the Mac: npm run ready -- --from-cloud`
    );
    return 0;
  }
  console.log(
    [`FAILED: ${sha} after ${took}: ${state.why}`, ...failures(log())].join(
      "\n"
    )
  );
  return 1;
}

async function main([what, value, minutes]) {
  if (what === "start") return start(value);
  if (what === "run") return run(value);
  if (what === "status")
    return status(value === "--wait" ? Number(minutes) || 0 : 0);
  console.log("start wip/check-<12 of the sha> | status [--wait <minutes>]");
  return 2;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e) => {
    console.log(`Not done: ${e.message}`);
    process.exit(2);
  }
);
