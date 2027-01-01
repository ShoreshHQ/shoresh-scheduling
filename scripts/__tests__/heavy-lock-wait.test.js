/**
 * The line for the shared Mac's heavy-job lock (skills/helper-brief/heavy-lock.sh wait): first come
 * first served, a dead waiter never blocks, a lock someone holds is never cleared. Every program
 * started here is stopped by its own process id, pass or fail, before its folder is deleted.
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
const lock = (...args) => {
  const { status, stderr } = spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: env()
  });
  return { status, stderr };
};
/** A waiter in the background: `done` settles with its exit code when it ends. */
const waiter = (name, extraEnv = {}, what = "build") => {
  const child = spawn("bash", [SCRIPT, "wait", name, what], {
    env: env(extraEnv),
    stdio: ["ignore", "pipe", "pipe"]
  });
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const w = {
    name,
    child,
    ended: false,
    out: () => out,
    err: () => err,
    done: new Promise((resolve) =>
      child.on("close", (code, signal) => {
        w.ended = true;
        resolve({ code, signal });
      })
    )
  };
  started.push(w);
  return w;
};
const tickets = () => {
  try {
    return fs
      .readdirSync(path.join(at, "heavy.queue"))
      .filter((f) => !f.startsWith("."))
      .sort();
  } catch {
    return [];
  }
};
const ticketNames = () =>
  tickets().map(
    (t) =>
      fs.readFileSync(path.join(at, "heavy.queue", t), "utf8").split("\n")[2]
  );
