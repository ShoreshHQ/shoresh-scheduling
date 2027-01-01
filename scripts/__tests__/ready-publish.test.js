const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawn, spawnSync } = require("child_process");
const { createSeal } = require("./data/sealed-run");
const ready = require("../ready");
const record = require("../ready-record");

// CI-15 (docs/ci-setup.md): `npm run ready -- --push` puts the record on GitHub before the branch,
// so the run a push starts finds it. Proved in a throwaway clone whose remote is a folder beside
// it, with a stand-in for GitHub's API that reads and writes that folder.

const READY = path.join(__dirname, "..", "ready.js");
const realGit = execFileSync("/bin/bash", ["-c", "command -v git"], {
  encoding: "utf8"
}).trim();
const PARTS = ["jest", "walk"];

let seal;
let root;
let work;
let bare;
let env;
let log;

const run = (cmd, args, cwd = work) =>
  spawnSync(cmd, args, { cwd, env, encoding: "utf8", timeout: 60000 });
const git = (...args) => {
  const out = run("git", args);
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr}`);
  return out.stdout.trim();
};
const commit = (file) => {
  fs.writeFileSync(path.join(work, file), file);
  git("add", "-A");
  git("commit", "-qm", file);
  return git("rev-parse", "HEAD");
};
const passes = (more = {}) => {
  const tree = git("rev-parse", "HEAD^{tree}");
  const file = path.join(work, ".git/ready/pass", `${tree}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({
      tree,
      commit: git("rev-parse", "HEAD"),
      version: ready.VERSION,
      main: git("rev-parse", "origin/main"),
      base: "main",
      finished: "now",
      parts: PARTS,
      ...more
    })
  );
};
const tool = (...args) => run(process.execPath, [READY, ...args]);
const remote = () =>
  Object.fromEntries(
    git("ls-remote", "origin")
      .split("\n")
      .map((line) => line.split("\t").reverse())
  );
const events = () =>
  fs.existsSync(log)
    ? fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse)
    : [];

/** GitHub's API over the remote folder. A status is refused when `STATE` says so. */
const GH = () => `#!${process.execPath}
const fs = require("fs");
const { execFileSync } = require("child_process");
const git = (...a) => execFileSync(${JSON.stringify(realGit)}, ["--git-dir", ${JSON.stringify(bare)}, ...a], { encoding: "utf8", stdio: "pipe" }).trim();
const args = process.argv.slice(2);
const log = ${JSON.stringify(log)};
const note = (what) => fs.appendFileSync(log, JSON.stringify({ ...what, refs: git("for-each-ref", "--format=%(refname)").split("\\n") }) + "\\n");
const at = args.find((a) => a.startsWith("repos/o/r/"))?.slice("repos/o/r/".length);
const method = args.includes("--method") ? args[args.indexOf("--method") + 1] : "GET";
const field = (name) => args.find((a) => a.startsWith(name + "="))?.slice(name.length + 1);
if (args[0] !== "api" || !at) process.exit(99);
let m;
if (method === "GET" && (m = /^commits\\/([0-9a-f]{40})$/.exec(at))) {
  try { git("cat-file", "-e", m[1]); } catch { console.error("HTTP 422"); process.exit(1); }
  console.log(JSON.stringify({ sha: m[1] }));
} else if (method === "GET" && (m = /^commits\\/([0-9a-f]{40})\\/statuses/.exec(at))) {
  const seen = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\\n").map(JSON.parse) : [];
  console.log(JSON.stringify(seen.filter((e) => e.sha === m[1])));
} else if (method === "POST" && (m = /^statuses\\/([0-9a-f]{40})$/.exec(at))) {
  if (process.env.STATE === "refuse") { console.error("HTTP 403"); process.exit(1); }
  note({ sha: m[1], state: field("state"), context: field("context"), description: field("description") });
  console.log("{}");
} else if (method === "DELETE" && (m = /^git\\/refs\\/(heads\\/wip\\/.+)$/.exec(at))) {
  git("update-ref", "-d", "refs/" + m[1]);
} else process.exit(99);
`;

