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
      w.endedAt = Date.now();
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
/**
 * A stand-in `sleep` that notes each rest the script takes between two looks at the lock, so a test
 * can wait for "the waiter has looked N times" instead of for a fixed time to pass.
 */
const napLog = () => {
  const bin = path.join(at, "nap-bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "sleep"),
    `#!/bin/bash\necho "$1" >>"${at}/naps"\nexec /bin/sleep "$@"\n`,
    { mode: 0o755 }
  );
  return { PATH: `${bin}:${process.env.PATH}` };
};
const naps = () => {
  try {
    return fs.readFileSync(file("naps"), "utf8").split("\n").length - 1;
  } catch {
    return 0;
  }
};
/** How long a test may wait for a thing that must happen: generous, so a busy machine is no failure. */
const until = async (what, test, ms = 15000) => {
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
  spawnSync("env", ["-u", "TZ", "ps", "-o", "lstart=", "-p", String(pid)], {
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
    // It says so once the holder has had the lock past the limit and its job looks alive.
    await until("it says it keeps its place", () =>
      w.err.includes("still waiting, your place in line is kept")
    );
    expect(w.ended).toBe(false);
    expect(fs.readdirSync(file("heavy.queue"))).toHaveLength(1);
    expect(lock("release", "holder").status).toBe(0);
    expect(await w.done).toBe(0);
    expect(owner()).toBe("patient");
  }, 20000);

  it.each([
    ["the whole release is done", true],
    ["the name and record are gone but the folder is still there", false]
  ])(
    "doesn't say the holder looks gone when it lets go in the middle of a look: %s",
    async (_, folderGoes) => {
      // The holder's job is alive and has had the lock past the limit. A stand-in `sed` lets the
      // holder go (as release does: the name, then the record, then the folder) just as the waiter
      // reads the record. The waiter must not report "no record" or "gone" for a lock being
      // let go: it takes the lock once the folder is gone too.
      recordedLock(stranger().pid);
      const bin = path.join(at, "bin");
      fs.mkdirSync(bin);
      fs.writeFileSync(
        path.join(bin, "sed"),
        [
          "#!/bin/bash",
          `if [ "$3" = "${file("heavy.who")}" ] && [ -f "${file("arm")}" ]; then`,
          `  rm -f "${file("arm")}" "${file("heavy.owner")}" "${file("heavy.who")}"`,
          ...(folderGoes ? [`  rmdir "${file("heavy.lock")}"`] : []),
          "fi",
          'exec /usr/bin/sed "$@"'
        ].join("\n"),
        { mode: 0o755 }
      );
      const w = waiter("patient", {
        HEAVY_STALE_SECS: "2",
        PATH: `${bin}:${process.env.PATH}`
      });
      await until("it keeps its place", () =>
        w.err.includes("still waiting, your place in line is kept")
      );
      fs.writeFileSync(file("arm"), "");
      if (!folderGoes) {
        // The release finishes a moment later.
        await until("the name is gone", () => owner() === null);
        fs.rmdirSync(file("heavy.lock"));
      }
      expect(await w.done).toBe(0);
      expect(owner()).toBe("patient");
    },
    20000
  );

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
    // The limit is 4 seconds and the holder changes 1.5 seconds after the first look. Counted from
    // the first holder the waiter would stop up to 2.5 seconds after the change, counted afresh
    // between 3 and 4 (whole seconds of its own clock), so 2.75 tells them apart. Its clock counts
    // no more than the wall clock, so a busy machine only makes it later.
    const w = waiter("patient", {
      HEAVY_STALE_SECS: "4",
      HEAVY_GAP_SECS: "1",
      ...napLog()
    });
    await until("it has looked at the first holder", () => naps() >= 1);
    await sleep(1500);
    fs.writeFileSync(file("heavy.owner"), "other (build, since 00:00)\n");
    const changed = Date.now();
    expect(await w.done).toBe(3);
    expect(w.endedAt - changed).toBeGreaterThanOrEqual(2750);
    expect(w.err).toContain("other (build");
  }, 20000);

  it("counts the time awake: a Mac that slept between two looks adds one look", async () => {
    oldStyleLock();
    const w = waiter("patient", {
      HEAVY_STALE_SECS: "5",
      HEAVY_GAP_SECS: "1",
      ...napLog()
    });
    // It has looked at the holder a few times: its time is being counted.
    await until("it has looked a few times", () => naps() >= 3);
    // The lid closes: the script stops for five seconds of the clock.
    w.child.kill("SIGSTOP");
    await sleep(5000);
    w.child.kill("SIGCONT");
    const woke = Date.now();
    expect(await w.done).toBe(3);
    // The sleep counted as one look, so about four seconds more are needed (three at the least,
    // for whole seconds and a slow `ps`); had all five counted it would stop at once.
    expect(w.endedAt - woke).toBeGreaterThanOrEqual(1000);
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
    const w = waiter("patient", { HEAVY_NONAME_SECS: "3", ...napLog() });
    // It has looked, found no name, and rested: the minute is running.
    await until("it has looked", () => naps() >= 2);
    const nameless = Date.now();
    fs.writeFileSync(file("heavy.owner"), "holder (build, since 00:00)\n");
    // Past the time it would have stopped at had the name not come.
    await until("the minute has passed", () => Date.now() - nameless >= 4000);
    expect(w.ended).toBe(false);
  }, 20000);

  it("uses the limits the coordinator expects", () => {
    const src = fs.readFileSync(SCRIPT, "utf8");
    expect(src).toContain("HEAVY_STALE_SECS:-2700");
    expect(src).toContain("HEAVY_LIMIT_SECS:-7200");
    expect(src).toContain("HEAVY_NONAME_SECS:-60");
  });
});
