const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { createSeal } = require("./data/sealed-run");
const ready = require("../ready");

// CI-15: scripts/cloud-ready.js runs the long check on a cloud machine. Here its remote is a folder
// and every tool it installs or runs is a stand-in that writes down its call; `npm run ready` does
// what STATE says.

const SCRIPT = path.join(__dirname, "..", "cloud-ready.js");
const realGit = spawnSync("/bin/bash", ["-c", "command -v git"], {
  encoding: "utf8"
}).stdout.trim();
const system = { node: "v22.0.0", platform: "linux", arch: "x64" };

let seal;
let root;
let work;
let bare;
let env;
let calls;

const run = (cmd, args, cwd = work) =>
  spawnSync(cmd, args, { cwd, env, encoding: "utf8", timeout: 60000 });
const git = (...args) => {
  const out = run("git", args);
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr}`);
  return out.stdout.trim();
};
const cloud = (...args) => run(process.execPath, [SCRIPT, ...args]);
const state = () => path.join(work, ".git/cloud-ready/state.json");
const worker = () => JSON.parse(fs.readFileSync(state(), "utf8")).pid;
const remote = () => git("ls-remote", "origin");

/** Ends a run and everything it started, and waits until it is gone (10 s at most). */
const end = (pid) => {
  const until = Date.now() + 10000;
  try {
    while (Date.now() < until) process.kill(-pid, "SIGKILL");
  } catch {
    // none left
  }
};
const called = () =>
  fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").split("\n") : [];

const NPM = () => `#!${process.execPath}
const fs = require("fs");
const { execFileSync } = require("child_process");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, "npm " + args.join(" ") + " @" + require("path").basename(process.cwd()) + "\\n");
const [mode] = (process.env.STATE || "pass").split(":");
if (mode === "no-install" && args[0] === "ci") process.exit(1);
if (args[0] !== "run" || args[1] !== "ready") process.exit(0);
const body = args[args.indexOf("--pr-body") + 1];
if (args.includes("--pr-body")) fs.writeFileSync(${JSON.stringify(calls + ".body")}, fs.readFileSync(body));
const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
if (mode === "hang") setInterval(() => {}, 1000);
else {
  const tree = git("rev-parse", "HEAD^{tree}");
  if (mode !== "no-record") {
    fs.mkdirSync(".git/ready/pass", { recursive: true });
    fs.writeFileSync(".git/ready/pass/" + tree + ".json", JSON.stringify({
      tree, commit: git("rev-parse", "HEAD"), version: ${JSON.stringify(ready.versionOf(system))},
      main: git("rev-parse", "origin/main"), base: "main", finished: new Date().toISOString(),
      passed: ["jest"], parts: ["jest"], notChecked: [], system: ${JSON.stringify(system)}
    }));
  }
  if (mode === "fail") {
    console.log("\\u2716 a test that broke\\n\\nFAILED (fix all of them, then rerun):\\n  - jest (1 files): npm run ready -- --only \\"jest\\"\\n\\nNot ready: no record written, so a push is refused.");
    process.exit(1);
  }
}
`;
const NOTED = (name) =>
  `#!/bin/bash\necho "${name} $*" >> ${JSON.stringify(calls)}\n`;

/** A new run of HEAD, waited for. */
const ran = (STATE = "pass") => {
  env = seal.env({ STATE });
  const started = cloud("start", branch());
  expect([started.status, started.stdout + started.stderr]).toEqual([
    0,
    expect.stringContaining("Started")
  ]);
  return cloud("status", "--wait", "1");
};
const branch = () => `wip/check-${git("rev-parse", "HEAD").slice(0, 12)}`;

beforeEach(() => {
  seal = createSeal();
  seal.expect(
    "git",
    `#!/bin/bash\nexport GIT_ALLOW_PROTOCOL=file GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1\nexec ${JSON.stringify(realGit)} "$@"\n`
  );
  env = seal.env();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-ready-"));
  work = path.join(root, "work");
  bare = path.join(root, "o", "r.git");
  calls = path.join(root, "calls");
  seal.expect("npm", NPM());
  seal.expect("sf", NOTED("sf"));
  seal.expect("rustup", NOTED("rustup"));
  run("git", ["init", "-q", "--bare", "-b", "main", bare], root);
  run("git", ["init", "-q", "-b", "main", "work"], root);
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.com");
  git("remote", "add", "origin", bare);
  fs.mkdirSync(path.join(work, ".github/workflows"), { recursive: true });
  fs.writeFileSync(
    path.join(work, ".github/workflows/ci.yml"),
    "run: npm install --global @salesforce/cli@1.2.3\nrun: sf plugins install code-analyzer@4.5.6\n"
  );
  fs.mkdirSync(path.join(work, "core"));
  fs.mkdirSync(path.join(work, "cloudflare"));
  fs.writeFileSync(path.join(work, "core/x"), "");
  fs.writeFileSync(path.join(work, "cloudflare/x"), "");
  git("add", "-A");
  git("commit", "-qm", "a");
  git("push", "-q", "origin", "main");
  git("switch", "-qc", "batch/x");
  fs.writeFileSync(path.join(work, "b"), "b");
  git("add", "-A");
  git("commit", "-qm", "b");
  git("push", "-q", "origin", `HEAD:refs/heads/${branch()}`);
});