beforeEach(() => {
  seal = createSeal();
  seal.expect(
    "git",
    `#!/bin/bash\nexport GIT_ALLOW_PROTOCOL=file GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1\nexec ${JSON.stringify(realGit)} "$@"\n`
  );
  env = seal.env();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ready-publish-"));
  work = path.join(root, "work");
  bare = path.join(root, "o", "r.git");
  log = path.join(root, "log");
  seal.expect("gh", GH());
  run("git", ["init", "-q", "--bare", "-b", "main", bare], root);
  run("git", ["init", "-q", "-b", "main", "work"], root);
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.com");
  git("remote", "add", "origin", bare);
  commit("a");
  git("push", "-q", "origin", "main");
  git("switch", "-qc", "batch/x");
  commit("b");
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  seal.finish();
});

describe("CI-15: pushing with the record", () => {
  it("puts the record on GitHub before the branch, and leaves nothing else behind", () => {
    passes();
    const sha = git("rev-parse", "HEAD");
    const out = tool("--push");
    expect([out.status, out.stdout + out.stderr]).toEqual([
      0,
      expect.stringContaining("batch/x")
    ]);
    const [status, ...more] = events();
    expect(more).toEqual([]);
    expect(status).toMatchObject({
      sha,
      state: "success",
      context: record.CONTEXT
    });
    expect(record.parse(status.description)).toEqual({
      tree: git("rev-parse", "HEAD^{tree}"),
      main: git("rev-parse", "origin/main"),
      parts: PARTS
    });
    // When it was set, the branch wasn't there yet: no run could start without it.
    expect(status.refs).not.toContain("refs/heads/batch/x");
    expect(remote()).toEqual({
      HEAD: git("rev-parse", "origin/main"),
      "refs/heads/main": git("rev-parse", "origin/main"),
      "refs/heads/batch/x": sha
    });
  });

  it("does not push the branch when the record can't be set", () => {
    passes();
    env = seal.env({ STATE: "refuse" });
    expect(tool("--push").status).toBe(1);
    expect(Object.keys(remote())).toEqual(["HEAD", "refs/heads/main"]);
  });

  it("takes the throwaway branch away when its push went up but didn't end", () => {
    passes();
    seal.expect(
      "git",
      `#!/bin/bash\nexport GIT_ALLOW_PROTOCOL=file GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1\n${JSON.stringify(realGit)} "$@" || exit\ncase "$*" in push*refs/heads/wip/*) exit 1 ;; esac\n`
    );
    const out = tool("--push");
    expect(out.status).toBe(1);
    expect(events()).toEqual([]);
    expect(Object.keys(remote())).toEqual(["HEAD", "refs/heads/main"]);
  });

  it("takes the throwaway branch away when stopped part way (Ctrl-C)", async () => {
    passes();
    seal.expect(
      "git",
      `#!/bin/bash\nexport GIT_ALLOW_PROTOCOL=file GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1\n${JSON.stringify(realGit)} "$@" || exit\ncase "$*" in push*refs/heads/wip/*) kill -INT 0; sleep 5 ;; esac\n`
    );
    // Ctrl-C reaches every program of the terminal's group, so ready has a group of its own here.
    const ended = await new Promise((done) =>
      spawn(process.execPath, [READY, "--push"], {
        cwd: work,
        env,
        detached: true,
        stdio: "ignore"
      }).on("close", done)
    );
    expect(ended).not.toBe(0);
    expect(events()).toEqual([]);
    expect(Object.keys(remote())).toEqual(["HEAD", "refs/heads/main"]);
  });

  it("goes through the push block, and says so when it refuses", () => {
    passes();
    const hook = path.join(work, ".git/hooks/pre-push");
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(
      hook,
      "#!/bin/bash\nwhile read -r _ _ ref _; do case $ref in refs/heads/wip/*) ;; *) echo blocked >&2; exit 1 ;; esac; done\n",
      { mode: 0o755 }
    );
    const out = tool("--push");
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("blocked");
    expect(Object.keys(remote())).toEqual(["HEAD", "refs/heads/main"]);
  });

  it("not main, nor a wip/ branch", () => {
    for (const name of ["main", "wip/y"]) {
      if (name === "main") git("switch", "-q", "main");
      else git("switch", "-qc", name, "batch/x");
      passes();
      expect([name, tool("--push").status]).toEqual([name, 2]);
    }
    expect(events()).toEqual([]);
  });
});