/**
 * A stand-in `sleep` that notes each rest the script takes between two looks at the lock, so a test
 * can wait for "every waiter has looked" instead of for a fixed time to pass.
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
    return (
      fs.readFileSync(path.join(at, "naps"), "utf8").split("\n").length - 1
    );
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
const inLine = (n) => until(`${n} in line`, () => tickets().length >= n);
const owner = () => {
  try {
    return fs.readFileSync(path.join(at, "heavy.owner"), "utf8").split(" ")[0];
  } catch {
    return null;
  }
};
const held = () => fs.existsSync(path.join(at, "heavy.lock"));

describe("heavy-lock.sh wait", () => {
  beforeEach(() => {
    at = fs.mkdtempSync(path.join(os.tmpdir(), "heavy-wait-"));
    started = [];
  });
  afterEach(async () => {
    started.forEach((w) => {
      if (w.ended) return;
      // Its rest between looks (a child of it) holds its pipes open: stop that too, by parent id.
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

  it("serves three waiters in the order they came", async () => {
    lock("take", "holder", "build");
    const shim = napLog();
    const a = waiter("first", shim);
    await inLine(1);
    const b = waiter("second", shim);
    await inLine(2);
    const c = waiter("third", shim);
    await inLine(3);
    expect(ticketNames()).toEqual(["first", "second", "third"]);
    const order = [];
    [a, b, c].forEach((w) => w.done.then(() => order.push(w.name)));
    // Each has looked at the held lock and gone back to rest, twice over.
    await until("every waiter has looked twice", () => naps() >= 6);
    expect(order).toEqual([]);

    expect(lock("release", "holder").status).toBe(0);
    for (const w of [a, b, c]) {
      await until(`${w.name} holds it`, () => owner() === w.name);
      expect(await w.done).toEqual({ code: 0, signal: null });
      expect(w.out()).toContain(`Yours: ${w.name}`);
      // Nobody behind has it while this one does.
      expect(order[order.length - 1]).toBe(w.name);
      expect(lock("release", w.name).status).toBe(0);
    }
    expect(order).toEqual(["first", "second", "third"]);
    // Nothing of the lock is left (the stand-in `sleep` and its notes are the test's own).
    expect(
      fs.readdirSync(at).filter((f) => f !== "nap-bin" && f !== "naps")
    ).toEqual([]);
  }, 20000);

  it("joins again when its place was removed by mistake, and still gets its turn", async () => {
    lock("take", "holder", "build");
    const w = waiter("waiting");
    await inLine(1);
    fs.rmSync(path.join(at, "heavy.queue", tickets()[0]));
    await inLine(1);
    expect(ticketNames()).toEqual(["waiting"]);
    lock("release", "holder");
    expect(await w.done).toEqual({ code: 0, signal: null });
    expect(owner()).toBe("waiting");
  }, 20000);

  it("skips a waiter whose process died, even at the front", async () => {
    lock("take", "holder", "build");
    const dead = waiter("dead");
    await inLine(1);
    const next = waiter("next");
    await inLine(2);
    dead.child.kill("SIGKILL"); // no chance to tidy up: its ticket stays
    await dead.done;
    lock("release", "holder");
    expect(await next.done).toEqual({ code: 0, signal: null });
    expect(owner()).toBe("next");
    // The dead one's ticket was swept, and nothing else is in the queue.
    expect(ticketNames()).not.toContain("dead");
  }, 20000);

  it("doesn't let a reused process id keep a dead waiter's place", async () => {
    // A live process (this one) with a different start time than the ticket remembers.
    fs.mkdirSync(path.join(at, "heavy.queue"));
    fs.writeFileSync(
      path.join(at, "heavy.queue", "000000000001-000000"),
      `${process.pid}\nMon Jan  1 00:00:00 2001\nghost\nbuild\n`
    );
    const w = waiter("real");
    expect(await w.done).toEqual({ code: 0, signal: null });
    expect(owner()).toBe("real");
    expect(tickets()).toEqual([]);
  }, 20000);

  it("is never jumped by take, which says how many are waiting", async () => {
    lock("take", "holder", "build");
    // Asleep between looks: the lock will be free with a live waiter in line.
    const w = waiter("waiting", { HEAVY_POLL: "30", ...napLog() });
    // It has looked at the held lock and gone to rest: it won't look again for 30 seconds.
    await until("it is resting", () => naps() >= 1);
    const behind = lock("take", "pushy", "build");
    expect(behind.status).toBe(1);
    expect(behind.stderr).toContain("held by holder");
    expect(behind.stderr).toContain("1 waiting, first: waiting");
    lock("release", "holder");
    const free = lock("take", "pushy", "build");
    expect(free.status).toBe(1);
    expect(free.stderr).toContain("1 waiting, first: waiting");
    expect(held()).toBe(false);
    // Once the waiter is gone, take works again.
    w.child.kill("SIGTERM");
    await w.done;
    expect(lock("take", "pushy", "build").status).toBe(0);
  }, 20000);

  it("never has two holding, whoever looks at the same instant", async () => {
    const wrapper = path.join(at, "job.sh");
    fs.writeFileSync(
      wrapper,
      [
        "#!/usr/bin/env bash",
        `bash "${SCRIPT}" wait "$1" job >/dev/null || { echo "NOLOCK $1" >>"$LOG"; exit 1; }`,
        `if ! mkdir "$INSIDE"; then echo "OVERLAP $1" >>"$LOG"; fi`,
        'echo "in $1" >>"$LOG"',
        "sleep 0.03",
        'echo "out $1" >>"$LOG"',
        'rmdir "$INSIDE" 2>/dev/null',
        `bash "${SCRIPT}" release "$1"`
      ].join("\n")
    );
    const log = path.join(at, "log");
    for (let round = 0; round < 20; round += 1) {
      fs.writeFileSync(log, "");
      lock("take", "holder", "build");
      const names = ["a", "b", "c"].map((n) => `${n}${round}`);
      const jobs = names.map((n) => {
        const child = spawn("bash", [wrapper, n], {
          env: env({ LOG: log, INSIDE: path.join(at, "inside") }),
          stdio: "ignore"
        });
        const w = {
          name: n,
          child,
          ended: false,
          done: new Promise((r) =>
            child.on("close", (code) => {
              w.ended = true;
              r(code);
            })
          )
        };
        started.push(w);
        return w;
      });
      await inLine(3);
      lock("release", "holder"); // all three look at the lock together
      const codes = await Promise.all(jobs.map((j) => j.done));
      expect(codes).toEqual([0, 0, 0]);
      const lines = fs.readFileSync(log, "utf8").trim().split("\n");
      expect(lines.filter((l) => /OVERLAP|NOLOCK/.test(l))).toEqual([]);
      // in, out, in, out, in, out: never two in a row, each name once.
      expect(lines.map((l) => l.split(" ")[0])).toEqual([
        "in",
        "out",
        "in",
        "out",
        "in",
        "out"
      ]);
      expect(new Set(lines.map((l) => l.split(" ")[1])).size).toBe(3);
      expect(held()).toBe(false);
    }
  }, 50000);

  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143]
  ])(
    "goes tidily on %s while waiting, leaving the holder's lock",
    async (sig, code) => {
      lock("take", "holder", "build");
      const shim = napLog();
      const w = waiter("leaving", { HEAVY_POLL: "30", ...shim });
      const other = waiter("staying", { HEAVY_POLL: "30", ...shim });
      await inLine(2);
      // Both are in the middle of their 30 seconds of rest.
      await until("both are resting", () => naps() >= 2);
      const t0 = Date.now();
      w.child.kill(sig);
      expect(await w.done).toEqual({ code, signal: null });
      // Within a second of its rest, not after the 30 seconds between looks (a wide margin: a
      // busy machine may be slow, never as slow as the rest).
      expect(Date.now() - t0).toBeLessThan(20000);
      expect(ticketNames()).toEqual(["staying"]);
      expect(owner()).toBe("holder");
      other.child.kill("SIGTERM");
      await other.done;
      expect(tickets()).toEqual([]);
      expect(fs.existsSync(path.join(at, "heavy.queue"))).toBe(false);
      expect(lock("release", "holder").status).toBe(0);
    },
    20000
  );

  it("lets go of a lock taken in the very instant it is interrupted", async () => {
    // A stand-in `date` that sends the signal just after the lock folder is made, while the
    // owner line is being written.
    const bin = path.join(at, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(bin, "date"),
      [
        "#!/bin/bash",
        `if [ "$1" = "+%H:%M" ] && [ -f "${at}/arm" ]; then kill -TERM "$(cat "${at}/pid")"; sleep 0.2; fi`,
        'exec /bin/date "$@"'
      ].join("\n"),
      { mode: 0o755 }
    );
    lock("take", "holder", "build");
    const w = waiter("racing", { PATH: `${bin}:${process.env.PATH}` });
    await inLine(1);
    fs.writeFileSync(path.join(at, "pid"), String(w.child.pid));
    fs.writeFileSync(path.join(at, "arm"), "");
    lock("release", "holder");
    expect(await w.done).toEqual({ code: 143, signal: null });
    // Not half held: no lock folder, no name, no ticket.
    expect(held()).toBe(false);
    expect(owner()).toBe(null);
    expect(tickets()).toEqual([]);
  }, 20000);

  it("refuses a second place under the same name, and a name that holds it", async () => {
    lock("take", "holder", "build");
    const w = waiter("same");
    await inLine(1);
    const twice = waiter("same");
    expect((await twice.done).code).toBe(1);
    expect(twice.err()).toContain("already in line");
    expect(ticketNames()).toEqual(["same"]);
    const holds = waiter("holder");
    expect((await holds.done).code).toBe(1);
    expect(holds.err()).toContain("already holds");
    lock("release", "holder");
    expect(await w.done).toEqual({ code: 0, signal: null });
  }, 20000);

  it("two started together under one name leave exactly one in line", async () => {
    for (let round = 0; round < 10; round += 1) {
      fs.rmSync(path.join(at, "heavy.queue"), { recursive: true, force: true });
      lock("take", "holder", "build");
      const pair = [waiter("twin"), waiter("twin")];
      await until("one refused", () => pair.some((p) => p.ended));
      const refused = pair.filter((p) => p.ended);
      expect(refused).toHaveLength(1);
      expect((await refused[0].done).code).toBe(1);
      expect(ticketNames()).toEqual(["twin"]);
      pair.forEach((p) => !p.ended && p.child.kill("SIGTERM"));
      await Promise.all(pair.map((p) => p.done));
      lock("release", "holder");
    }
  }, 30000);

  it("keeps its order when arrivals in the same second come after an earlier one has left", async () => {
    // Every arrival is stamped the same second, so only the count tells them apart.
    const bin = path.join(at, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(bin, "date"),
      '#!/bin/bash\nif [ "$1" = "+%s" ]; then echo 1000; else exec /bin/date "$@"; fi\n',
      { mode: 0o755 }
    );
    const shim = { PATH: `${bin}:${process.env.PATH}` };
    lock("take", "holder", "build");
    const first = waiter("first", shim);
    await inLine(1);
    const second = waiter("second", shim);
    await inLine(2);
    lock("release", "holder");
    // It ends once it has the lock, which is after it has left the line.
    expect(await first.done).toEqual({ code: 0, signal: null });
    expect(owner()).toBe("first");
    // First has left the line; a newcomer in the same second is still behind second.
    const third = waiter("third", shim);
    await until("third in line", () => ticketNames().includes("third"));
    expect(ticketNames()).toEqual(["second", "third"]);
    lock("release", "first");
    await until("second holds it", () => owner() === "second");
    expect(third.ended).toBe(false);
    lock("release", "second");
    expect(await third.done).toEqual({ code: 0, signal: null });
    expect(await second.done).toEqual({ code: 0, signal: null });
  }, 20000);

  it("never shares the lock with a copy of the script that doesn't know the line", async () => {
    // Another helper's older copy of heavy-lock.sh only makes the lock folder: that make is what
    // keeps the two apart.
    const old = path.join(at, "old.sh");
    fs.writeFileSync(
      old,
      [
        "#!/usr/bin/env bash",
        'until mkdir "$HEAVY_LOCK.lock" 2>/dev/null; do sleep 0.002; done',
        'echo "$1 (older copy)" >"$HEAVY_LOCK.owner"',
        'if ! mkdir "$INSIDE"; then echo "OVERLAP $1" >>"$LOG"; fi',
        'echo "in $1" >>"$LOG"',
        "sleep 0.02",
        'echo "out $1" >>"$LOG"',
        'rmdir "$INSIDE" 2>/dev/null',
        'rm -f "$HEAVY_LOCK.owner"',
        'rmdir "$HEAVY_LOCK.lock"'
      ].join("\n")
    );
    const job = path.join(at, "job.sh");
    fs.writeFileSync(
      job,
      [
        "#!/usr/bin/env bash",
        `bash "${SCRIPT}" wait "$1" job >/dev/null || exit 1`,
        'if ! mkdir "$INSIDE"; then echo "OVERLAP $1" >>"$LOG"; fi',
        'echo "in $1" >>"$LOG"',
        "sleep 0.02",
        'echo "out $1" >>"$LOG"',
        'rmdir "$INSIDE" 2>/dev/null',
        `bash "${SCRIPT}" release "$1"`
      ].join("\n")
    );
    const log = path.join(at, "log");
    const run = (file, name) => {
      const child = spawn("bash", [file, name], {
        env: env({
          LOG: log,
          INSIDE: path.join(at, "inside"),
          HEAVY_POLL: "0.01"
        }),
        stdio: "ignore"
      });
      const w = { child, ended: false };
      w.done = new Promise((r) =>
        child.on("close", (code) => {
          w.ended = true;
          r(code);
        })
      );
      started.push(w);
      return w.done;
    };
    for (let round = 0; round < 30; round += 1) {
      fs.writeFileSync(log, "");
      lock("take", "holder", "build");
      const all = [
        run(job, `w${round}`),
        run(old, `o${round}a`),
        run(old, `o${round}b`)
      ];
      await inLine(1);
      lock("release", "holder");
      expect(await Promise.all(all)).toEqual([0, 0, 0]);
      const lines = fs.readFileSync(log, "utf8").trim().split("\n");
      expect(lines.filter((l) => l.startsWith("OVERLAP"))).toEqual([]);
      expect(lines.map((l) => l.split(" ")[0])).toEqual([
        "in",
        "out",
        "in",
        "out",
        "in",
        "out"
      ]);
    }
  }, 50000);

  it("uses the lock folder, name and limit the other helpers' copies use", () => {
    // The names the other helpers' copies of heavy-lock.sh use.
    const src = fs.readFileSync(SCRIPT, "utf8");
    expect(src).toMatch(/LOCK="\${HEAVY_LOCK:-\/tmp\/[a-z]+-heavy}"/);
    expect(src).toContain('mkdir "$LOCK.lock"');
    expect(src).toContain('>"$LOCK.owner"');
  });
});
