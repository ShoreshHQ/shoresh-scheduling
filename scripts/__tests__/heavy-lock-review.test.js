/**
 * What an independent review found in heavy-lock.sh (2026-12-30): the line never stops for
 * everyone while older copies wait in it, a running `run` keeps its turn against `release` and
 * against programs that leave its process group, and a turn covers only its own worktree. Each
 * test uses a lock folder of its own, never the Mac's.
 */
const { spawn, spawnSync, execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "../..");
const SCRIPT = path.join(ROOT, "skills/helper-brief/heavy-lock.sh");
let at;
let started;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const file = (name) => path.join(at, name);
// No CI here: these tests run on GitHub too, and ask what a Mac would be told.
const env = (extra = {}) => ({
  PATH: process.env.PATH,
  HEAVY_LOCK: file("heavy"),
  HEAVY_POLL: "0.05",
  ...extra
});
const sh = (args, extra, script = SCRIPT) =>
  spawnSync("bash", [script, ...args], { encoding: "utf8", env: env(extra) });
const track = (child) => {
  const w = { child, ended: false, err: "" };
  child.stderr && child.stderr.on("data", (d) => (w.err += d));
  w.done = new Promise((resolve) =>
    child.on("exit", (code) => {
      w.ended = true;
      resolve(code);
    })
  );
  started.push(w);
  return w;
};
const run = (name, script, args = [], extra = {}) =>
  track(
    spawn(
      "bash",
      [SCRIPT, "run", name, "build", ...args, "--", "bash", "-c", script],
      {
        env: env(extra),
        stdio: ["ignore", "ignore", "pipe"]
      }
    )
  );
const read = (name) => {
  try {
    return fs.readFileSync(file(name), "utf8");
  } catch {
    return "";
  }
};
const held = () => fs.existsSync(file("heavy.lock"));
const tickets = () => {
  try {
    return fs
      .readdirSync(file("heavy.queue"))
      .filter((f) => f[0] !== ".")
      .sort();
  } catch {
    return [];
  }
};
const until = async (what, test, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (test()) return;
    await sleep(20);
  }
  throw new Error(`gave up waiting for ${what}`);
};
const alive = (pid) => {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
};
const startOf = (pid) =>
  spawnSync("env", ["-u", "TZ", "ps", "-o", "lstart=", "-p", String(pid)], {
    encoding: "utf8"
  }).stdout.trim();
// Whether the program the job left in a group of its own is in the holder's record.
const noted = () => {
  const pid = read("pid-left").trim();
  return pid !== "" && read("heavy.who").includes(`\n${pid}|`);
};
/** A job that starts a program in a process group of its own, as `set -m` and Chrome do. */
const leaves = (after) =>
  `set -m; (while [ ! -f "${at}/go" ]; do sleep 0.05; done) & echo $! >"${at}/pid-left"; sleep 1; ${after}`;

