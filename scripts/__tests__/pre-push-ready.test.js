const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const { createSeal } = require("./data/sealed-run");

// CI-13 (docs/ci-setup.md): a branch is pushed only with a recorded `npm run ready` pass for that
// commit's files, with the remote's main in it. Proved in a throwaway clone whose remote is a bare
// folder beside it: git can use no other transport (GIT_ALLOW_PROTOCOL=file).

const SCRIPTS = path.join(__dirname, "..");
const HOOK = path.join(SCRIPTS, "pre-push-ready.js");
const find = (name) =>
  execFileSync("/bin/bash", ["-c", `command -v ${name}`], {
    encoding: "utf8"
  }).trim();

let seal;
let root;
let work;
let env;

const run = (cmd, args, cwd = work) =>
  spawnSync(cmd, args, { cwd, env, encoding: "utf8", timeout: 60000 });
const git = (...args) => {
  const out = run("git", args);
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr}`);
  return out.stdout.trim();
};
const commit = (file, text = file) => {
  fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
  fs.writeFileSync(path.join(work, file), text);
  git("add", "-A");
  git("commit", "-qm", file);
  return git("rev-parse", "HEAD");
};
/** Writes the record a finished `ready` run leaves (ready.test.js proves when it does). */
const passes = (rev = "HEAD", text) => {
  const tree = git("rev-parse", `${rev}^{tree}`);
  const file = path.join(work, ".git", "ready", "pass", `${tree}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text ?? JSON.stringify({ tree, finished: "now" }));
};
const push = (...specs) => run("git", ["push", "origin", ...specs]);
const expectRefused = (out, why) => {
  expect(out.status).not.toBe(0);
  expect(out.stderr).toContain("Push refused");
  if (why) expect(out.stderr).toMatch(why);
};
const expectPushed = (out) =>
  expect([out.status, out.stderr]).toEqual([0, expect.any(String)]);
const remoteHas = (ref) => git("ls-remote", "origin", ref) !== "";

beforeEach(() => {
  seal = createSeal();
  seal.expect(
    "git",
    `#!/bin/bash\nexport GIT_ALLOW_PROTOCOL=file GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1\nexec ${JSON.stringify(find("git"))} "$@"\n`
  );
  env = seal.env();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "pre-push-"));
  work = path.join(root, "work");
  run("git", ["init", "-q", "--bare", "-b", "main", "remote.git"], root);
  run("git", ["init", "-q", "-b", "main", "work"], root);
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.com");
  git("remote", "add", "origin", path.join(root, "remote.git"));
  commit("scripts/ready.js", "// ready");
  git("push", "-q", "origin", "main");
  git("switch", "-qc", "feat");
  const installed = run(process.execPath, [HOOK, "install"]);
  expect(installed.stdout).toContain("Installed");
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  seal.finish();
});

