/**
 * What heavy-lock.sh wait does about a holder that keeps the lock (skills/helper-brief/heavy-lock.sh):
 * after 45 minutes it asks whether the holder's job lives, keeps its place when it does, and
 * clears nothing ever. The limits are shortened to seconds here. Every program started is
 * stopped by its own process id before its folder is deleted.
 */
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SCRIPT = path.join(__dirname, "../../skills/helper-brief/heavy-lock.sh");
let at;
let started;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const env = (extra = {}) => ({
  PATH: process.env.PATH,
  HEAVY_LOCK: path.join(at, "heavy"),
  HEAVY_POLL: "0.05",
  ...extra
});
const lock = (...args) =>
  spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8", env: env() });
const track = (child) => {
  const w = { child, ended: false, out: "", err: "" };
  child.stdout && child.stdout.on("data", (d) => (w.out += d));
  child.stderr && child.stderr.on("data", (d) => (w.err += d));
  w.done = new Promise((resolve) =>
    child.on("close", (code) => {
      w.ended = true;
      resolve(code);
    })
  );
  started.push(w);
  return w;
};
const waiter = (name, extraEnv = {}) =>
  track(
    spawn("bash", [SCRIPT, "wait", name, "build"], {
      env: env(extraEnv),
      stdio: ["ignore", "pipe", "pipe"]
    })
  );
const file = (name) => path.join(at, name);
const owner = () => {
  try {
    return fs.readFileSync(file("heavy.owner"), "utf8").split(" ")[0];
  } catch {
    return null;
  }
};
const tickets = () => {
  try {
    return fs.readdirSync(file("heavy.queue")).filter((f) => f[0] !== ".");
  } catch {
    return [];
  }
};
const until = async (what, test, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (test()) return;
    await sleep(20);
  }
  throw new Error(`gave up waiting for ${what}`);
};
/** A lock as an older copy of the script leaves it: a folder and a name, nothing else. */
const oldStyleLock = (line = "holder (build, since 00:00)") => {
  fs.mkdirSync(file("heavy.lock"));
  fs.writeFileSync(file("heavy.owner"), `${line}\n`);
  return line;
};
const startOf = (pid) =>
  spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], {
    encoding: "utf8"
  }).stdout.trim();
/** A lock as this copy leaves it, recording `pid` as what took it. */
const recordedLock = (pid, start = startOf(pid)) => {
  const line = oldStyleLock();
  fs.writeFileSync(file("heavy.who"), `${line}\n${pid}|${start}\n`);
};
const stranger = () => {
  const child = spawn("sleep", ["300"], { stdio: "ignore" });
  track(child);
  return child;
};

