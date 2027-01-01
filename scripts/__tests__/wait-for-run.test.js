/**
 * skills/helper-brief/wait-for-run.sh against a stand-in `gh` that answers from files, one answer
 * per question (the last one repeats). The stand-in runs the script's own jq filters through the
 * real `jq`, so a wrong filter fails here. Every program started is stopped by its own process id
 * before its folder is deleted.
 */
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSeal } = require("./data/sealed-run");

const SCRIPT = path.join(
  __dirname,
  "../../skills/helper-brief/wait-for-run.sh"
);
const SHA = "8c05244b571c64bb9c6c2579604dc104e4eb3142";
const OTHER_SHA = "0123456789abcdef0123456789abcdef01234567";
const FAKE_GH = `#!/bin/bash
F="$FAKE"
case "$1 $2" in
  "pr view") kind=pr ;;
  "run view") kind=run ;;
  "api rate_limit") kind=rate ;;
  *) echo "unexpected gh $*" >&2; exit 99 ;;
esac
expr=""
args=("$@")
for ((i = 0; i < $#; i++)); do [ "\${args[$i]}" = --jq ] && expr="\${args[$((i + 1))]}"; done
echo "$(date +%s) $kind" >>"$F/calls"
n=1
if [ "$kind" != rate ]; then
  n=$(($(cat "$F/n.$kind" 2>/dev/null || echo 0) + 1))
  echo "$n" >"$F/n.$kind"
  while [ "$n" -gt 1 ] && [ ! -e "$F/$kind.$n.json" ] && [ ! -e "$F/$kind.$n.fail" ]; do n=$((n - 1)); done
fi
if [ -e "$F/$kind.$n.fail" ]; then cat "$F/$kind.$n.fail" >&2; exit 1; fi
file="$F/$kind.$n.json"
[ "$kind" = rate ] && file="$F/rate.json"
[ -e "$file" ] || { echo "no stand-in answer for $kind" >&2; exit 1; }
if [ -n "$expr" ]; then jq -r "$expr" <"$file"; else cat "$file"; fi
`;

let at;
let seal;
let started;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** How long a test may wait for a thing that must happen: generous, so a busy machine is no failure. */
const until = async (what, test, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (test()) return;
    await sleep(20);
  }
  throw new Error(`gave up waiting for ${what}`);
};
const nowS = () => Math.floor(Date.now() / 1000);

const put = (kind, n, body) =>
  fs.writeFileSync(path.join(at, `${kind}.${n}.json`), JSON.stringify(body));
const fail = (kind, n, message) =>
  fs.writeFileSync(path.join(at, `${kind}.${n}.fail`), `${message}\n`);
/** gh's shape for the checks of a pull request. */
const run = (name, status, conclusion, url = `https://x/${name}`) => ({
  __typename: "CheckRun",
  name,
  status,
  conclusion,
  detailsUrl: url
});
const ok = (name) => run(name, "COMPLETED", "SUCCESS");
const pending = (name) => run(name, "IN_PROGRESS", "");
const pr = (n, checks, head = SHA) =>
  put("pr", n, { headRefOid: head, statusCheckRollup: checks });
const calls = (kind) =>
  fs
    .readFileSync(path.join(at, "calls"), "utf8")
    .split("\n")
    .filter((l) => l.endsWith(` ${kind}`))
    .map((l) => Number(l.split(" ")[0]));