afterEach(() => {
  if (fs.existsSync(state())) end(worker());
  fs.rmSync(root, { recursive: true, force: true });
  seal.finish();
});

describe("CI-15: the cloud machine's run", () => {
  it("checks out the branch's commit, sets up, runs ready and pushes only the record", () => {
    const sha = git("rev-parse", "HEAD");
    const wip = branch();
    git("switch", "-q", "main");
    env = seal.env({ STATE: "pass" });
    expect(cloud("start", wip).status).toBe(0);
    const out = cloud("status", "--wait", "1");
    expect([out.status, out.stdout]).toEqual([
      0,
      expect.stringMatching(/^PASSED/)
    ]);
    expect(git("rev-parse", "HEAD")).toBe(sha);
    expect(called()).toEqual([
      "npm ci @work",
      "npm ci @cloudflare",
      "rustup toolchain install",
      "npm install --global @salesforce/cli@1.2.3 @work",
      "sf plugins install code-analyzer@4.5.6",
      "npm run ready @work",
      ""
    ]);
    const pass = `wip/pass-${sha.slice(0, 12)}`;
    expect(remote()).toContain(pass);
    git("fetch", "-q", "origin", pass);
    expect(git("ls-tree", "--name-only", "FETCH_HEAD")).toBe("pass.json");
    expect(git("rev-list", "--count", "FETCH_HEAD")).toBe("1");
    expect(JSON.parse(git("show", "FETCH_HEAD:pass.json")).commit).toBe(sha);
  });

  it("hands ready the pull request's text sent with the commit", () => {
    const text = "Title\n\nA line, `$(no)` \u00e9\n";
    fs.writeFileSync(path.join(root, "body"), text);
    const blob = git("hash-object", "-w", path.join(root, "body"));
    const tree = run("bash", [
      "-c",
      `printf '100644 blob ${blob}\\tpr-body.md\\n' | git mktree`
    ]).stdout.trim();
    const made = git("commit-tree", tree, "-m", "text");
    const name = branch().replace("check", "text");
    git("push", "-q", "origin", `${made}:refs/heads/${name}`);
    expect(ran().status).toBe(0);
    expect(fs.readFileSync(`${calls}.body`, "utf8")).toBe(text);
    expect(called().join()).toContain("npm run ready -- --pr-body");
    // A later run with no text sent gives ready none.
    git("push", "-q", "origin", `:refs/heads/${name}`);
    fs.rmSync(calls);
    expect(ran().status).toBe(0);
    expect(called()).toContain("npm run ready @work");
  });

  it("a failed run pushes nothing and says what failed", () => {
    const out = ran("fail");
    expect(out.status).toBe(1);
    expect(out.stdout).toMatch(/^FAILED/);
    expect(out.stdout).toContain("a test that broke");
    expect(out.stdout).toContain('--only "jest"');
    expect(remote()).not.toContain("wip/pass-");
  });

  it("a setup step that fails ends the run before ready", () => {
    const out = ran("no-install");
    expect([out.status, out.stdout]).toEqual([
      1,
      expect.stringContaining("npm ci")
    ]);
    expect(called()).not.toContain("npm run ready @work");
    expect(remote()).not.toContain("wip/pass-");
  });

  it("an older record of these files is not this run's", () => {
    expect(ran().status).toBe(0);
    git(
      "push",
      "-q",
      "origin",
      `:refs/heads/wip/pass-${git("rev-parse", "HEAD").slice(0, 12)}`
    );
    const out = ran("no-record");
    expect([out.status, out.stdout]).toEqual([
      1,
      expect.stringContaining("no record")
    ]);
    expect(remote()).not.toContain("wip/pass-");
  });

  it("says still running, won't start twice, and says so when the run died", () => {
    env = seal.env({ STATE: "hang" });
    expect(cloud("start", branch()).status).toBe(0);
    const out = cloud("status");
    expect([out.status, out.stdout]).toEqual([
      3,
      expect.stringMatching(/^RUNNING/)
    ]);
    expect(cloud("start", branch()).status).toBe(2);
    end(worker());
    const after = cloud("status", "--wait", "1");
    expect([after.status, after.stdout]).toEqual([
      1,
      expect.stringMatching(/^FAILED.*stopped without a result/)
    ]);
  });

  it("another program under the run's old number is not the run", () => {
    env = seal.env({ STATE: "hang" });
    expect(cloud("start", branch()).status).toBe(0);
    const pid = worker();
    const saved = JSON.parse(fs.readFileSync(state(), "utf8"));
    fs.writeFileSync(state(), JSON.stringify({ ...saved, pid: process.pid }));
    const out = cloud("status");
    fs.writeFileSync(state(), JSON.stringify({ ...saved, pid }));
    expect(out.status).toBe(1);
  });

  it("only a wip/check- branch whose name is its commit", () => {
    expect(cloud("start", "batch/x").status).toBe(2);
    git("push", "-q", "origin", "main:refs/heads/wip/check-000000000000");
    const out = cloud("start", "wip/check-000000000000");
    expect([out.status, out.stdout]).toEqual([
      2,
      expect.stringContaining("not the commit")
    ]);
    expect(called()).toEqual([]);
    expect(cloud("status").status).toBe(2);
  });
});
