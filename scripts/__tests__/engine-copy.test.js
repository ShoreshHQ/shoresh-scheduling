/**
 * A new worktree has no built engine (core/target is not in git). core/build-wasm.sh puts each engine
 * it builds on a shelf on this Mac, by the hash of what it was built from; heavy-lock.sh takes it from
 * there before a job joins the line, and the tests refuse a missing or stale one (77 helper runs failed
 * from 2026-12-25 to 2027-01-02). Each test uses a made-up repository, shelf and lock folder.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "../..");
const PLAIN = "core/target/wasm32-unknown-unknown/release/engine.wasm";
const LIVE = "core/target/live/wasm32-unknown-unknown/release/engine.wasm";
const COPIED = ["heavy-lock.sh", "engine.sh", "engine-here.js"];

let at, repo;
const env = (extra = {}) => ({
  PATH: process.env.PATH,
  HOME: at,
  HEAVY_LOCK: path.join(at, "heavy"),
  HEAVY_POLL: "0.05",
  ENGINE_SHELF: path.join(at, "shelf"),
  ...extra
});
const sh = (cwd, cmd, args, extra) =>
  spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    env: env(extra),
    timeout: 60000
  });
const git = (cwd, ...args) =>
  sh(cwd, "git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args]);
const put = (tree, name, text) => {
  fs.mkdirSync(path.dirname(path.join(tree, name)), { recursive: true });
  fs.writeFileSync(path.join(tree, name), text);
};
const has = (tree, name) => fs.existsSync(path.join(tree, name));
const text = (tree, name) => fs.readFileSync(path.join(tree, name), "utf8");
const script = (tree, name) => path.join(tree, "skills/helper-brief", name);
/** `core/build-wasm.sh` with a stand-in compiler, which writes `bytes` where cargo would. */
const build = (tree, bytes, args = [], extra = {}, meanwhile = "") => {
  put(
    at,
    "bin/cargo",
    `#!/bin/sh\ncase "$*" in *target/live*) f=${LIVE} ;; *) f=${PLAIN} ;; esac\nf=\${f#core/}; mkdir -p "\${f%/*}"; printf %s "${bytes}" >"$f"\n${meanwhile}\n`
  );
  put(at, "bin/rustc", "#!/bin/sh\necho /sysroot\n");
  fs.chmodSync(path.join(at, "bin/cargo"), 0o755);
  fs.chmodSync(path.join(at, "bin/rustc"), 0o755);
  // Inside a turn of its own, as a real build is.
  return sh(
    tree,
    "bash",
    [
      script(tree, "heavy-lock.sh"),
      "run",
      "b",
      "build",
      "--",
      "sh",
      "core/build-wasm.sh",
      ...args
    ],
    { PATH: `${at}/bin:${process.env.PATH}`, ...extra }
  );
};
const LIVE_ARGS = ["--features", "live", "--target-dir", "target/live"];
const buildBoth = (tree) => {
  build(tree, "plain");
  build(tree, "live", LIVE_ARGS);
};
/** A new detached worktree, as a reviewer's is, in a folder of its own. */
const worktree = (name) => {
  const tree = path.join(at, name);
  git(repo, "worktree", "add", "--detach", tree);
  return tree;
};
const through = (tree, command, extra, cwd = tree) =>
  sh(
    cwd,
    "bash",
    [
      script(tree, "heavy-lock.sh"),
      "run",
      "t",
      "test",
      "--",
      "sh",
      "-c",
      command
    ],
    extra
  );
const opened = (tree, file, extra) =>
  sh(
    tree,
    "node",
    [
      "-e",
      "require(process.argv[1])(process.argv[2]); console.log('opened')",
      script(tree, "engine-here.js"),
      path.join(tree, file)
    ],
    extra
  );

beforeEach(() => {
  at = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "engine-copy-")));
  repo = path.join(at, "repo");
  for (const name of COPIED) {
    if (!has(ROOT, `skills/helper-brief/${name}`)) continue;
    put(
      repo,
      `skills/helper-brief/${name}`,
      text(ROOT, `skills/helper-brief/${name}`)
    );
  }
  put(repo, "core/build-wasm.sh", text(ROOT, "core/build-wasm.sh"));
  put(repo, "core/Cargo.lock", "lock 1");
  put(repo, "core/engine/src/lib.rs", "one");
  put(repo, ".gitignore", "target/\nnode_modules\n");
  put(repo, "package-lock.json", "{}");
  git(repo, "init", "-q");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "made up");
});
afterEach(() => fs.rmSync(at, { recursive: true, force: true }));

