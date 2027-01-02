/**
 * heavy-lock.sh run (skills/helper-brief/heavy-lock.sh): one command per turn, let go however it
 * ends, short jobs first but nobody for ever, a long job reported and never stopped. The limits are
 * shortened here. Every program started is stopped by its own process id before its folder goes.
 */
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SCRIPT = path.join(__dirname, "../../skills/helper-brief/heavy-lock.sh");
// The copy other worktrees had on 2026-12-31. Leave it as it is.
const OLDER = path.join(__dirname, "data/heavy-lock-older.sh");
let at;
let started;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const file = (name) => path.join(at, name);
const env = (extra = {}) => ({
  PATH: process.env.PATH,
  HEAVY_LOCK: file("heavy"),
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
    child.on("exit", (code) => {
      w.ended = true;
      resolve(code);
    })
  );
  started.push(w);
  return w;
};
/** `run NAME "what"` of a shell line, with `minutes` when given, in the background. */
const run = (name, script, { minutes, extra = {}, copy = SCRIPT } = {}) =>
  track(
    spawn(
      "bash",
      [
        copy,
        "run",
        name,
        "build",
        ...(minutes ? ["--minutes", String(minutes)] : []),
        "--",
        "bash",
        "-c",
        script
      ],
      { env: env(extra), stdio: ["ignore", "pipe", "pipe"] }
    )
  );
/** A job that lasts until the test makes `go-NAME`, noting when it is in. */
const gated = (name) =>
  `echo ${name} >>"${at}/order"; while [ ! -f "${at}/go-${name}" ]; do sleep 0.05; done`;