describe("CI-15: what is never published", () => {
  const expectRefused = (why, ...args) => {
    for (const flag of ["--publish", "--push"]) {
      const out = tool(flag, ...args);
      expect([flag, out.status, out.stdout]).toEqual([
        flag,
        2,
        expect.stringMatching(why)
      ]);
    }
    expect(events()).toEqual([]);
    expect(Object.keys(remote())).toEqual(["HEAD", "refs/heads/main"]);
  };

  it("a commit with no record, an unfinished one, or one by another copy of ready", () => {
    expectRefused(/no full pass/);
    passes({ finished: "" });
    expectRefused(/no full pass/);
    passes({ version: "older" });
    expectRefused(/no full pass/);
    passes({ tree: "x" });
    expectRefused(/no full pass/);
  });

  it("a stacked piece's record, or one in which nothing ran whole", () => {
    passes({ base: "lower" });
    expectRefused(/stacked on lower/);
    passes({ parts: [] });
    expectRefused(/nothing/i);
    passes({ parts: undefined });
    expectRefused(/nothing/i);
  });

  it("files that aren't committed", () => {
    passes();
    fs.writeFileSync(path.join(work, "loose"), "");
    expectRefused(/clean/);
  });

  it("a record made on an older main", () => {
    passes();
    const other = path.join(root, "other");
    run("git", ["clone", "-q", bare, other], root);
    const as = ["-c", "user.name=t", "-c", "user.email=t@e"];
    run("git", [...as, "commit", "-q", "--allow-empty", "-m", "on"], other);
    run("git", ["push", "-q", "origin", "main"], other);
    expectRefused(/main has moved/);
  });

  it("together with another option", () => {
    passes();
    expectRefused(/alone/, "--piece");
    expectRefused(/alone/, "--only", "jest");
  });

  it("a commit GitHub doesn't have, by --publish alone", () => {
    passes();
    const out = tool("--publish");
    expect([out.status, out.stdout]).toEqual([
      2,
      expect.stringMatching(/GitHub doesn't have/)
    ]);
    git("push", "-q", "origin", "HEAD:refs/heads/wip/mine");
    expect(tool("--publish").status).toBe(0);
    expect(events()).toHaveLength(1);
    expect(remote()["refs/heads/wip/mine"]).toBe(git("rev-parse", "HEAD"));
  });
});

// CI-15: the long check on a cloud machine. Its pass comes back on a throwaway branch, which anyone
// who can write here could also make, so the Mac reads it as data and takes only what fits HEAD.

const HEX = () => git("rev-parse", "HEAD").slice(0, 12);
const wips = () =>
  Object.keys(remote()).filter((ref) => ref.startsWith("refs/heads/wip/"));
const cloudSystem = { node: "v22.0.0", platform: "linux", arch: "x64" };

/** The record `ready` writes on the cloud machine for HEAD. */
const cloudRecord = (more = {}) => ({
  tree: git("rev-parse", "HEAD^{tree}"),
  commit: git("rev-parse", "HEAD"),
  version: ready.versionOf(cloudSystem),
  main: git("rev-parse", "origin/main"),
  base: "main",
  finished: new Date().toISOString(),
  passed: ["jest"],
  parts: PARTS,
  notChecked: [],
  system: cloudSystem,
  ...more
});

/** Puts `text` on wip/pass-<HEAD> the way the cloud script does: a commit holding only it. */
const cloudPass = (text = JSON.stringify(cloudRecord())) => {
  const file = path.join(root, "pass.json");
  fs.writeFileSync(file, text);
  const blob = git("hash-object", "-w", file);
  const tree = run("bash", [
    "-c",
    `printf '100644 blob ${blob}\\tpass.json\\n' | git mktree`
  ]).stdout.trim();
  const made = git("commit-tree", tree, "-m", "pass");
  git("push", "-q", "origin", `+${made}:refs/heads/wip/pass-${HEX()}`);
};
const kept = () =>
  path.join(work, ".git/ready/pass", `${git("rev-parse", "HEAD^{tree}")}.json`);

describe("CI-15: sending a commit to the cloud machine", () => {
  it("pushes HEAD to wip/check-<12> and nothing else", () => {
    const out = tool("--to-cloud");
    expect([out.status, out.stdout]).toEqual([
      0,
      expect.stringContaining(`wip/check-${HEX()}`)
    ]);
    expect(wips()).toEqual([`refs/heads/wip/check-${HEX()}`]);
    expect(remote()[wips()[0]]).toBe(git("rev-parse", "HEAD"));
  });

  it("takes away this branch's earlier tries and an old pass, not another branch's", () => {
    const old = HEX();
    expect(tool("--to-cloud").status).toBe(0);
    cloudPass();
    git("push", "-q", "origin", "main:refs/heads/wip/keep");
    git("switch", "-qc", "other", "main");
    commit("o");
    const theirs = HEX();
    expect(tool("--to-cloud").status).toBe(0);
    git("switch", "-q", "batch/x");
    commit("c");
    cloudPass();
    expect(tool("--to-cloud").status).toBe(0);
    expect(wips().sort()).toEqual(
      [
        `refs/heads/wip/check-${HEX()}`,
        `refs/heads/wip/check-${theirs}`,
        "refs/heads/wip/keep"
      ].sort()
    );
    expect(wips().join()).not.toContain(old);
  });

  it("a branch on top of another leaves the run of the one below", () => {
    const below = HEX();
    expect(tool("--to-cloud").status).toBe(0);
    git("switch", "-qc", "stacked");
    commit("c");
    expect(tool("--to-cloud").status).toBe(0);
    const earlier = HEX();
    expect(wips()).toContain(`refs/heads/wip/check-${below}`);
    // Its own earlier try goes, even rewritten so it is no ancestor any more.
    git("commit", "-q", "--amend", "-m", "again");
    expect(tool("--to-cloud").status).toBe(0);
    expect(wips().sort()).toEqual(
      [`refs/heads/wip/check-${below}`, `refs/heads/wip/check-${HEX()}`].sort()
    );
    expect(wips().join()).not.toContain(earlier);
  });

  it("a new branch sent with its parent's commit leaves that run when it moves on", () => {
    const parents = HEX();
    expect(tool("--to-cloud").status).toBe(0);
    git("switch", "-qc", "child");
    expect(tool("--to-cloud").status).toBe(0);
    commit("c");
    expect(tool("--to-cloud").status).toBe(0);
    expect(wips()).toContain(`refs/heads/wip/check-${parents}`);
  });

  it.each([
    [
      "files that aren't committed",
      /clean/,
      () => fs.writeFileSync(path.join(work, "loose"), "")
    ],
    ["main itself", /main itself/, () => git("switch", "-q", "main")],
    [
      "a commit that is main's",
      /main itself/,
      () => git("switch", "-qc", "same", "main")
    ],
    [
      "main not merged in",
      /isn't merged/,
      () => {
        git("switch", "-q", "main");
        commit("on");
        git("push", "-q", "origin", "main");
        git("switch", "-q", "batch/x");
      }
    ]
  ])("not %s", (name, why, arrange) => {
    arrange();
    const out = tool("--to-cloud");
    expect([out.status, out.stdout]).toEqual([2, expect.stringMatching(why)]);
    expect(wips()).toEqual([]);
  });
});

describe("CI-15: taking the cloud machine's pass", () => {
  it("keeps it where a local pass is kept, so --push works, and deletes both wip branches", () => {
    expect(tool("--to-cloud").status).toBe(0);
    cloudPass();
    const out = tool("--from-cloud");
    expect([out.status, out.stdout + out.stderr]).toEqual([
      0,
      expect.stringContaining("--push")
    ]);
    expect(JSON.parse(fs.readFileSync(kept(), "utf8"))).toEqual({
      ...cloudRecord({ version: ready.VERSION }),
      finished: expect.any(String),
      from: "cloud"
    });
    expect(wips()).toEqual([]);
    expect(tool("--push").status).toBe(0);
    expect(record.parse(events().at(-1).description).parts).toEqual(PARTS);
  });

  const fromCloud = () => {
    const out = tool("--from-cloud");
    return [out.status, out.stdout, fs.existsSync(kept())];
  };
  const notTaken = (why) => [2, expect.stringMatching(why), false];

  it("there is none yet", () => {
    expect(fromCloud()).toEqual(notTaken(/no pass/));
  });

  it("an earlier commit's pass is not this commit's", () => {
    cloudPass();
    const stale = cloudRecord();
    commit("c");
    expect(fromCloud()).toEqual(notTaken(/no pass/));
    // Nor when it is put under this commit's name.
    cloudPass(JSON.stringify(stale));
    expect(fromCloud()).toEqual(notTaken(/other files/));
    // Nor a record of the same files from another commit.
    cloudPass(JSON.stringify(cloudRecord({ commit: stale.commit })));
    expect(fromCloud()).toEqual(notTaken(/another commit/));
  });

  it.each([
    ["half written", /can't be read/, (r) => JSON.stringify(r).slice(0, 80)],
    ["not a record", /can't be read/, () => "[1]"],
    ["another tree", /other files/, (r) => ({ ...r, tree: "0".repeat(40) })],
    ["another main", /main has moved/, (r) => ({ ...r, main: r.commit })],
    ["stacked", /stacked/, (r) => ({ ...r, base: "lower" })],
    ["another ready", /version/, (r) => ({ ...r, version: ready.VERSION })],
    ["unfinished", /finished/, (r) => ({ ...r, finished: "" })],
    ["a field no record has", /fields/, (r) => ({ ...r, run: "rm -rf ." })],
    ["a field left out", /fields/, ({ notChecked, ...r }) => r],
    ["an unknown part", /part/, (r) => ({ ...r, parts: ["jest", "../x"] })],
    [
      "a part named as Object's",
      /part/,
      (r) => ({ ...r, parts: ["toString"] })
    ],
    ["parts that aren't a list", /part/, (r) => ({ ...r, parts: "jest" })],
    [
      "a Mac's connector part",
      /Mac/,
      (r) => ({ ...r, parts: ["jest", "connector-mac"] })
    ],
    ["a Mac's core part", /Mac/, (r) => ({ ...r, parts: ["core-mac"] })],
    ["not text in a list", /fields/, (r) => ({ ...r, passed: [{}] })],
    [
      "not from Linux",
      /Linux/,
      (r) => {
        const system = { ...r.system, platform: "darwin" };
        return { ...r, system, version: ready.versionOf(system) };
      }
    ]
  ])("refuses a record that is %s", (name, why, spoil) => {
    const bad = spoil(cloudRecord());
    cloudPass(typeof bad === "string" ? bad : JSON.stringify(bad));
    expect(fromCloud()).toEqual(notTaken(why));
    // Kept, to be looked at; the next --to-cloud takes it away.
    expect(wips()).toEqual([`refs/heads/wip/pass-${HEX()}`]);
  });

  it("refuses files that aren't committed, and goes alone", () => {
    cloudPass();
    fs.writeFileSync(path.join(work, "loose"), "");
    expect(fromCloud()).toEqual(notTaken(/clean/));
    fs.rmSync(path.join(work, "loose"));
    expect(tool("--from-cloud", "--piece").stdout).toMatch(/alone/);
    expect(tool("--to-cloud", "--only", "jest").stdout).toMatch(/alone/);
  });
});

// CI-15: some checks read the pull request's text. They are ready's own, run on main's copy of each
// guard; here one stand-in guard wants a line whenever the tree holds `needs-text`.
describe("CI-15: the pull request's text", () => {
  const GUARD = "scripts/old-name-allowlist-guard.js";
  const WANTS = `const fs = require("fs");
    if (fs.existsSync("needs-text") && !/SAID/.test(process.env.PR_BODY)) process.exit(1);`;
  const needsText = (guard = WANTS) => {
    git("switch", "-q", "main");
    fs.mkdirSync(path.join(work, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(work, GUARD), guard);
    git("add", "-A");
    git("commit", "-qm", "guard");
    git("push", "-q", "origin", "main");
    git("switch", "-q", "batch/x");
    git("merge", "-q", "--no-edit", "main");
    commit("needs-text");
  };
  const text = (body) => {
    const file = path.join(root, "body.md");
    fs.writeFileSync(file, body);
    return ["--pr-body", file];
  };
  const NEEDED = "Title\n\nSAID: yes, `$(no)` \u00e9\n";

  it.each([
    ["none", () => []],
    ["one without the line", () => text("Title\n")]
  ])(
    "--to-cloud sends nothing when a check needs it and gets %s",
    (n, more) => {
      needsText();
      expect(tool("--to-cloud", ...more()).status).toBe(2);
      expect(wips()).toEqual([]);
    }
  );

  it("a check that is ended before it answers is no pass", () => {
    needsText(`process.kill(process.pid, "SIGKILL");`);
    expect(tool("--to-cloud").status).toBe(2);
    expect(wips()).toEqual([]);
  });

  it("travels on a branch of its own, the tested commit unchanged", () => {
    needsText();
    const sha = git("rev-parse", "HEAD");
    expect(tool("--to-cloud", ...text(NEEDED)).status).toBe(0);
    expect(wips().sort()).toEqual([
      `refs/heads/wip/check-${HEX()}`,
      `refs/heads/wip/text-${HEX()}`
    ]);
    expect(remote()[`refs/heads/wip/check-${HEX()}`]).toBe(sha);
    git("fetch", "-q", "origin", `wip/text-${HEX()}`);
    expect(git("ls-tree", "--name-only", "FETCH_HEAD")).toBe("pr-body.md");
    expect(run("git", ["show", "FETCH_HEAD:pr-body.md"]).stdout).toBe(NEEDED);
  });

  it("an earlier run's text doesn't stay for one sent without", () => {
    expect(tool("--to-cloud", ...text(NEEDED)).status).toBe(0);
    expect(tool("--to-cloud").status).toBe(0);
    expect(wips()).toEqual([`refs/heads/wip/check-${HEX()}`]);
  });

  it("goes with an earlier try's branches", () => {
    expect(tool("--to-cloud", ...text(NEEDED)).status).toBe(0);
    commit("c");
    expect(tool("--to-cloud").status).toBe(0);
    expect(wips()).toEqual([`refs/heads/wip/check-${HEX()}`]);
  });

  it("--from-cloud takes no pass under a text a check refuses, and deletes the text's branch", () => {
    needsText();
    expect(tool("--to-cloud", ...text(NEEDED)).status).toBe(0);
    cloudPass();
    expect(tool("--from-cloud", ...text("Title\n")).status).toBe(2);
    expect(fs.existsSync(kept())).toBe(false);
    expect(tool("--from-cloud", ...text(NEEDED)).status).toBe(0);
    expect(wips()).toEqual([]);
  });

  it("--push reads it again: none, or one without the line, pushes nothing", () => {
    needsText();
    passes();
    for (const more of [[], text("Title\n")])
      expect(tool("--push", ...more).status).toBe(2);
    expect(events()).toEqual([]);
    expect(Object.keys(remote())).toEqual(["HEAD", "refs/heads/main"]);
    expect(tool("--push", ...text(NEEDED)).status).toBe(0);
    expect(remote()["refs/heads/batch/x"]).toBe(git("rev-parse", "HEAD"));
  });

  it("--pr-body with no file is refused", () => {
    expect(tool("--to-cloud", "--pr-body").status).toBe(2);
    expect(wips()).toEqual([]);
  });
});
