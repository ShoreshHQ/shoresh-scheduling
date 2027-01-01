const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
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
/** Where this machine's two Chromes are, for the script under test. */
let sys;

const CHROMES = ["opt/google/chrome/chrome", "usr/bin/google-chrome"];
const chrome = (at, script = "exit 0") => {
  const file = path.join(sys, at);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `#!/bin/bash\n${script}\n`, { mode: 0o755 });
};
const java = (says, status = 0) =>
  seal.replace("java", `#!/bin/bash\necho '${says}' >&2\nexit ${status}\n`);
const envFor = (STATE) => seal.env({ STATE, STANDIN_ROOT: sys });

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
// Each go: the lock it takes turns with, and the process group it runs in.
const group = Number(execFileSync("ps", ["-o", "pgid=", "-p", String(process.pid)], { encoding: "utf8" }));
fs.appendFileSync(${JSON.stringify(calls + ".goes")}, JSON.stringify({ lock: process.env.HEAVY_LOCK || "", group }) + "\\n");
if (mode === "say-and-hang") console.log("\\u2716 only the stopped go wrote this");
if (mode === "hang" || mode === "say-and-hang") {
  // Asked to stop, it says so; killed outright, it can't.
  process.on("SIGTERM", () => {
    fs.writeFileSync(${JSON.stringify(calls + ".asked")}, "");
    process.exit(0);
  });
  setInterval(() => {}, 1000);
}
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
  if (mode === "noisy") {
    for (let i = 0; i < 60; i++) console.log("  ● Console\\n\\n    Error: offline");
    console.log("FAIL a.test.js\\n  ● the week › keeps its locks\\n\\n    expected 2, got 1\\n" + "x\\n".repeat(60) + "Not ready: no record written, so a push is refused.");
    process.exit(1);
  }
  if (mode === "node-fails") {
    const file = ${JSON.stringify(calls + ".test.js")};
    fs.writeFileSync(file, 'const { describe, it } = require("node:test");\\ndescribe("the week", () => { for (const n of ["one", "two", "three"]) it("keeps " + n, () => { throw new Error("reason " + n); }); });\\n');
    require("child_process").spawnSync(process.execPath, ["--test", "--test-reporter=spec", file], { stdio: "inherit", env: { ...process.env, FORCE_COLOR: "0" } });
    console.log("Not ready: no record written, so a push is refused.");
    process.exit(1);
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
  env = envFor(STATE);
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
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-ready-"));
  sys = path.join(root, "sys");
  env = envFor("pass");
  for (const at of CHROMES) chrome(at);
  work = path.join(root, "work");
  bare = path.join(root, "o", "r.git");
  calls = path.join(root, "calls");
  seal.expect("npm", NPM());
  seal.expect("sf", NOTED("sf"));
  seal.expect("rustup", NOTED("rustup"));
  seal.replace("rustc", NOTED("rustc"));
  java('openjdk version "21.0.1"');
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

/** Every go of ready there has been, in order. */
const goes = () =>
  fs.existsSync(`${calls}.goes`)
    ? fs
        .readFileSync(`${calls}.goes`, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
const until = (done) => {
  const end = Date.now() + 10000;
  while (!done() && Date.now() < end);
  expect(done()).toBe(true);
};
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

afterEach(() => {
  if (fs.existsSync(state())) end(worker());
  for (const { group } of goes()) if (group > 1) end(group);
  fs.rmSync(root, { recursive: true, force: true });
  seal.finish();
});

describe("CI-15: the cloud machine's run", () => {
  it("checks out the branch's commit, sets up, runs ready and pushes only the record", () => {
    const sha = git("rev-parse", "HEAD");
    const wip = branch();
    git("switch", "-q", "main");
    env = envFor("pass");
    expect(cloud("start", wip).status).toBe(0);
    const out = cloud("status", "--wait", "1");
    expect([out.status, out.stdout]).toEqual([
      0,
      expect.stringMatching(/^PASSED/)
    ]);
    expect(git("rev-parse", "HEAD")).toBe(sha);
    expect(called()).toEqual([
      "rustup toolchain install",
      expect.stringMatching(/^rustc --target wasm32-unknown-unknown /),
      "npm ci @work",
      "npm ci @cloudflare",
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

  it("a failed run pushes no pass and says what failed", () => {
    const out = ran("fail");
    expect(out.status).toBe(1);
    expect(out.stdout).toMatch(/^FAILED/);
    expect(out.stdout).toContain("a test that broke");
    expect(out.stdout).toContain('--only "jest"');
    expect(remote()).not.toContain("wip/pass-");
  });

  it("names the failed test and its reason, however much the passing ones wrote", () => {
    const { stdout } = ran("noisy");
    expect(stdout).toContain("● the week › keeps its locks");
    expect(stdout).toContain("expected 2, got 1");
    expect(stdout).not.toContain("● Console");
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

  it("says still running, won't start twice, and goes on by itself when the machine stopped it", () => {
    env = envFor("hang");
    expect(cloud("start", branch()).status).toBe(0);
    const out = cloud("status");
    expect([out.status, out.stdout]).toEqual([
      3,
      expect.stringMatching(/^RUNNING/)
    ]);
    expect(cloud("start", branch()).status).toBe(2);
    end(worker());
    env = envFor("pass");
    const after = cloud("status", "--wait", "1");
    expect([after.status, after.stdout]).toEqual([
      0,
      expect.stringMatching(/^PASSED/)
    ]);
    expect(remote()).toContain("wip/pass-");
  });

  it("says failed when the run stops every time", () => {
    env = envFor("hang");
    expect(cloud("start", branch()).status).toBe(0);
    const began = saved().began;
    for (let stops = 1; stops <= 3; stops++) {
      end(worker());
      expect(cloud("status").status).toBe(3);
    }
    // Going on gives it no more time than the one run has.
    expect(saved().began).toBe(began);
    end(worker());
    const out = cloud("status");
    expect([out.status, out.stdout]).toEqual([
      1,
      expect.stringMatching(/^FAILED.*stopped without a result/)
    ]);
    expect(remote()).not.toContain("wip/pass-");
  });

  const saved = () => JSON.parse(fs.readFileSync(state(), "utf8"));
  const save = (more) =>
    fs.writeFileSync(state(), JSON.stringify({ ...saved(), ...more }));
  const HOUR = 3600000;
  const lives = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  it("another program under the run's old number is not the run, nor ended for it", () => {
    env = envFor("hang");
    expect(cloud("start", branch()).status).toBe(0);
    const pid = worker();
    const other = spawn("sleep", ["60"], { detached: true, stdio: "ignore" });
    try {
      // Start times are told to the second, so the stranger's is given as another's here.
      save({ pid: other.pid, born: "earlier", began: Date.now() - 9 * HOUR });
      expect(cloud("status").status).toBe(1);
      expect(lives(other.pid)).toBe(true);
    } finally {
      process.kill(-other.pid, "SIGKILL");
      end(pid);
    }
  });

  it("ends a run past its time, everything it started too, and says failed from then on", () => {
    env = envFor("hang");
    expect(cloud("start", branch()).status).toBe(0);
    const pid = worker();
    // Only once it has something of its own running is there a group to end.
    const started = Date.now() + 10000;
    while (!called().join().includes("npm run ready") && Date.now() < started);
    expect(called().join()).toContain("npm run ready");
    save({ began: Date.now() - 2 * HOUR });
    expect(cloud("status").status).toBe(3);
    save({ began: Date.now() - 4 * HOUR });
    expect(cloud("status").status).toBe(1);
    const until = Date.now() + 10000;
    while (lives(-pid) && Date.now() < until);
    expect(lives(-pid)).toBe(false);
    expect(fs.existsSync(`${calls}.asked`)).toBe(true);
    expect(cloud("status").status).toBe(1);
    expect(remote()).not.toContain("wip/pass-");
  });

  const hangs = (STATE = "hang") => {
    env = envFor(STATE);
    expect(cloud("start", branch()).status).toBe(0);
    until(() => goes().length === 1);
  };
  const stop = () => {
    end(worker());
    env = envFor("pass");
  };

  it("gives each go a lock of its own, so one a stopped go left holds nobody up", () => {
    hangs();
    stop();
    expect(cloud("status", "--wait", "1").status).toBe(0);
    const locks = goes().map((go) => go.lock);
    const own = path.join(fs.realpathSync(work), ".git/cloud-ready/");
    expect(locks).toHaveLength(2);
    expect(new Set(locks).size).toBe(2);
    for (const lock of locks)
      expect(fs.realpathSync(path.dirname(lock)) + path.sep).toBe(own);
  });

  it("two status calls at once start one go", async () => {
    hangs();
    end(worker());
    const status = () =>
      new Promise((done) =>
        spawn(process.execPath, [SCRIPT, "status"], {
          cwd: work,
          env,
          stdio: "ignore",
          timeout: 60000
        }).on("close", done)
      );
    expect(await Promise.all([status(), status()])).toEqual([3, 3]);
    until(() => goes().length >= 2);
    await pause(2000);
    expect(goes()).toHaveLength(2);
  });

  it("a call that died while going on takes no go with it", () => {
    hangs();
    fs.symlinkSync(
      JSON.stringify({ pid: process.pid, born: "earlier" }),
      path.join(work, ".git/cloud-ready/go-1")
    );
    stop();
    expect(cloud("status", "--wait", "1").stdout).toContain("went on 2 times");
  });

  it("does not go on while anything of the stopped run's group still lives", () => {
    hangs();
    const pid = worker();
    process.kill(pid, "SIGKILL");
    until(() => !lives(pid));
    env = envFor("pass");
    expect(cloud("status").status).toBe(3);
    expect(cloud("start", branch()).status).toBe(2);
    expect([worker(), saved().resumes]).toEqual([pid, 0]);
    end(pid);
    expect(cloud("status", "--wait", "1").status).toBe(0);
  });

  it("reports only what the last go wrote", () => {
    hangs("say-and-hang");
    const log = path.join(work, ".git/cloud-ready/log");
    until(() => fs.readFileSync(log, "utf8").includes("the stopped go"));
    end(worker());
    env = envFor("fail");
    const out = cloud("status", "--wait", "1");
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("Not ready");
    expect(out.stdout).not.toContain("the stopped go");
  });

  it("a pass says how often the run went on", () => {
    expect(ran().stdout).not.toContain("went on");
    fs.rmSync(`${calls}.goes`);
    hangs();
    stop();
    expect(cloud("status", "--wait", "1").stdout).toContain("went on 1 time");
  });

  it("keeps the reason of each of several failed Node tests", () => {
    const { stdout } = ran("node-fails");
    for (const n of ["one", "two", "three"])
      expect(stdout).toContain(`Error: reason ${n}`);
  });

  const failName = () => `wip/fail-${git("rev-parse", "HEAD").slice(0, 12)}`;
  const told = () => {
    git("fetch", "-q", "origin", failName());
    expect(git("ls-tree", "--name-only", "FETCH_HEAD")).toBe("failed.txt");
    return git("show", "FETCH_HEAD:failed.txt");
  };

  it("tells of a failed run with its first line and no more", () => {
    const out = ran("fail");
    expect(told()).toBe(out.stdout.split("\n")[0]);
    const first = remote();
    expect(cloud("status").status).toBe(1);
    expect(remote()).toBe(first);
  });

  it("tells of a run that stopped every time", () => {
    hangs();
    save({ resumes: 3 });
    end(worker());
    expect(cloud("status").status).toBe(1);
    expect(told()).toContain("stopped without a result");
  });

  it("a later start puts an earlier failure out of use, and can fail again", () => {
    expect(ran("fail").status).toBe(1);
    expect(ran().status).toBe(0);
    expect(told()).toBe("");
    expect(ran("no-install").status).toBe(1);
    expect(told()).toContain("npm ci");
  });

  it.each(["--to-cloud", "--from-cloud"])(
    "npm run ready -- %s clears the failure away",
    (flag) => {
      // GitHub's API over the remote folder: deleting a branch is all that is asked of it here.
      seal.expect(
        "gh",
        `#!/bin/bash\nref=\${!#}\nexec git --git-dir ${JSON.stringify(bare)} update-ref -d "refs/\${ref#*git/refs/}"\n`
      );
      expect(ran("fail").status).toBe(1);
      const name = failName();
      if (flag === "--from-cloud") expect(ran().status).toBe(0);
      // A failure told late stays beside what follows it.
      git("push", "-qf", "origin", `HEAD:refs/heads/${name}`);
      const ready = path.join(__dirname, "..", "ready.js");
      const out = run(process.execPath, [ready, flag]);
      expect([out.status, out.stdout + out.stderr]).toEqual([
        0,
        expect.any(String)
      ]);
      expect(remote()).not.toContain(name);
    }
  );

  it.each(CHROMES)(
    "starts nothing when the Chrome at %s is missing or won't launch",
    (at) => {
      for (const spoil of [
        () => fs.rmSync(path.join(sys, at)),
        () => chrome(at, "echo no-display >&2; exit 1")
      ]) {
        spoil();
        const out = cloud("start", branch());
        expect(out.status).toBe(2);
        expect(out.stdout.trim().split("\n")).toHaveLength(1);
        expect(out.stdout).toContain(path.join(sys, at));
        expect(fs.existsSync(state())).toBe(false);
        expect(called()).toEqual([]);
        chrome(at);
      }
    }
  );

  const refused = () => {
    const out = cloud("start", branch());
    expect(out.status).toBe(2);
    expect(out.stdout.trim().split("\n")).toHaveLength(1);
    expect(fs.existsSync(state())).toBe(false);
    expect(called().join()).not.toContain("npm");
    return out.stdout;
  };

  it.each([
    ["missing", "java: command not found", 127],
    ["8, too old for Code Analyzer", 'openjdk version "1.8.0_392"', 0],
    ["10, too old too", 'openjdk version "10.0.2"', 0]
  ])("starts nothing when Java is %s", (_, says, status) => {
    java(says, status);
    expect(refused()).toContain("Java");
  });

  it.each([
    ["the toolchain can't be fetched", "rustup"],
    ["nothing can be compiled for the web", "rustc"]
  ])("starts nothing when %s", (_, tool) => {
    seal[tool === "rustc" ? "replace" : "expect"](
      tool,
      "#!/bin/bash\necho no-such-target >&2\nexit 1\n"
    );
    expect(refused()).toContain("no-such-target");
  });

  it.each([
    ["darwin", 0, false],
    ["linux", 1001, false],
    ["linux", 0, true]
  ])(
    "on %s as user %i, starts the page tests' Chrome as they do",
    (platform, uid, isBare) => {
      const got = path.join(root, "chrome-args");
      chrome(CHROMES[1], `echo "$*" > ${JSON.stringify(got)}`);
      const pretend = path.join(root, "pretend.js");
      fs.writeFileSync(
        pretend,
        `Object.defineProperty(process, "platform", { value: "${platform}" });
         process.getuid = () => ${uid};`
      );
      const out = run(process.execPath, [
        "-r",
        pretend,
        SCRIPT,
        "start",
        branch()
      ]);
      expect(out.status).toBe(0);
      cloud("status", "--wait", "1");
      expect(fs.readFileSync(got, "utf8").includes("--no-sandbox")).toBe(
        isBare
      );
    }
  );

  it("starts nothing in a clone with changes of its own", () => {
    fs.writeFileSync(path.join(work, "loose"), "");
    expect(cloud("start", branch()).status).toBe(2);
    expect(called()).toEqual([]);
    expect(fs.existsSync(state())).toBe(false);
  });

  it("fetches the whole history into a shallow clone", () => {
    const wip = branch();
    const shallow = path.join(root, "shallow");
    run(
      "git",
      ["clone", "-q", "--depth", "1", `file://${bare}`, shallow],
      root
    );
    work = shallow;
    expect(git("rev-parse", "--is-shallow-repository")).toBe("true");
    expect(cloud("start", wip).status).toBe(0);
    expect(cloud("status", "--wait", "1").status).toBe(0);
    expect(git("rev-parse", "--is-shallow-repository")).toBe("false");
  });

  it("fetches main, which ready measures from", () => {
    git("update-ref", "-d", "refs/remotes/origin/main");
    expect(ran().status).toBe(0);
    expect(git("rev-parse", "origin/main")).toBe(git("rev-parse", "main"));
  });

  const refusePasses = () =>
    fs.writeFileSync(
      path.join(bare, "hooks/pre-receive"),
      "#!/bin/sh\nwhile read -r _ _ ref; do case $ref in *wip/pass-*) exit 1 ;; esac; done\n",
      { mode: 0o755 }
    );

  it("says failed when the pass can't be pushed", () => {
    refusePasses();
    expect(ran().status).toBe(1);
    expect(remote()).not.toContain("wip/pass-");
  });

  it("a later run of the same commit that fails leaves no pass to take", () => {
    const record = () => {
      const name = `wip/pass-${git("rev-parse", "HEAD").slice(0, 12)}`;
      git("fetch", "-q", "origin", name);
      return git("show", "FETCH_HEAD:pass.json");
    };
    expect(ran().status).toBe(0);
    expect(ran("fail").status).toBe(1);
    const ready = path.join(__dirname, "..", "ready.js");
    const taken = run(process.execPath, [ready, "--from-cloud"]);
    expect(taken.status).toBe(2);
    // And a run that passes after that can be taken again.
    expect(ran().status).toBe(0);
    expect(JSON.parse(record()).commit).toBe(git("rev-parse", "HEAD"));
  });

  it("starts nothing when an older pass can't be put out of use", () => {
    expect(ran().status).toBe(0);
    refusePasses();
    env = envFor("fail");
    expect(cloud("start", branch()).status).toBe(2);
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