describe("CI-13: what the pre-push hook refuses", () => {
  it("lets through a commit with a recorded pass", () => {
    commit("a.txt");
    passes();
    expectPushed(push("feat"));
    expect(remoteHas("refs/heads/feat")).toBe(true);
  });

  it("no pass, and says what to run", () => {
    commit("a.txt");
    expectRefused(push("feat"), /npm run ready/);
    expect(remoteHas("refs/heads/feat")).toBe(false);
  });

  it("a pass for an older commit, or a file changed since", () => {
    commit("a.txt");
    passes();
    commit("a.txt", "changed");
    expectRefused(push("feat"), /no readable passing/);
  });

  it("main moved on, though this clone hasn't fetched it", () => {
    commit("a.txt");
    passes();
    const other = path.join(root, "other");
    run("git", ["clone", "-q", "remote.git", other], root);
    run(
      "git",
      [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "on"
      ],
      other
    );
    run("git", ["push", "-q", "origin", "main"], other);
    expectRefused(push("feat"), /main has moved on/);
  });

  it("a damaged record, an empty one, an unfinished one or one for another tree", () => {
    commit("a.txt");
    for (const text of [
      "{",
      "",
      "null",
      JSON.stringify({ tree: "x", finished: "now" })
    ]) {
      passes("HEAD", text);
      expectRefused(push("feat"), /no readable passing/);
    }
    passes("HEAD", JSON.stringify({ tree: git("rev-parse", "HEAD^{tree}") }));
    expectRefused(push("feat"), /no readable passing/);
  });

  it("judges every branch, not only the last one git names", () => {
    commit("a.txt");
    git("branch", "a-unproved");
    commit("b.txt");
    git("branch", "z-proved");
    passes();
    expectRefused(push("a-unproved", "z-proved"), /a-unproved: /);
    expect(remoteHas("refs/heads/z-proved")).toBe(false);
  });

  it("all of several branches when one has no pass", () => {
    commit("a.txt");
    passes();
    git("branch", "good");
    commit("b.txt");
    expectRefused(push("good", "feat"), /feat: there is no/);
    expect(remoteHas("refs/heads/good")).toBe(false);
  });

  it("checks the commit pushed, not the one checked out", () => {
    const bad = commit("a.txt");
    const good = commit("b.txt");
    passes(good);
    expectRefused(push(`${bad}:refs/heads/x`), /x: there is no/);
    git("switch", "-q", "main");
    expectPushed(push(`${good}:refs/heads/x`));
  });

  it("a remote that can't be asked where main is, saying so", () => {
    const head = commit("a.txt");
    passes();
    const out = spawnSync(
      process.execPath,
      [HOOK, "gone", path.join(root, "no-such.git")],
      {
        cwd: work,
        env,
        encoding: "utf8",
        input: `refs/heads/feat ${head} refs/heads/feat ${"0".repeat(40)}\n`
      }
    );
    expectRefused(out, /could not ask the remote where main is/);
  });

  it("not the top of a stack that has main in it, the pieces below unpushed", () => {
    commit("low.txt");
    git("switch", "-qc", "upper");
    commit("high.txt");
    passes();
    expectPushed(push("upper"));
  });

  it("a commit from before ready, from an older worktree too, with a message and no crash", () => {
    git("switch", "-q", "main");
    git("switch", "-qc", "old");
    git("rm", "-q", "scripts/ready.js");
    git("commit", "-qm", "before ready");
    const tree = path.join(root, "older");
    git("worktree", "add", "-q", "--detach", tree, "old");
    const out = run("git", ["push", "origin", "HEAD:refs/heads/old"], tree);
    expectRefused(out, /before 'npm run ready': merge origin\/main/);
  });

  it("not a deletion, a wip/ branch or a tag", () => {
    commit("a.txt");
    expectPushed(push("feat:refs/heads/wip/half"));
    expectPushed(push(":refs/heads/wip/half"));
    git("tag", "v1");
    expectPushed(push("v1"));
    passes();
    expectPushed(push("feat"));
    commit("b.txt");
    expectPushed(push(":refs/heads/feat"));
  });

  it("a branch only spelled like wip", () => {
    commit("a.txt");
    expectRefused(push("feat:refs/heads/wip-x"));
    expectRefused(push("feat:refs/heads/a/wip/x"));
  });
});

describe("CI-13: installing and removing", () => {
  const hook = () => path.join(work, ".git", "hooks", "pre-push");
  const tool = (arg) => run(process.execPath, [HOOK, arg]);

  it("removes its own hook only", () => {
    expect(tool("install").status).toBe(0);
    expect(tool("remove").stdout).toContain("Removed");
    expect(fs.existsSync(hook())).toBe(false);
    fs.writeFileSync(hook(), "#!/bin/sh\nexit 0\n");
    expect(tool("remove").status).toBe(1);
    expect(tool("install").status).toBe(1);
    expect(fs.readFileSync(hook(), "utf8")).toBe("#!/bin/sh\nexit 0\n");
  });

  it("asks for an older copy of itself to be removed first", () => {
    fs.appendFileSync(hook(), "\n// older\n");
    const out = tool("install");
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("remove it first");
  });
});