const go = (name) => fs.writeFileSync(file(`go-${name}`), "");
const read = (name) => {
  try {
    return fs.readFileSync(file(name), "utf8");
  } catch {
    return "";
  }
};
const order = () => read("order").split("\n").filter(Boolean);
const owner = () => read("heavy.owner").split(" ")[0];
const held = () => fs.existsSync(file("heavy.lock"));
const tickets = () => {
  try {
    return fs.readdirSync(file("heavy.queue")).filter((f) => f[0] !== ".");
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
/** Every process id a test's jobs wrote into a `pid-*` file. */
const jobPids = () =>
  fs
    .readdirSync(at)
    .filter((f) => f.startsWith("pid-"))
    .map((f) => Number(read(f).trim()))
    .filter(Boolean);

beforeEach(() => {
  at = fs.mkdtempSync(path.join(os.tmpdir(), "heavy-run-"));
  started = [];
});
afterEach(async () => {
  // A job leads its own group: its id is in the record, and stopping the group stops all of it.
  const groups = read("heavy.who")
    .split("\n")
    .slice(1)
    .map((l) => Number(l.split("|")[0]))
    .filter(Boolean)
    .map((pid) => -pid);
  [...groups, ...jobPids(), ...started.map((w) => w.child.pid)].forEach(
    (pid) => {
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

describe("heavy-lock.sh run", () => {
  it.each([0, 7])(
    "runs the command, gives its output and exit code %i, and lets go",
    async (code) => {
      const w = run("mine", `cat "${at}/heavy.owner"; exit ${code}`);
      expect(await w.done).toBe(code);
      expect(w.out).toMatch(/^mine \(build, since /);
      expect(fs.readdirSync(at)).toEqual([]);
    },
    20000
  );

  it("refuses without a command or with minutes that aren't a number, taking nothing", () => {
    [
      ["run", "a", "build"],
      ["run", "a", "build", "--"],
      ["run", "a", "build", "true"],
      ["run", "a", "build", "--minutes", "soon", "--", "true"]
    ].forEach((args) => expect(lock(...args).status).toBe(2));
    expect(fs.readdirSync(at)).toEqual([]);
  });

  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129]
  ])(
    "on %s stops the job and what it started, then lets go",
    async (signal, code) => {
      const w = run(
        "mine",
        `sleep 60 & echo $! >"${at}/pid-child"; wait; sleep 60`
      );
      await until("the job runs", () => jobPids().length === 1);
      const [pid] = jobPids();
      w.child.kill(signal);
      expect(await w.done).toBe(code);
      expect(alive(pid)).toBe(false);
      expect(held()).toBe(false);
    },
    20000
  );

  it("kills a stopped job that won't end", async () => {
    const w = run(
      "mine",
      `trap '' TERM; echo $$ >"${at}/pid-job"; while :; do sleep 0.1; done`,
      { extra: { HEAVY_KILL_SECS: "1" } }
    );
    await until("the job runs", () => jobPids().length === 1);
    w.child.kill("SIGTERM");
    expect(await w.done).toBe(143);
    expect(held()).toBe(false);
  }, 20000);

  // 2027-01-02: a helper's output was closed, and the lock stayed held by nobody for 7 minutes.
  it.each([false, true])(
    "lets go though nobody reads what it says any more (stopped: %s)",
    async (stopped) => {
      const w = run("mine", `echo $$ >"${at}/pid-job"; sleep 3`, {
        minutes: 1,
        extra: { HEAVY_MINUTE_SECS: "1" }
      });
      await until("the job runs", () => jobPids().length === 1);
      w.child.stdout.destroy();
      w.child.stderr.destroy();
      // Past its minutes, so it has tried to say so.
      await sleep(2300);
      if (stopped) w.child.kill("SIGTERM");
      expect(await w.done).toBe(stopped ? 143 : 0);
      expect(held()).toBe(false);
    },
    20000
  );

  it("lets go when the job ends though the shell that started it has gone", async () => {
    const shell = track(
      spawn(
        "bash",
        [
          "-c",
          `bash "${SCRIPT}" run mine build -- bash -c '${gated("mine")}'; true`
        ],
        { env: env(), stdio: "ignore" }
      )
    );
    await until("the job runs", () => order().length === 1);
    shell.child.kill("SIGKILL");
    await shell.done;
    expect(held()).toBe(true);
    go("mine");
    await until("let go", () => !held());
  }, 20000);

  it("keeps the turn while programs the job started outlive it, and says so", async () => {
    const w = run(
      "mine",
      `(while [ ! -f "${at}/go-left" ]; do sleep 0.05; done) & exit 5`
    );
    await until("it says they still run", () => w.err.includes("still run"));
    expect(w.ended).toBe(false);
    expect(owner()).toBe("mine");
    go("left");
    expect(await w.done).toBe(5);
    expect(held()).toBe(false);
  }, 20000);

  it("gives one turn at a time to runs started at the same moment", async () => {
    const job = `mkdir "${at}/inside" || echo OVERLAP >>"${at}/order"; sleep 0.05; rmdir "${at}/inside"; echo ran >>"${at}/order"`;
    const all = ["a", "b", "c", "d", "e", "f"].map((n) => run(n, job));
    expect(await Promise.all(all.map((w) => w.done))).toEqual([
      0, 0, 0, 0, 0, 0
    ]);
    expect(order()).toEqual(Array(6).fill("ran"));
    expect(fs.readdirSync(at)).toEqual(["order"]);
  }, 40000);

  /** A short holder, then each of `jobs` joining the line in turn; then the holder lets go. */
  const lineUp = async (jobs, extra = {}, between = 0) => {
    const holder = run("holder", gated("holder"), { minutes: 1 });
    await until("holder runs", () => order().length === 1);
    const all = [];
    for (const [name, minutes, copy] of jobs) {
      if (all.length) await sleep(between);
      all.push(
        run(name, `echo ${name} >>"${at}/order"`, { minutes, extra, copy })
      );
      await until(`${name} in line`, () => tickets().length === all.length);
    }
    go("holder");
    await Promise.all([holder, ...all].map((w) => w.done));
    return order().slice(1);
  };

  it("lets a job of 3 minutes or less go before longer ones, in arrival order", async () => {
    expect(
      await lineUp([["long"], ["longer", 4], ["short", 3], ["shorter", 1]])
    ).toEqual(["short", "shorter", "long", "longer"]);
  }, 30000);

  it("lets shipping go before everything else, however long it takes", async () => {
    expect(
      await lineUp([["short", 1], ["long"], ["ship-walk", 14], ["ship-one", 1]])
    ).toEqual(["ship-walk", "ship-one", "short", "long"]);
  }, 30000);

  // Each waiter picks the next turn with its own worktree's copy. On 2026-12-31 a changed rule beside
  // older copies left the Mac idle: the older one waited for the short job, which waited for it.
  it.each([
    [
      "an older copy's shipping",
      [
        ["ship-walk", 14, OLDER],
        ["short", 1]
      ],
      ["short", "ship-walk"]
    ],
    [
      "its own shipping behind older copies",
      [
        ["short", 1, OLDER],
        ["long", undefined, OLDER],
        ["ship-walk", 14]
      ],
      ["ship-walk", "short", "long"]
    ]
  ])(
    "never waits for a copy that waits for it: %s",
    async (_, jobs, turns) => {
      expect(await lineUp(jobs)).toEqual(turns);
    },
    20000
  );

  it.each([
    "false 2>&1 | tail -12",
    "true && false\n| cat",
    "true # don't\nfalse | cat # can't",
    "false | cat # needs -o pipefail",
    'echo "PR #12"; false | cat',
    "set +o pipefail; false | cat",
    "false || true; false | cat"
  ])("refuses a pipe that would hide a failed test: %s", (script) => {
    const { status, stderr } = lock(
      "run",
      "a",
      "x",
      "--",
      "bash",
      "-c",
      script
    );
    expect(status).toBe(2);
    expect(stderr).toContain("set -o pipefail");
    expect(fs.readdirSync(at)).toEqual([]);
  });

  it.each([
    ["sh", "-c"],
    ["zsh", "-lc"],
    ["bash", "-ec"],
    ["env", "bash", "-c"],
    ["caffeinate", "-i", "bash", "-c"]
  ])("refuses it from any shell, behind anything: %s %s %s", (...shell) => {
    const words = [
      ...shell.filter((w) => typeof w === "string"),
      "false | cat"
    ];
    expect(lock("run", "a", "x", "--", ...words).status).toBe(2);
  });

  it("runs a pipe when the shell itself keeps the code", () => {
    const words = ["bash", "-o", "pipefail", "-c", "false | cat"];
    expect(lock("run", "a", "x", "--", ...words).status).toBe(1);
  });

  /** A longer holder that lets go with `jobs` in line, so the 20 minutes start again. */
  const afterLonger = async (jobs, extra) => {
    lock("take", "holder", "build");
    const all = [];
    for (const [name, minutes, script, copy] of jobs) {
      all.push(
        run(name, script || `echo ${name} >>"${at}/order"`, {
          minutes,
          extra,
          copy
        })
      );
      await until(`${name} in line`, () => tickets().length === all.length);
    }
    lock("release", "holder");
    await Promise.all(all.map((w) => w.done));
    return order();
  };

  it("lets long shipping go before short jobs, by arrival, and only names that start ship-", async () => {
    expect(
      await afterLonger([
        ["friendship-1", 1],
        ["ship-b", 14],
        ["ship-a", 14]
      ])
    ).toEqual(["ship-b", "ship-a", "friendship-1"]);
  }, 30000);

  it("never holds a longer job past its 20 minutes for shipping after shipping", async () => {
    const ship = (n) => [
      `ship-${n}`,
      14,
      `echo ship-${n} >>"${at}/order"; sleep 2`
    ];
    const turns = await afterLonger(
      [["long"], ship(1), ship(2), ship(3), ship(4)],
      { HEAVY_PASSED_SECS: "3" }
    );
    expect(turns).toHaveLength(5);
    expect(turns.indexOf("long")).toBeLessThan(4);
  }, 40000);

  it("refuses a second place for shipping under one name, an older copy's too, unless both only run", async () => {
    lock("take", "holder", "build");
    const first = run("ship-one", "true", { copy: OLDER });
    await until("in line", () => tickets().length === 1);
    const second = lock("wait", "ship-one", "build");
    expect(second.status).toBe(1);
    lock("release", "holder");
    expect(await first.done).toBe(0);
  }, 20000);

  // Twice on 2027-01-01 the second was refused, in the background, and noticed late.
  it("runs every job started under one name, one after another", async () => {
    const first = run("same", gated("first"));
    await until("the first runs", () => order().length === 1);
    const rest = ["second", "third"].map((n) =>
      run("same", `echo ${n} >>"${at}/order"`)
    );
    await until("both in line", () => tickets().length === 2);
    expect(order()).toEqual(["first"]);
    go("first");
    expect(await Promise.all([first, ...rest].map((w) => w.done))).toEqual([
      0, 0, 0
    ]);
    expect(order().slice().sort()).toEqual(["first", "second", "third"]);
    expect(held()).toBe(false);
  }, 30000);

  it("refuses a job under a name its own session holds, or waits to hold: that could never end", async () => {
    lock("take", "same", "build");
    const behind = run("same", "true");
    expect(await behind.done).toBe(1);
    lock("release", "same");
    lock("take", "holder", "build");
    const waiting = track(
      spawn("bash", [SCRIPT, "wait", "same", "build"], {
        env: env(),
        stdio: ["ignore", "pipe", "pipe"]
      })
    );
    await until("in line", () => tickets().length === 1);
    expect(await run("same", "true").done).toBe(1);
    lock("release", "holder");
    expect(await waiting.done).toBe(0);
    lock("release", "same");
  }, 20000);

  it("says a shipping job's own minutes when it is over them", async () => {
    const extra = { HEAVY_MINUTE_SECS: "1" };
    const w = run("ship-one", gated("ship-one"), { minutes: 5, extra });
    await until("it runs", () => order().length === 1);
    const next = run("next", "true", { extra });
    await until("it is reported", () => next.err.includes("Over its time"));
    expect(next.err).toMatch(/of 5\b/);
    go("ship-one");
    await Promise.all([w.done, next.done]);
  }, 30000);

  it.each([
    ["set -o pipefail; false | cat", 1],
    ["set -euo pipefail; false | cat", 1],
    ["set -e -o pipefail\nfalse | cat", 1],
    ["test -f nothing || exit 3", 3],
    [`echo 'a|b' "c|d"`, 0]
  ])("runs what hides nothing: %s", (script, code) => {
    expect(lock("run", "a", "x", "--", "bash", "-c", script).status).toBe(code);
  });

  it("never passes again a job that has been in line 20 minutes", async () => {
    expect(
      await lineUp([["long"], ["short", 1]], { HEAVY_PASSED_SECS: "2" }, 3000)
    ).toEqual(["long", "short"]);
  }, 30000);

  it("lets short jobs go again after a longer one has finished, though others have waited long", async () => {
    lock("take", "holder", "build");
    const all = [];
    const join = async (name, minutes) => {
      all.push(
        run(name, `echo ${name} >>"${at}/order"`, {
          minutes,
          extra: { HEAVY_PASSED_SECS: "2" }
        })
      );
      await until(`${name} in line`, () => tickets().length === all.length);
    };
    await join("long");
    await join("longer");
    await sleep(3000);
    await join("short", 1);
    // The holder is a longer job, and finishes with others in line.
    lock("release", "holder");
    await Promise.all(all.map((w) => w.done));
    expect(order()).toEqual(["short", "long", "longer"]);
    expect(fs.readdirSync(at)).toEqual(["order"]);
  }, 30000);

  it("never takes away the place of a waiter that was given its old ticket's name", async () => {
    // Every arrival is stamped the same second: the first to join after the holder has left the line
    // is given the holder's old name.
    const bin = file("bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(bin, "date"),
      '#!/bin/bash\nif [ "$1" = "+%s" ]; then echo 1000; else exec /bin/date "$@"; fi\n',
      { mode: 0o755 }
    );
    const extra = { PATH: `${bin}:${process.env.PATH}` };
    const holder = run("holder", gated("holder"), { extra });
    await until("holder runs", () => order().length === 1);
    const first = run("first", `echo first >>"${at}/order"`, { extra });
    await until("first in line", () => tickets().length === 1);
    const second = run("second", `echo second >>"${at}/order"`, { extra });
    await until("second in line", () => tickets().length === 2);
    go("holder");
    await Promise.all([holder.done, first.done, second.done]);
    expect(order()).toEqual(["holder", "first", "second"]);
  }, 30000);

  it("shows a job over its time to the waiter and to the holder, and leaves it running", async () => {
    const short = { HEAVY_MINUTE_SECS: "1" };
    const holder = run("slow", gated("slow"), { minutes: 2, extra: short });
    await until("slow runs", () => order().length === 1);
    const next = run("next", "true", { extra: short });
    await until("the holder is told", () =>
      holder.err.includes("Over its time")
    );
    await until("the waiter is told", () => next.err.includes("Over its time"));
    expect(next.err).toContain("slow (build");
    expect(next.err).toContain("of 2");
    expect(holder.ended).toBe(false);
    go("slow");
    expect(await holder.done).toBe(0);
    expect(await next.done).toBe(0);
  }, 30000);

  it("says nothing about time past 15 minutes while nobody waits", async () => {
    const w = run("slow", "sleep 2", { extra: { HEAVY_MINUTE_SECS: "0" } });
    expect(await w.done).toBe(0);
    expect(w.err).not.toContain("Over its time");
  }, 20000);

  it("lets no second holder in after the Mac slept", async () => {
    run("slow", gated("slow"));
    await until("slow runs", () => order().length === 1);
    const next = run("next", gated("next"), {
      extra: { HEAVY_STALE_SECS: "2", HEAVY_GAP_SECS: "1" }
    });
    await until("in line", () => tickets().length === 1);
    next.child.kill("SIGSTOP");
    await sleep(3000);
    next.child.kill("SIGCONT");
    await until("it has counted past the limit", () =>
      next.err.includes("still waiting, your place in line is kept")
    );
    expect(owner()).toBe("slow");
    expect(order()).toEqual(["slow"]);
  }, 30000);

  it("waits for a job whose script was killed, then says it looks gone, clearing nothing", async () => {
    const extra = { HEAVY_NONAME_SECS: "1", HEAVY_STALE_SECS: "600" };
    const dead = run("dead", `echo $$ >"${at}/pid-job"; exec sleep 60`);
    await until("the job runs", () => read("heavy.who").split("\n").length > 3);
    dead.child.kill("SIGKILL");
    await dead.done;
    const next = run("next", "true", { extra });
    await sleep(2500);
    expect(next.ended).toBe(false);
    process.kill(jobPids()[0], "SIGKILL");
    expect(await next.done).toBe(3);
    expect(next.err).toContain("looks gone");
    expect(owner()).toBe("dead");
  }, 30000);

  it("leaves alone a lock that became another's while its job ran", async () => {
    const w = run("mine", gated("mine"));
    await until("the job runs", () => order().length === 1);
    fs.writeFileSync(file("heavy.owner"), "other (build, since 00:00)\n");
    go("mine");
    expect(await w.done).toBe(0);
    expect(owner()).toBe("other");
    expect(held()).toBe(true);
  }, 20000);

  it("refuses a turn asked for from inside a turn, which would never end", async () => {
    const w = run("outer", `bash "${SCRIPT}" wait inner build`);
    expect(await w.done).toBe(1);
    expect(w.err).toContain("already inside a turn");
    // Started with none of the settings that say so, under the name that holds it.
    const bare = `env -i PATH="$PATH" HEAVY_LOCK="$HEAVY_LOCK" bash "${SCRIPT}" run outer build -- true`;
    expect(await run("outer", bare).done).toBe(1);
    expect(held()).toBe(false);
  }, 20000);
});
