#!/usr/bin/env node
/**
 * The long check, `npm run ready`, on a cloud machine instead of the shared Mac
 * (docs/ci-setup.md, "Ready on a cloud machine"). Run there, from a fresh clone:
 *
 *   node scripts/cloud-ready.js start wip/check-<12 of the sha>   checks that commit out, sets the
 *                                      machine up and runs ready, in the background
 *   node scripts/cloud-ready.js status [--wait <minutes>]         exit 3 still running, 0 passed,
 *                                      1 failed, 2 nothing was started. A run past its time
 *                                      (MOST_HOURS) is ended by this call, and one the machine's own
 *                                      restart stopped goes on, without what it had already proved
 *
 * Only a full pass puts a record on wip/pass-<12>, for `npm run ready -- --from-cloud` on the Mac,
 * and a `status` that says FAILED puts its first line on wip/fail-<12>. A later run of the same
 * commit first puts an empty file over each (the machine may not delete).
 */
const { execFileSync, spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { CLOUD, holding } = require("./ready-publish");

/** Over twice the first full cloud run, 79 min 11 s (2026-12-31, commit b92b17dc6). */
const MOST_HOURS = 3;
/** How often a stopped run goes on: one that stops each time is no accident of the machine's. */
const MOST_RESUMES = 3;

const root = process.cwd();
const env = {
  ...process.env,
  // Only where rustup puts cargo: nothing is written there.
  // eslint-disable-next-line no-restricted-properties
  PATH: `${process.env.PATH}:${path.join(os.homedir(), ".cargo/bin")}`
};
const git = (args) =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"]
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

/**
 * Why Chrome can't run the tests here, or "": found now, not an hour in. Both ways they start it:
 * the walks by Playwright's "chrome" (its own path, without the sandbox), the Worker's page tests
 * by cloudflare/local/browser.ts.
 */
function chromeMissing() {
  const under = process.env.STANDIN_ROOT || "";
  const isRoot = process.platform === "linux" && process.getuid() === 0;
  const ways = [
    [`${under}/opt/google/chrome/chrome`, ["--no-sandbox"]],
    [
      process.env.CHROME_PATH || `${under}/usr/bin/google-chrome`,
      isRoot ? ["--no-sandbox"] : []
    ]
  ];
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-chrome-"));
  try {
    for (const [chrome, more] of ways) {
      const ran = spawnSync(
        chrome,
        [
          ...more,
          "--headless=new",
          "--no-first-run",
          `--user-data-dir=${profile}`,
          "--dump-dom",
          "about:blank"
        ],
        { encoding: "utf8", timeout: 60000, killSignal: "SIGKILL" }
      );
      const why = whyNot(ran);
      if (why) return `Chrome can't launch at ${chrome} (${why})`;
    }
    return "";
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

/** The last thing a program that failed said, or "" when it ran well. */
function whyNot(ran) {
  if (ran.status === 0) return "";
  const said = (ran.error?.message || ran.stderr || "").trim();
  return said.split("\n").at(-1).slice(0, 200) || "it said nothing";
}

/** Why Code Analyzer's Java can't run here, or "". */
function javaMissing() {
  const ran = spawnSync("java", ["-version"], { encoding: "utf8", env });
  const why = whyNot(ran);
  if (why) return `Java, which Code Analyzer needs, can't run (${why})`;
  const [, first, second] = /version "(\d+)(?:\.(\d+))?/.exec(ran.stderr) ?? [];
  const version = first === "1" ? second : first;
  return Number(version) >= 11
    ? ""
    : `Code Analyzer needs Java 11 or newer, and this is ${version || "unknown"}`;
}

/**
 * Why the Rust pinned in core can't build for here and for the web, or "": fetched and tried on an
 * empty library now, not when ready gets to it.
 */
function rustMissing() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-rust-"));
  const empty = path.join(folder, "probe.rs");
  fs.writeFileSync(empty, "");
  try {
    for (const [cmd, args] of [
      ["rustup", ["toolchain", "install"]],
      [
        "rustc",
        [
          "--target",
          "wasm32-unknown-unknown",
          "--crate-type",
          "cdylib",
          "--crate-name",
          "probe",
          "-o",
          path.join(folder, "probe.wasm"),
          empty
        ]
      ]
    ]) {
      const why = whyNot(
        spawnSync(cmd, args, {
          cwd: path.join(root, "core"),
          env,
          encoding: "utf8",
          timeout: 480000
        })
      );
      if (why)
        return `Rust can't be used (${cmd} ${args[0]} ${args[1]}: ${why})`;
    }
    return "";
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** The commit on the remote's branch `name`, or "". */
function there(name) {
  const found = git(["ls-remote", "origin", `refs/heads/${name}`]);
  if (!found) return "";
  git(["fetch", "--quiet", "origin", `refs/heads/${name}`]);
  return git(["rev-parse", "FETCH_HEAD"]);
}

/**
 * Whether the run, or anything of its process group, still lives. While the group has a member its
 * number is given to no new process, so another program under it means the group is gone.
 */
function lives(run) {
  const leader = born(run.pid);
  if (leader) return leader === run.born;
  const ps = spawnSync("ps", ["-A", "-o", "pgid=", "-o", "stat="], {
    encoding: "utf8"
  });
  return ps.stdout.split("\n").some((line) => {
    const [group, stat = ""] = line.trim().split(/\s+/);
    return group === `${run.pid}` && !stat.startsWith("Z");
  });
}

/** What the run started last says now; null when none was started. */
function now() {
  const run = readJson(at("state.json"));
  if (!run) return null;
  const alive = lives(run);
  // Read after asking: a run that has just ended wrote its result first.
  const result = readJson(at("result.json"));
  if (result) return { ...run, ...result };
  return alive
    ? { ...run, running: true }
    : {
        ...run,
        stopped: true,
        why: "the run stopped without a result: start it again"
      };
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
    if (/^(FAILED \(|Not checked here:|Not run[:,]|Not ready)/.test(line)) {
      listing = line.endsWith(":");
      picked.push(line);
    } else if (listing && line.startsWith("  - ")) picked.push(line);
    else listing = false;
  }
  // Each thing that broke, once, with the start of its reason: its last telling, as Node names a
  // failed test when it runs and again at the end with why. Jest heads what a passing test only
  // wrote to the console "● Console", with its own "Error:" lines: no failure.
  const last = new Map();
  for (const [i, line] of lines.entries())
    if (/^FAIL |^\s*(✖ (?!failing tests:)|● (?!Console\s*$)|not ok)/.test(line))
      last.set(line.trim(), i);
  const broke = [...last.values()]
    .sort((a, b) => a - b)
    .slice(0, 20)
    .flatMap((i) => lines.slice(i, i + 12));
  if (!broke.length)
    broke.push(...lines.filter((l) => /\bError:/.test(l)).slice(-40));
  return [...broke, ...picked, "", ...lines.slice(-15)].map((l) =>
    l.slice(0, 300)
  );
}

/**
 * Runs the work in the background and notes which run it is. Each go has its own output, and its
 * own lock to take turns with: one a stopped go left would hold the next up.
 */
function launch(run) {
  const out = fs.openSync(at("log"), "w");
  const child = spawn(process.execPath, [__filename, "run", run.sha], {
    cwd: root,
    detached: true,
    env: { ...process.env, HEAVY_LOCK: at(`lock-${run.resumes}`) },
    stdio: ["ignore", out, out]
  });
  child.unref();
  writeJson(at("state.json"), {
    ...run,
    pid: child.pid,
    born: born(child.pid)
  });
}

/**
 * A run the machine's restart stopped goes on: ready keeps what passed, so only the rest runs. Each
 * go is claimed by making its link, which one call alone can; a call that died holding a claim
 * leaves that number used.
 */
function goOn(state) {
  if (
    !state?.stopped ||
    Date.now() - state.began >= MOST_HOURS * 3600000 ||
    git(["rev-parse", "HEAD"]) !== state.sha
  )
    return state;
  const { sha, began } = state;
  for (let go = state.resumes + 1; go <= MOST_RESUMES; go++) {
    const claim = at(`go-${go}`);
    try {
      const me = { pid: process.pid, born: born(process.pid) };
      fs.symlinkSync(JSON.stringify(me), claim);
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const other = JSON.parse(fs.readlinkSync(claim));
      if (born(other.pid) === other.born)
        return { ...state, stopped: false, running: true };
      // It has ended: after starting that go, or before.
      const latest = now();
      if (latest.resumes >= go) return latest;
      continue;
    }
    launch({ sha, began, resumes: go });
    return now();
  }
  return state;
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
  const missing = chromeMissing() || javaMissing();
  if (missing) return refuse(missing);
  git(["fetch", "--quiet", "origin", `refs/heads/${branch}`]);
  const sha = git(["rev-parse", "FETCH_HEAD"]);
  if (!sha.startsWith(name[1]))
    return refuse(`${branch} holds ${sha}, not the commit it is named for`);
  // An earlier run's pass of this commit must not be taken while, or after, this one fails, nor
  // its failure be read as this one's.
  for (const [kind, file] of [
    [CLOUD.pass, CLOUD.file],
    [CLOUD.fail, CLOUD.report]
  ]) {
    const old = there(kind + name[1]);
    if (!old) continue;
    const none = holding(root, os.devNull, file, `run again: ${sha}`, old);
    try {
      git(["push", "origin", `${none}:refs/heads/${kind}${name[1]}`]);
    } catch {
      return refuse(`an older ${kind}${name[1]} couldn't be put out of use`);
    }
  }
  git(["checkout", "--quiet", "--detach", sha]);
  const noRust = rustMissing();
  if (noRust) return refuse(noRust);
  fs.rmSync(home(), { recursive: true, force: true });
  fs.mkdirSync(home(), { recursive: true });
  const text = `refs/heads/${CLOUD.text}${name[1]}`;
  if (git(["ls-remote", "origin", text]) !== "") {
    git(["fetch", "--quiet", "origin", text]);
    const body = execFileSync("git", ["show", `FETCH_HEAD:${CLOUD.body}`], {
      cwd: root
    });
    fs.writeFileSync(at(CLOUD.body), body);
  }
  launch({ sha, began: Date.now(), resumes: 0 });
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
  step("npm", [
    "run",
    "ready",
    ...(fs.existsSync(at(CLOUD.body))
      ? ["--", "--pr-body", at(CLOUD.body)]
      : [])
  ]);
  if (!fs.existsSync(record))
    throw new Error("ready ended well but wrote no record");

  const passName = CLOUD.pass + sha.slice(0, 12);
  const made = holding(
    root,
    record,
    CLOUD.file,
    `ready passed on ${sha}`,
    there(passName)
  );
  step("git", ["push", "origin", `${made}:refs/heads/${passName}`]);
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

/** Ends the run's own process group, by number, once it is past its time. */
function endIfLate(state) {
  if (!state?.running || Date.now() - state.began < MOST_HOURS * 3600000)
    return state;
  try {
    process.kill(-state.pid, "SIGTERM");
  } catch {
    // it ended just now
  }
  writeJson(at("result.json"), {
    why: `it ran out of time (${MOST_HOURS} hours) and was ended`,
    ended: Date.now()
  });
  return now();
}

/**
 * Tells the Mac of a failure, once: the report's first line only, the repository being public.
 */
function tell(sha, line) {
  if (fs.existsSync(at("told"))) return;
  const name = CLOUD.fail + sha.slice(0, 12);
  try {
    fs.writeFileSync(at(CLOUD.report), `${line}\n`);
    const made = holding(
      root,
      at(CLOUD.report),
      CLOUD.report,
      `ready failed on ${sha}`,
      there(name)
    );
    git(["push", "origin", `${made}:refs/heads/${name}`]);
    fs.writeFileSync(at("told"), "");
  } catch {
    console.log(`Couldn't put this on ${name}: ask for the status again.`);
  }
}

async function status(minutes) {
  const until = Date.now() + minutes * 60000;
  let state = goOn(endIfLate(now()));
  while (state?.running && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 500));
    state = goOn(endIfLate(now()));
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
    const times = state.resumes === 1 ? "time" : "times";
    const went = state.resumes ? `, went on ${state.resumes} ${times}` : "";
    console.log(
      `PASSED: ${sha} in ${took}${went}; its pass is on ${CLOUD.pass}${sha.slice(0, 12)}. On the Mac: npm run ready -- --from-cloud`
    );
    return 0;
  }
  const first = `FAILED: ${sha} after ${took}: ${state.why}`.split("\n")[0];
  console.log([first, ...failures(log())].join("\n"));
  tell(sha, first);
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