describe("a new worktree", () => {
  it("has both engines before its job runs, though the worktree that built them is gone", () => {
    const builder = worktree("builder");
    buildBoth(builder);
    git(repo, "worktree", "remove", "--force", builder);
    const fresh = worktree("elsewhere");
    const out = through(fresh, `cat ${PLAIN} ${LIVE}`);
    expect(out.stdout).toBe("plainlive");
    expect(out.stderr).toMatch(/Engine taken from the shelf/);
    expect(opened(fresh, PLAIN).stdout).toContain("opened");
  });

  it("is readied when another worktree's script runs a job inside it", () => {
    buildBoth(repo);
    const other = worktree("other");
    const fresh = worktree("fresh");
    expect(through(other, `cat ${PLAIN}`, {}, fresh).stdout).toBe("plain");
  });

  it.each([
    ["a new source file", "core/engine/src/new.rs"],
    ["the lock file", "core/Cargo.lock"],
    ["how it is built", "core/build-wasm.sh"],
    ["the toolchain", "core/rust-toolchain.toml"],
    ["a file with an accent in its name", "core/engine/src/\u00e9t\u00e9.rs"]
  ])("takes nothing after an uncommitted change to %s", (_, file) => {
    buildBoth(repo);
    const fresh = worktree("fresh");
    put(fresh, file, `${has(fresh, file) ? text(fresh, file) : ""}# changed\n`);
    const out = through(fresh, "echo ran");
    expect(out.stdout).toBe("ran\n");
    expect(out.stderr).toContain("heavy-lock.sh run");
    expect(has(fresh, PLAIN)).toBe(false);
  });

  it("has an engine of unknown or other sources replaced", () => {
    build(repo, "old");
    const fresh = worktree("fresh");
    through(fresh, "true");
    put(repo, "core/engine/src/lib.rs", "edited");
    build(repo, "new");
    put(fresh, "core/engine/src/lib.rs", "edited");
    put(fresh, LIVE, "built before stamps");
    build(repo, "new live", LIVE_ARGS);
    through(fresh, "true");
    expect([text(fresh, PLAIN), text(fresh, LIVE)]).toEqual([
      "new",
      "new live"
    ]);
  });

  it("is left with no half engine when a copy is cut off", () => {
    buildBoth(repo);
    const fresh = worktree("fresh");
    put(
      at,
      "cut/cp",
      '#!/bin/sh\nfor last; do :; done\nprintf pl >"$last"\nexit 1\n'
    );
    fs.chmodSync(path.join(at, "cut/cp"), 0o755);
    through(fresh, "true", { PATH: `${at}/cut:${process.env.PATH}` });
    const release = path.join(fresh, path.dirname(PLAIN));
    expect(fs.existsSync(release) ? fs.readdirSync(release) : []).toEqual([]);
  });

  it("is left alone on GitHub", () => {
    buildBoth(repo);
    const fresh = worktree("fresh");
    through(fresh, "true", { CI: "true" });
    expect(has(fresh, PLAIN)).toBe(false);
  });
});

describe("the shelf", () => {
  it("saves a build of sources it has, but not on GitHub or with warnings refused", () => {
    build(repo, "first");
    const fresh = worktree("fresh");
    build(fresh, "second");
    expect(text(fresh, PLAIN)).toBe("first");
    build(fresh, "third", [], { DENY_WARNINGS: "1" });
    expect(text(fresh, PLAIN)).toBe("third");
    build(fresh, "fourth", [], { CI: "true" });
    expect(text(fresh, PLAIN)).toBe("fourth");
  });

  it("shelves nothing when a source changes during the build, and says so", () => {
    const edit =
      "echo edited >core/engine/src/lib.rs 2>/dev/null || echo edited >engine/src/lib.rs";
    const out = build(repo, "mixed", [], {}, edit);
    expect(out.status).not.toBe(0);
    expect(out.stderr).toContain("sources changed during the build");
    expect(has(repo, PLAIN)).toBe(false);
    const shelved = path.join(at, "shelf");
    expect(fs.existsSync(shelved) ? fs.readdirSync(shelved) : []).toEqual([]);
  });

  it("keeps the newest ten", () => {
    const old = (n) => path.join(at, "shelf", String(n).padStart(40, "0"));
    for (let n = 1; n <= 12; n++) {
      fs.mkdirSync(old(n), { recursive: true });
      fs.utimesSync(old(n), n, n);
    }
    build(repo, "plain");
    expect(fs.readdirSync(path.join(at, "shelf"))).toHaveLength(10);
    expect([1, 2, 3, 4].map((n) => fs.existsSync(old(n)))).toEqual([
      false,
      false,
      false,
      true
    ]);
  });
});

describe("a test that opens the engine", () => {
  it("is refused a missing one, with the command that builds it", () => {
    const out = opened(repo, LIVE);
    expect(out.status).not.toBe(0);
    expect(out.stderr).toMatch(
      /heavy-lock\.sh run repo .*build-wasm\.sh --features live --target-dir target\/live/
    );
    expect(opened(repo, LIVE, { CI: "true" }).stdout).toContain("opened");
  });

  it("is refused a stale one until it is built again, in the same job or not", () => {
    build(repo, "plain");
    put(repo, "core/engine/src/lib.rs", "edited");
    expect(opened(repo, PLAIN).stderr).toContain("other core sources");
    build(repo, "plain 2");
    expect(opened(repo, PLAIN).stdout).toContain("opened");
  });

  it("takes one with no stamp, or one cargo has built since, as it is", () => {
    build(repo, "plain");
    put(repo, "core/engine/src/lib.rs", "edited");
    put(repo, PLAIN, "built since by cargo itself");
    put(repo, LIVE, "built before stamps");
    expect(opened(repo, PLAIN).stdout).toContain("opened");
    expect(opened(repo, LIVE).stdout).toContain("opened");
  });
  it("is refused by the rulebook's tests in the same words", () => {
    const { loadModule } = require("../../rulebook/differential/wasmEngine");
    const github = process.env.CI;
    delete process.env.CI;
    try {
      expect(() => loadModule(path.join(repo, PLAIN))).toThrow(
        /heavy-lock\.sh run/
      );
    } finally {
      if (github !== undefined) process.env.CI = github;
    }
  });
});