describe("heavy-lock.sh wait, with a holder that keeps the lock", () => {
  beforeEach(() => {
    at = fs.mkdtempSync(path.join(os.tmpdir(), "heavy-holder-"));
    started = [];
  });
  afterEach(async () => {
    started.forEach((w) => {
      if (w.ended) return;
      // Its rest between looks (a child of it) holds its pipes open: stop that too, by process id.
      spawnSync("pgrep", ["-P", String(w.child.pid)], { encoding: "utf8" })
        .stdout.split("\n")
        .filter(Boolean)
        .forEach((pid) => {
          try {
            process.kill(Number(pid), "SIGKILL");
          } catch (error) {
            // It may have ended by itself since pgrep saw it.
            if (error.code !== "ESRCH") throw error;
          }
        });
      w.child.kill("SIGKILL");
    });
    await Promise.all(started.map((w) => w.done));
    fs.rmSync(at, { recursive: true, force: true });
  });

  it("records what took the lock, beside the name, and takes both away when let go", () => {
    expect(lock("take", "holder", "build").status).toBe(0);
    const [line, proc] = fs.readFileSync(file("heavy.who"), "utf8").split("\n");
    expect(line).toBe(fs.readFileSync(file("heavy.owner"), "utf8").trim());
    // The first program above the script that isn't a shell: here the test's own.
    expect(proc.split("|")[0]).toBe(String(process.pid));
    expect(lock("release", "holder").status).toBe(0);
    expect(fs.readdirSync(at)).toEqual([]);
  });

  it("records it for a waiter too, and takes both away when let go", async () => {
    oldStyleLock("first (build, since 00:00)");
    const w = waiter("second");
    await until("in line", () => tickets().length === 1);
    fs.rmSync(file("heavy.owner"));
    fs.rmdirSync(file("heavy.lock"));
    expect(await w.done).toBe(0);
    expect(fs.readFileSync(file("heavy.who"), "utf8")).toContain(
      `${process.pid}|`
    );
    expect(lock("release", "second").status).toBe(0);
    expect(fs.readdirSync(at)).toEqual([]);
  }, 20000);

  it("says so and stops after 45 minutes when it can't tell whether the job lives", async () => {
    // Taken by an older copy of the script: nothing recorded. Nothing is cleared.
    oldStyleLock();
    const w = waiter("patient", { HEAVY_STALE_SECS: "2" });
    expect(await w.done).toBe(3);
    expect(w.err).toContain("holder (build");
    expect(w.err).toContain("records nothing");
    expect(w.err).toContain("coordinator");
    expect(owner()).toBe("holder");
    expect(fs.existsSync(file("heavy.lock"))).toBe(true);
    expect(tickets()).toEqual([]);
  }, 20000);

  it("says so and stops after 45 minutes when what took the lock is gone", async () => {
    const gone = stranger();
    const start = startOf(gone.pid);
    gone.kill("SIGKILL");
    await track(gone).done;
    recordedLock(gone.pid, start);
    const w = waiter("patient", { HEAVY_STALE_SECS: "2" });
    expect(await w.done).toBe(3);
    expect(w.err).toContain("looks gone");
    expect(owner()).toBe("holder");
    expect(fs.existsSync(file("heavy.lock"))).toBe(true);
  }, 20000);

  it("keeps its place past 45 minutes while the holder's job looks alive, then gets its turn", async () => {
    recordedLock(stranger().pid);
    const w = waiter("patient", { HEAVY_STALE_SECS: "2" });
    await sleep(4000);
    expect(w.ended).toBe(false);
    expect(fs.readdirSync(file("heavy.queue"))).toHaveLength(1);
    expect(w.err).toContain("still waiting, your place in line is kept");
    expect(lock("release", "holder").status).toBe(0);
    expect(await w.done).toBe(0);
    expect(owner()).toBe("patient");
  }, 20000);

  it("stops at two hours even when the holder's job looks alive", async () => {
    recordedLock(stranger().pid);
    const w = waiter("patient", {
      HEAVY_STALE_SECS: "1",
      HEAVY_LIMIT_SECS: "3"
    });
    expect(await w.done).toBe(3);
    expect(w.err).toContain("past the limit");
    expect(owner()).toBe("holder");
  }, 20000);

  it("takes another holder's record for no record", async () => {
    // A record left by someone who has gone, beside a lock another copy of the script took.
    const gone = stranger();
    recordedLock(gone.pid);
    fs.writeFileSync(file("heavy.owner"), "newcomer (build, since 00:00)\n");
    const w = waiter("patient", { HEAVY_STALE_SECS: "2" });
    expect(await w.done).toBe(3);
    expect(w.err).toContain("records nothing");
  }, 20000);

  it("starts the 45 minutes again when the holder changes", async () => {
    oldStyleLock();
    const t0 = Date.now();
    const w = waiter("patient", { HEAVY_STALE_SECS: "3" });
    await sleep(2000);
    fs.writeFileSync(file("heavy.owner"), "other (build, since 00:00)\n");
    await sleep(1500);
    // Counted from the first holder it would be over by now.
    expect(w.ended).toBe(false);
    expect(await w.done).toBe(3);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(4000);
    expect(w.err).toContain("other (build");
  }, 20000);

  it("counts the time awake: a Mac that slept between two looks adds one look", async () => {
    oldStyleLock();
    const w = waiter("patient", { HEAVY_STALE_SECS: "4", HEAVY_GAP_SECS: "1" });
    await sleep(600);
    // The lid closes: the script stops for five seconds of the clock.
    w.child.kill("SIGSTOP");
    await sleep(5000);
    w.child.kill("SIGCONT");
    await sleep(1000);
    // Six seconds on the wall clock, about two awake: past the limit only if the sleep counted.
    expect(w.ended).toBe(false);
    expect(await w.done).toBe(3);
  }, 30000);

  it("says so after a minute when the lock folder has no owner name, clearing nothing", async () => {
    fs.mkdirSync(file("heavy.lock"));
    const w = waiter("patient", { HEAVY_NONAME_SECS: "2" });
    expect(await w.done).toBe(3);
    expect(w.err).toContain("no owner name");
    expect(w.err).toContain("coordinator");
    expect(fs.existsSync(file("heavy.lock"))).toBe(true);
    expect(tickets()).toEqual([]);
  }, 20000);

  it("doesn't mind a lock folder whose name arrives within the minute", async () => {
    fs.mkdirSync(file("heavy.lock"));
    const w = waiter("patient", { HEAVY_NONAME_SECS: "3" });
    await sleep(1000);
    fs.writeFileSync(file("heavy.owner"), "holder (build, since 00:00)\n");
    await sleep(3500);
    expect(w.ended).toBe(false);
  }, 20000);

  it("uses the limits the coordinator expects", () => {
    const src = fs.readFileSync(SCRIPT, "utf8");
    expect(src).toContain("HEAVY_STALE_SECS:-2700");
    expect(src).toContain("HEAVY_LIMIT_SECS:-7200");
    expect(src).toContain("HEAVY_NONAME_SECS:-60");
  });
});