beforeEach(() => {
  at = fs.mkdtempSync(path.join(os.tmpdir(), "heavy-review-"));
  started = [];
});
afterEach(async () => {
  [Number(read("pid-left").trim()), ...started.map((w) => w.child.pid)].forEach(
    (pid) => {
      if (!pid) return;
      try {
        process.kill(pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
  );
  await Promise.all(started.map((w) => w.done));
  fs.rmSync(at, { recursive: true, force: true });
});

it("gives the turn to the first in line when the one next is an older copy's further back", async () => {
  const extra = { HEAVY_PASSED_SECS: "0" };
  const holder = run(
    "holder",
    `while [ ! -f "${at}/go" ]; do sleep 0.05; done`,
    ["--minutes", "1"]
  );
  await until("held", () => read("heavy.who").split("\n").length > 3);
  const short = run("short", "true", ["--minutes", "1"], extra);
  await until("in line", () => tickets().length === 1);
  // An older copy's ticket, four lines, behind it. Its process never looks at the lock.
  const old = track(spawn("sleep", ["60"], { stdio: "ignore" }));
  const [sec, count] = tickets()[0].split("-");
  const behind = `${sec}-${String(Number(count) + 1).padStart(6, "0")}`;
  fs.writeFileSync(
    file(`heavy.queue/${behind}`),
    `${old.child.pid}\n${startOf(old.child.pid)}\nold\nbuild\n`
  );
  fs.writeFileSync(file("go"), "");
  await until("the first in line has had it", () => short.ended);
  expect(await short.done).toBe(0);
  expect(await holder.done).toBe(0);
}, 30000);

it("refuses to let go by name while that name's `run` job works, and allows it once all is gone", async () => {
  const w = run("mine", `echo $$ >"${at}/pid-left"; exec sleep 60`);
  await until("the job runs", () => read("pid-left").trim() !== "");
  await until("recorded", () => read("heavy.who").split("\n").length > 3);
  const out = sh(["release", "mine"]);
  expect(out.status).toBe(1);
  expect(out.stderr).toContain("still runs");
  expect(held()).toBe(true);
  w.child.kill("SIGKILL");
  process.kill(Number(read("pid-left")), "SIGKILL");
  await w.done;
  await until("gone", () => !alive(read("pid-left")));
  expect(sh(["release", "mine"]).status).toBe(0);
  expect(held()).toBe(false);
}, 30000);

it("keeps the turn while a program that left the job's process group runs", async () => {
  const w = run("mine", leaves("exit 5"));
  await until("it says they still run", () => w.err.includes("still run"));
  expect(w.ended).toBe(false);
  expect(held()).toBe(true);
  fs.writeFileSync(file("go"), "");
  expect(await w.done).toBe(5);
  expect(held()).toBe(false);
}, 30000);

it("stops a program that left the job's process group, when stopped", async () => {
  const w = run("mine", leaves("wait"));
  await until("the job runs", () => read("pid-left").trim() !== "");
  await sleep(1500);
  w.child.kill("SIGTERM");
  expect(await w.done).toBe(143);
  expect(alive(read("pid-left").trim())).toBe(false);
  expect(held()).toBe(false);
}, 30000);

it("never takes a stranger's programs for the job's once the job's id is another's", async () => {
  // A stand-in `ps`: once armed, the job's id has a new start time and a stranger's program is its
  // child, as when the job has ended and the system has given its id away.
  const stranger = track(spawn("sleep", ["60"], { stdio: "ignore" }));
  const bin = file("bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "ps"),
    [
      "#!/bin/bash",
      `if [ "$1" = "-axo" ] && [ -f "${at}/armed" ]; then`,
      `  job=$(cat "${at}/pid-job")`,
      '  /bin/ps "$@" | awk -v job="$job" -v it=' +
        `${stranger.child.pid}` +
        ' \'$1 == job || $1 == it { next } { print } END { print job, 1, "Mon Jan 1 00:00:00 2001"; print it, job, "Mon Jan 1 00:00:01 2001" }\'',
      `  echo >>"${at}/looked"`,
      "  exit 0",
      "fi",
      'exec /bin/ps "$@"'
    ].join("\n"),
    { mode: 0o755 }
  );
  // The job ends and leaves a program of its own in its group, so the turn is kept.
  const w = run(
    "mine",
    `echo $$ >"${at}/pid-job"; (while [ ! -f "${at}/go" ]; do sleep 0.05; done) & echo $! >"${at}/pid-left"; sleep 1`,
    [],
    { PATH: `${bin}:${process.env.PATH}` }
  );
  await until("it says they still run", () => w.err.includes("still run"));
  fs.writeFileSync(file("armed"), "");
  await until("it has looked", () => read("looked").length > 2);
  w.child.kill("SIGTERM");
  expect(await w.done).toBe(143);
  expect(alive(stranger.child.pid)).toBe(true);
}, 30000);

it("drops a noted program once its id is another's, and doesn't stop what has it now", async () => {
  // Once armed, the stand-in `ps` gives the noted program's id a new start time, as when it has
  // ended and the system has given the id to a stranger, which is no child of the job.
  const bin = file("bin");
  const now = "Mon Jan 1 00:00:01 2001";
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "ps"),
    [
      "#!/bin/bash",
      `if [ -f "${at}/armed" ]; then`,
      `  it=$(cat "${at}/pid-left")`,
      `  if [ "$*" = "-o lstart= -p $it" ]; then echo "${now}"; exit 0; fi`,
      '  if [ "$1" = "-axo" ]; then',
      `    /bin/ps "$@" | awk -v it="$it" '$1 == it { print it, 1, "${now}"; next } { print }'`,
      `    echo >>"${at}/looked"`,
      "    exit 0",
      "  fi",
      "fi",
      'exec /bin/ps "$@"'
    ].join("\n"),
    { mode: 0o755 }
  );
  const w = run("mine", leaves("wait"), [], {
    PATH: `${bin}:${process.env.PATH}`
  });
  await until("noted", () => noted());
  fs.writeFileSync(file("armed"), "");
  await until("it has looked", () => read("looked").length > 2);
  w.child.kill("SIGTERM");
  expect(await w.done).toBe(143);
  expect(alive(read("pid-left").trim())).toBe(true);
}, 30000);

it("keeps a program that left the job's group in the record, so it counts once the script is killed", async () => {
  const w = run("mine", `echo $$ >"${at}/pid-job"; ${leaves("wait")}`);
  await until("noted", () => noted());
  w.child.kill("SIGKILL");
  process.kill(-Number(read("pid-job")), "SIGKILL");
  await w.done;
  await until("the job is gone", () => !alive(read("pid-job").trim()));
  const out = sh(["release", "mine"]);
  expect(out.status).toBe(1);
  expect(out.stderr).toContain("still runs");
  expect(held()).toBe(true);
}, 30000);

it("doesn't take a noted id that now leads another group for a dead run's job", async () => {
  const group = track(
    spawn("sleep", ["60"], { stdio: "ignore", detached: true })
  );
  const gone = spawnSync("bash", ["-c", "echo $$"], { encoding: "utf8" });
  const dead = `${gone.stdout.trim()}|Mon Jan  1 00:00:00 2001`;
  const line = "dead (build, since 00:00)";
  fs.mkdirSync(file("heavy.lock"));
  fs.writeFileSync(file("heavy.owner"), `${line}\n`);
  fs.writeFileSync(file("heavy.time"), `${line}\n\nrun\n`);
  // The script, the job, and a program the job started: all gone; the last id leads a group now.
  fs.writeFileSync(
    file("heavy.who"),
    `${line}\n${dead}\n${dead}\n${group.child.pid}|Mon Jan  1 00:00:00 2001\n`
  );
  const next = run("next", "true", [], {
    HEAVY_NONAME_SECS: "1",
    HEAVY_STALE_SECS: "600"
  });
  await until("it says it looks gone", () => next.ended);
  expect(await next.done).toBe(3);
  expect(next.err).toContain("looks gone");
}, 30000);

it("lets the lock go when `wait` can't say it is yours", async () => {
  expect(sh(["take", "first", "build"]).status).toBe(0);
  const w = track(
    spawn("bash", [SCRIPT, "wait", "next", "build"], {
      env: env(),
      stdio: ["ignore", "pipe", "pipe"]
    })
  );
  // Its reader goes away while it waits in line.
  w.child.stdout.destroy();
  await until("it is in line", () => w.err.includes("In line"));
  expect(sh(["release", "first"]).status).toBe(0);
  expect(await w.done).not.toBe(0);
  expect(held()).toBe(false);
}, 30000);

it("doesn't let a test through on the turn of a worktree whose name starts with its own", () => {
  const repo = file("look");
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-C",
        repo,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        ...args
      ],
      {
        stdio: "pipe"
      }
    );
  fs.mkdirSync(path.join(repo, "skills/helper-brief"), { recursive: true });
  const copy = path.join(repo, "skills/helper-brief/heavy-lock.sh");
  fs.copyFileSync(SCRIPT, copy);
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "a");
  git("worktree", "add", "-q", file("look-joined"), "-b", "joined");
  for (const name of ["look-joined", "ready-look-joined-12"]) {
    expect(sh(["wait", name, "tests"]).status).toBe(0);
    expect(sh(["mine"], {}, copy).status).toBe(1);
    expect(sh(["release", name]).status).toBe(0);
  }
  expect(sh(["wait", "look-more", "tests"]).status).toBe(0);
  expect(sh(["mine"], {}, copy).status).toBe(0);
});

it("holds a bare `node --test` of a test that starts programs to a turn", () => {
  const test = file("bare.test.mjs");
  fs.writeFileSync(
    test,
    `import ${JSON.stringify(path.join(ROOT, "cloudflare/local/program.ts"))};\n` +
      'import it from "node:test";\nit("ran", () => {});\n'
  );
  const bare = (extra) =>
    spawnSync(process.execPath, ["--test", test], {
      encoding: "utf8",
      env: env(extra)
    });
  const out = bare();
  expect(out.status).toBe(1);
  expect(out.stdout + out.stderr).toContain("Not run: tests take turns");
  expect(bare({ CI: "true" }).status).toBe(0);
});