const waitFor = (args, extraEnv = {}) => {
  const env = seal.env({
    FAKE: at,
    TMPDIR: at,
    WAIT_POLL_SECS: "0.1",
    // The tests' checks are called lint, tests and so on: the required names get their own tests.
    WAIT_REQUIRED_CHECKS: "",
    ...extraEnv
  });
  const child = spawn("bash", [SCRIPT, ...args], {
    env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const w = { child, ended: false };
  w.done = new Promise((resolve) =>
    child.on("close", (code) => {
      w.ended = true;
      w.endedAt = Date.now();
      resolve({ code, out, err });
    })
  );
  started.push(w);
  return w.done;
};
const prRun = (extraEnv) => waitFor(["77", SHA], extraEnv);

describe("wait-for-run.sh", () => {
  beforeAll(() => {
    // The stand-in needs the real jq: say so plainly rather than fail in every test.
    expect(spawnSync("jq", ["--version"]).status).toBe(0);
  });
  beforeEach(() => {
    at = fs.mkdtempSync(path.join(os.tmpdir(), "wait-run-"));
    started = [];
    // Only gh (the stand-in) and git on local folders (the repository's name) are expected; any
    // other program, or a git push, fetch or pull, fails the test.
    seal = createSeal();
    seal.expect("gh", FAKE_GH);
    seal.expectLocalGit();
    fs.writeFileSync(path.join(at, "calls"), "");
  });
  afterEach(async () => {
    try {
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
    } finally {
      seal.finish();
    }
  });

  describe("for a commit", () => {
    it("passes with one line, after asking once per look", async () => {
      pr(1, [ok("lint"), pending("tests")]);
      pr(2, [ok("lint"), ok("tests")]);
      const r = await prRun();
      expect(r.code).toBe(0);
      expect(r.out).toBe("All 2 checks passed on 8c05244b5.\n");
      expect(r.err).toBe("");
      // Two looks, one question each, and nothing else asked.
      expect(calls("pr")).toHaveLength(2);
      expect(
        fs.readFileSync(path.join(at, "calls"), "utf8").trim().split("\n")
      ).toHaveLength(2);
    }, 20000);

    it("doesn't stop at the first failure while others still run, then names only what failed", async () => {
      pr(1, [
        run("unit", "COMPLETED", "FAILURE", "https://x/unit"),
        pending("e2e"),
        ok("lint")
      ]);
      pr(2, [
        run("unit", "COMPLETED", "FAILURE", "https://x/unit"),
        ok("e2e"),
        ok("lint")
      ]);
      const r = await prRun();
      expect(r.code).toBe(1);
      expect(calls("pr")).toHaveLength(2);
      expect(r.out).toBe("");
      expect(r.err).toContain("1 of 3 checks on 8c05244b5 did not pass");
      expect(r.err).toContain("unit: failure https://x/unit");
      expect(r.err).not.toContain("e2e");
      expect(r.err).not.toContain("lint");
    }, 20000);

    it.each(["CANCELLED", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED"])(
      "counts %s as not passed",
      async (conclusion) => {
        pr(1, [ok("lint"), run("mac", "COMPLETED", conclusion)]);
        const r = await prRun();
        expect(r.code).toBe(1);
        expect(r.err).toContain(`mac: ${conclusion.toLowerCase()}`);
      },
      20000
    );

    it("takes a skipped check as fine only when the rest passed", async () => {
      pr(1, [ok("lint"), run("deploy", "COMPLETED", "SKIPPED")]);
      let r = await prRun();
      expect(r.code).toBe(0);
      expect(r.out).toBe("All 1 checks passed on 8c05244b5 (1 skipped).\n");

      fs.rmSync(path.join(at, "n.pr"));
      pr(1, [
        run("a", "COMPLETED", "SKIPPED"),
        run("b", "COMPLETED", "SKIPPED")
      ]);
      r = await prRun();
      expect(r.code).toBe(1);
      expect(r.err).toContain("Nothing passed");

      fs.rmSync(path.join(at, "n.pr"));
      pr(1, [
        run("a", "COMPLETED", "SKIPPED"),
        run("b", "COMPLETED", "FAILURE")
      ]);
      r = await prRun();
      expect(r.code).toBe(1);
      expect(r.err).toContain("b: failure");
    }, 30000);

    it("reads older-style statuses as checks too", async () => {
      const status = (context, state) => ({
        __typename: "StatusContext",
        context,
        state,
        targetUrl: `https://x/${context}`
      });
      pr(1, [ok("lint"), status("ci/old", "PENDING")]);
      pr(2, [ok("lint"), status("ci/old", "FAILURE")]);
      const r = await prRun();
      expect(r.code).toBe(1);
      expect(calls("pr")).toHaveLength(2);
      expect(r.err).toContain("ci/old: failure https://x/ci/old");
    }, 20000);

    const ORG = "Scratch org deploy and Apex tests";
    const SUMMARY = "LWC Jest and Code Analyzer";
    const count = (text, what) => text.split(what).length - 1;

    it("keeps waiting while no check exists yet, and says so once", async () => {
      pr(1, []);
      pr(2, []);
      pr(3, [ok("lint")]);
      const r = await prRun();
      expect(r.code).toBe(0);
      expect(calls("pr")).toHaveLength(3);
      expect(count(r.err, "No checks on 8c05244b5 yet")).toBe(1);
    }, 20000);

    it("doesn't call it passed while the CI summary or the org check isn't there yet", async () => {
      // One finished check, the summary not created yet: the case that said "All 1 checks passed".
      pr(1, [ok(ORG)]);
      pr(2, [ok(ORG)]);
      pr(3, [ok(ORG), pending(SUMMARY)]);
      pr(4, [ok(ORG), ok(SUMMARY)]);
      const r = await prRun({ WAIT_REQUIRED_CHECKS: undefined });
      expect(r.code).toBe(0);
      expect(calls("pr")).toHaveLength(4);
      expect(r.out).toBe("All 2 checks passed on 8c05244b5.\n");
      expect(count(r.err, "Checks not there yet")).toBe(1);
      expect(r.err).toContain(SUMMARY);
      expect(r.err).not.toContain(ORG);
    }, 20000);

    it("gives up, with its own code and the names, when a required check never appears", async () => {
      pr(1, [ok(SUMMARY)]);
      const r = await prRun({
        WAIT_REQUIRED_CHECKS: undefined,
        WAIT_STALL_SECS: "2"
      });
      expect(r.code).toBe(4);
      expect(r.err).toContain(`still not there: ${ORG}`);
    }, 20000);

    it("takes a skipped org check as finished, and the names can be changed", async () => {
      pr(1, [ok(SUMMARY), run(ORG, "COMPLETED", "SKIPPED")]);
      let r = await prRun({ WAIT_REQUIRED_CHECKS: undefined });
      expect(r.code).toBe(0);
      expect(r.out).toBe("All 1 checks passed on 8c05244b5 (1 skipped).\n");

      fs.rmSync(path.join(at, "n.pr"));
      pr(1, [ok(SUMMARY)]);
      pr(2, [ok(SUMMARY), ok("my check")]);
      r = await prRun({ WAIT_REQUIRED_CHECKS: `${SUMMARY}|my check` });
      expect(r.code).toBe(0);
      expect(calls("pr")).toHaveLength(3);
    }, 30000);

    it("reports a failure without waiting for a check that is not there", async () => {
      pr(1, [run("unit", "COMPLETED", "FAILURE")]);
      const r = await prRun({ WAIT_REQUIRED_CHECKS: undefined });
      expect(r.code).toBe(1);
      expect(calls("pr")).toHaveLength(1);
      expect(r.err).toContain("unit: failure");
    }, 20000);

    it("says so, with its own code, when the commit is no longer the newest", async () => {
      pr(1, [pending("tests")], OTHER_SHA);
      const r = await prRun();
      expect(r.code).toBe(3);
      expect(r.err).toContain(`now at ${OTHER_SHA}`);
      expect(r.out).toBe("");
    }, 20000);

    it("with --pr, follows a newer commit and returns only with that commit's result", async () => {
      pr(1, [pending("tests")]);
      pr(2, [pending("tests")], OTHER_SHA);
      pr(3, [ok("tests")], OTHER_SHA);
      const r = await waitFor(["--pr", "77"]);
      expect(r.code).toBe(0);
      expect(r.out).toContain("passed on 012345678");
      expect(r.err).toContain(`now at ${OTHER_SHA}`);
    }, 20000);

    it("with --pr, a failure on the newest commit still fails", async () => {
      pr(1, [run("tests", "COMPLETED", "FAILURE")], OTHER_SHA);
      const r = await waitFor(["--pr", "77"]);
      expect(r.code).toBe(1);
      expect(r.err).toContain("tests: failure");
    }, 20000);

    it("gives up with its own code when nothing has moved, but not while things keep moving", async () => {
      pr(1, [pending("tests")]);
      const stuck = await prRun({ WAIT_STALL_SECS: "2" });
      expect(stuck.code).toBe(4);
      expect(stuck.err).toContain("Nothing has moved");
      expect(calls("pr").length).toBeGreaterThan(1);

      // Fifteen looks, 1.5 seconds, each showing something new: not stuck.
      fs.rmSync(path.join(at, "n.pr"));
      for (let k = 1; k <= 14; k += 1) {
        pr(k, [
          ...Array.from({ length: k }, (_, i) => ok(`c${i}`)),
          pending("last")
        ]);
      }
      pr(
        15,
        Array.from({ length: 15 }, (_, i) => ok(`c${i}`))
      );
      const moving = await prRun({ WAIT_STALL_SECS: "1" });
      expect(moving.code).toBe(0);
    }, 30000);

    it("counts the time awake: a Mac that slept between two looks adds one look", async () => {
      pr(1, [pending("tests")]);
      const done = prRun({ WAIT_STALL_SECS: "5", WAIT_GAP_SECS: "1" });
      // It has asked a few times: its time is being counted.
      await until("it has asked a few times", () => calls("pr").length >= 3);
      // The lid closes: the script stops for five seconds of the clock.
      started[0].child.kill("SIGSTOP");
      await sleep(5000);
      started[0].child.kill("SIGCONT");
      const woke = Date.now();
      const r = await done;
      expect(r.code).toBe(4);
      // The sleep counted as one look, so about four seconds more are needed (three at the least,
      // for whole seconds and a slow `ps`); had all five counted it would stop at once.
      expect(started[0].endedAt - woke).toBeGreaterThanOrEqual(1000);
    }, 30000);

    it("never takes a refused or broken answer for a result, and waits out a spent limit", async () => {
      const reset = nowS() + 3;
      fail(
        "pr",
        1,
        "HTTP 403: API rate limit exceeded for user ID 1. (https://api.github.com/graphql)"
      );
      fs.writeFileSync(
        path.join(at, "rate.json"),
        JSON.stringify({
          resources: {
            core: { remaining: 4000, reset: reset + 3000 },
            graphql: { remaining: 0, reset }
          }
        })
      );
      fail("pr", 2, "HTTP 502: Bad Gateway");
      fail("pr", 3, "error connecting to api.github.com");
      pr(4, [ok("lint"), ok("tests")]);
      const r = await prRun();
      expect(r.code).toBe(0);
      expect(r.out).toBe("All 2 checks passed on 8c05244b5.\n");
      expect(r.err).toBe("");
      const asked = calls("pr");
      expect(asked).toHaveLength(4);
      // After the refusal it asked about the limit, and didn't ask again before it reset.
      expect(calls("rate")).toHaveLength(1);
      expect(asked[1]).toBeGreaterThanOrEqual(reset);
    }, 30000);

    it("gives up with its own code, never a failure, when GitHub never answers", async () => {
      fail("pr", 1, "HTTP 503: Service Unavailable");
      const r = await prRun({ WAIT_STALL_SECS: "1" });
      expect(r.code).toBe(4);
      expect(r.out).toBe("");
    }, 20000);

    it("asks once a minute, and the same after a refusal it can't date", async () => {
      pr(1, [pending("tests")]);
      const ask = async (env) => {
        // A stand-in `sleep` that notes how long it was asked to rest and stops the script.
        seal.replace(
          "sleep",
          `#!/bin/bash\necho "$1" >>"$FAKE/sleeps"\nkill -9 "$PPID"\n`
        );
        await prRun({ WAIT_POLL_SECS: undefined, ...env });
        return fs
          .readFileSync(path.join(at, "sleeps"), "utf8")
          .trim()
          .split("\n");
      };
      expect(await ask()).toEqual(["60"]);
      fs.rmSync(path.join(at, "sleeps"));
      fs.rmSync(path.join(at, "n.pr"));
      fail("pr", 1, "HTTP 403: API rate limit exceeded");
      expect(await ask()).toEqual(["60"]);
      // The default give-up is three hours.
      expect(fs.readFileSync(SCRIPT, "utf8")).toContain(
        "WAIT_STALL_SECS:-10800"
      );
    }, 20000);
  });

  describe("for a run", () => {
    const job = (
      name,
      conclusion,
      steps = [{ name: "step", conclusion: "success" }]
    ) => ({
      name,
      status: "completed",
      conclusion,
      url: `https://x/${name}`,
      steps
    });
    const runBody = (status, conclusion, jobs) => ({
      status,
      conclusion,
      name: "CI",
      jobs
    });

    it("prints only the jobs that failed, once the whole run has finished", async () => {
      put("run", 1, runBody("in_progress", "", [job("early", "failure")]));
      put(
        "run",
        2,
        runBody("completed", "failure", [
          job("fine", "success"),
          job("unit", "failure", [
            { name: "Build", conclusion: "success" },
            { name: "Test", conclusion: "failure" }
          ]),
          job("mac", "failure", []),
          job("late", "cancelled"),
          job("deploy", "skipped")
        ])
      );
      const r = await waitFor(["123456"]);
      expect(r.code).toBe(1);
      expect(calls("run")).toHaveLength(2);
      expect(r.out).toBe("");
      expect(r.err).toContain("Run 123456 (CI): failure");
      expect(r.err).toContain('unit: failure, step "Test" https://x/unit');
      expect(r.err).toContain("mac: failure (no steps ran) https://x/mac");
      expect(r.err).toContain("late: cancelled");
      expect(r.err).not.toContain("fine");
      expect(r.err).not.toContain("deploy");
    }, 20000);

    it("says in one line that it passed", async () => {
      put(
        "run",
        1,
        runBody("completed", "success", [
          job("a", "success"),
          job("b", "skipped")
        ])
      );
      const r = await waitFor(["5"]);
      expect(r).toEqual({ code: 0, out: "Run 5 (CI) passed.\n", err: "" });
    }, 20000);

    it("counts a cancelled or skipped run as not passed", async () => {
      put("run", 1, runBody("completed", "cancelled", [job("a", "cancelled")]));
      expect((await waitFor(["5"])).code).toBe(1);
      fs.rmSync(path.join(at, "n.run"));
      put("run", 1, runBody("completed", "skipped", []));
      expect((await waitFor(["5"])).code).toBe(1);
    }, 20000);

    it("waits out a refused answer", async () => {
      fail("run", 1, "HTTP 403: API rate limit exceeded");
      put("run", 2, runBody("completed", "success", []));
      const r = await waitFor(["5"]);
      expect(r.code).toBe(0);
      expect(calls("run")).toHaveLength(2);
    }, 20000);
  });

  it("wants a run id, or a pull request number and a full commit", async () => {
    for (const args of [
      [],
      ["abc"],
      ["77", "8c05244"],
      ["77", SHA, "extra"],
      ["x", SHA],
      ["--pr"],
      ["--pr", "x"],
      ["--pr", "77", SHA]
    ]) {
      const r = await waitFor(args);
      expect(r.code).toBe(2);
    }
    expect(calls("pr")).toEqual([]);
  }, 20000);
});
