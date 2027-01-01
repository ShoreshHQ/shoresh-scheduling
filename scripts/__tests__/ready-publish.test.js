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
if (method === "GET" && at.startsWith("actions/workflows/")) {
  const night = { conclusion: "success", created_at: new Date().toISOString() };
  console.log(JSON.stringify({ workflow_runs: at.includes("branch=main") ? [night] : [] }));
} else if (method === "GET" && (m = /^commits\\/([0-9a-f]{40})$/.exec(at))) {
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
    expectRefused(/no pass/);
    passes({ finished: "" });
    expectRefused(/no pass/);
    passes({ version: "older" });
    expectRefused(/no pass/);
    passes({ tree: "x" });
    expectRefused(/no pass/);
  });

  it("a stacked piece's record", () => {
    passes({ base: "lower" });
    expectRefused(/stacked on lower/);
  });

  it("a record in which nothing ran whole: --push sends the branch alone, so GitHub runs everything", () => {
    for (const parts of [[], undefined]) {
      commit(`c${parts}`);
      passes({ parts });
      expect(tool("--publish").status).toBe(2);
      expect(tool("--push").status).toBe(0);
      expect(events()).toEqual([]);
      expect(remote()).toEqual({
        HEAD: git("rev-parse", "origin/main"),
        "refs/heads/main": git("rev-parse", "origin/main"),
        "refs/heads/batch/x": git("rev-parse", "HEAD")
      });
    }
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

describe("a batch while GitHub's last runs were bad (pace.js)", () => {
  const answers = ({ took, night }) => {
    const runs = Array.from({ length: 3 }, (_, id) => ({
      id,
      head_branch: `batch/y${id}`,
      run_attempt: 1,
      run_started_at: "2027-01-01T10:00:00Z",
      updated_at: `2027-01-01T10:${took}:00Z`
    }));
    const nights = [
      { conclusion: night, created_at: new Date().toISOString(), html_url: "u" }
    ];
    const say = (value) => `echo '${JSON.stringify(value)}'`;
    seal.expect(
      "gh",
      `#!/bin/bash\ncase "$*" in\n*branch=main*) ${say({ workflow_runs: nights })} ;;\n*workflows/ci.yml/*) ${say({ workflow_runs: runs })} ;;\n*/jobs*) ${say({ jobs: [{ conclusion: "success", steps: [] }] })} ;;\n*) ${say({ workflow_runs: [] })} ;;\nesac\n`
    );
  };
  it.each([
    [
      "slow",
      { took: 59, night: "success" },
      "Slower checks: it is being split"
    ],
    ["red at night", { took: 18, night: "failure" }, "Nightly run: fixed here"]
  ])("%s: is not pushed until its text says what is done", (_, bad, line) => {
    passes({ parts: [] });
    answers(bad);
    expect(tool("--push").status).toBe(2);
    expect(Object.keys(remote())).toEqual(["HEAD", "refs/heads/main"]);
    const said = path.join(root, "said.md");
    fs.writeFileSync(said, `${line}\n`);
    expect(tool("--push", "--pr-body", said).status).toBe(0);
  });
});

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

  it("a check that is ended before it answers is no pass", () => {
    needsText(`process.kill(process.pid, "SIGKILL");`);
    passes();
    expect(tool("--push").status).toBe(2);
    expect(Object.keys(remote())).toEqual(["HEAD", "refs/heads/main"]);
  });

  it("--push reads it: none, or one without the line, pushes nothing", () => {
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
    passes();
    expect(tool("--push", "--pr-body").status).toBe(2);
    expect(Object.keys(remote())).toEqual(["HEAD", "refs/heads/main"]);
  });
});
