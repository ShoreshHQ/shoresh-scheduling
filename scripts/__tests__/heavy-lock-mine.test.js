/**
 * Tests take turns on the Mac: `heavy-lock.sh mine` lets through only a process inside the current
 * turn (skills/helper-brief/heavy-lock.sh), and Jest and Node's test runner ask it before they start
 * (skills/helper-brief/in-turn.js). Each test uses a lock folder of its own, never the Mac's.
 */
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "../..");
const SCRIPT = path.join(ROOT, "skills/helper-brief/heavy-lock.sh");
let at;
let started;
const file = (name) => path.join(at, name);
// No CI here: these tests run on GitHub too, and ask what a Mac would be told.
const env = (extra = {}) => ({
  PATH: process.env.PATH,
  HEAVY_LOCK: file("heavy"),
  HEAVY_POLL: "0.05",
  ...extra
});
const sh = (args, extra) =>
  spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8", env: env(extra) });
const load = (extra) =>
  spawnSync(
    process.execPath,
    ["-e", 'require("./skills/helper-brief/in-turn.js"); console.log("ran")'],
    { cwd: ROOT, encoding: "utf8", env: env(extra) }
  );
const startOf = (pid) =>
  spawnSync("env", ["-u", "TZ", "ps", "-o", "lstart=", "-p", String(pid)], {
    encoding: "utf8"
  }).stdout.trim();
/** The lock held by another session: what took it is a program that isn't above this test. */
const othersTurn = (byRun) => {
  const child = spawn("sleep", ["60"], { stdio: "ignore" });
  started.push(child);
  const line = "other (build, since 00:00)";
  fs.mkdirSync(file("heavy.lock"));
  fs.writeFileSync(file("heavy.owner"), `${line}\n`);
  if (byRun) fs.writeFileSync(file("heavy.time"), `${line}\n\nrun\n`);
  fs.writeFileSync(
    file("heavy.who"),
    `${line}\n${child.pid}|${startOf(child.pid)}\n`
  );
};

beforeEach(() => {
  at = fs.mkdtempSync(path.join(os.tmpdir(), "heavy-mine-"));
  started = [];
});
afterEach(() => {
  started.forEach((child) => child.kill("SIGKILL"));
  fs.rmSync(at, { recursive: true, force: true });
});

describe("a test run outside a turn", () => {
  it("is refused when nothing is held, in one line that gives the command", () => {
    const out = load();
    expect(out.status).toBe(1);
    expect(out.stdout).toBe("");
    expect(out.stderr.trim().split("\n")).toHaveLength(1);
    // The whole path, so it works from cloudflare/ and core/ too.
    expect(out.stderr).toContain(`${SCRIPT} run `);
    expect(out.stderr).toContain("[--minutes N] -- <your command>");
  });

  it("is refused while another session holds the lock", () => {
    othersTurn();
    expect(load().status).toBe(1);
  });

  it("is refused while another session's `run` has the turn", () => {
    othersTurn(true);
    expect(load().status).toBe(1);
  });

  it("goes through on GitHub", () => {
    expect(sh(["mine"], { CI: "true" }).status).toBe(0);
    expect(load({ CI: "true" }).stdout).toBe("ran\n");
  });

  it("goes through inside `run`, however deep", () => {
    const out = sh([
      "run",
      "me",
      "tests",
      "--",
      "bash",
      "-c",
      `bash -c 'bash "${SCRIPT}" mine echo went'`
    ]);
    expect([out.status, out.stdout]).toEqual([0, "went\n"]);
  });

  const TREE = path.basename(ROOT);
  it.each([TREE, `${TREE}-more`, `ready-${TREE}-123`])(
    "goes through for a turn %s took with wait, which records the session",
    (name) => {
      expect(sh(["wait", name, "tests"]).status).toBe(0);
      expect(load().stdout).toBe("ran\n");
    }
  );

  it("goes through with another clock than the turn was taken with", () => {
    const zones = [{ TZ: "UTC" }, { TZ: "Asia/Tokyo" }, {}];
    for (const taken of zones) {
      expect(sh(["wait", TREE, "tests"], taken).status).toBe(0);
      for (const asked of zones)
        expect([taken, asked, load(asked).stdout]).toEqual([
          taken,
          asked,
          "ran\n"
        ]);
      expect(sh(["release", TREE]).status).toBe(0);
    }
  });

  it("is refused while a helper of the same session, in another worktree, has the turn", () => {
    expect(sh(["take", "elsewhere", "tests"]).status).toBe(0);
    expect(load().status).toBe(1);
  });

  it("is refused while a holder with no record has the lock: whose it is can't be told", () => {
    fs.mkdirSync(file("heavy.lock"));
    fs.writeFileSync(file("heavy.owner"), "old (build, since 00:00)\n");
    expect(load().status).toBe(1);
  });

  it("is what Jest and both of Node's ways in ask", () => {
    const read = (name) => fs.readFileSync(path.join(ROOT, name), "utf8");
    expect(read("jest/build-connector.js")).toContain(
      'require("../skills/helper-brief/in-turn")'
    );
    expect(read("cloudflare/test/limit.ts")).toContain(
      'import "../../skills/helper-brief/in-turn.js"'
    );
    const { scripts } = JSON.parse(read("cloudflare/package.json"));
    for (const name of ["test", "app:test"]) {
      expect(scripts[name]).toContain(
        "node --test --require ../skills/helper-brief/in-turn.js"
      );
    }
    // At the root, so a run from there with --manifest-path asks too; Windows can't start a .sh.
    expect(read(".cargo/config.toml")).toContain(
      '[target.\'cfg(target_os = "macos")\']\nrunner = "skills/helper-brief/heavy-lock.sh mine"'
    );
  });
});
