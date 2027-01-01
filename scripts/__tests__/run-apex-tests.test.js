/**
 * scripts/run-apex-tests.mjs against a pretend org: a fake `sf` on the PATH (login only) and a
 * mock Tooling API. Nothing here touches a real org.
 */
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { createSeal } = require("./data/sealed-run");

// Each test starts a Node process; give it room when the machine is busy.
jest.setTimeout(30000);

const SCRIPT = path.resolve(__dirname, "..", "run-apex-tests.mjs");
const CLASSES = ["AlphaTest", "BetaTest"];

let server;
let port;
let work;
let calls;
let behave;
let seal;

const reply = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

/** What a passing class returns from runTestsSynchronous. */
const passed = (name, tests = 2) => ({
  numTestsRun: tests,
  numFailures: 0,
  failures: [],
  successes: [{ id: `id-${name}`, name, methodName: "works" }]
});

beforeAll((done) => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const url = decodeURIComponent(req.url);
      calls.push({
        url,
        method: req.method,
        auth: req.headers.authorization,
        body,
        at: Date.now()
      });
      if (req.headers.authorization !== "Bearer good-token") {
        return reply(res, 401, [
          { errorCode: "INVALID_SESSION_ID", message: "Session expired" }
        ]);
      }
      if (behave.cuts?.(url)) {
        res.writeHead(200, { "content-length": "500" });
        res.write('{"done":');
        return setTimeout(() => req.socket.destroy(), 50);
      }
      if (behave.drops?.(url)) {
        return req.socket.destroy(); // the connection drops: no answer at all
      }
      if (behave.queue?.answer(req.method, url, body, res)) {
        return undefined;
      }
      if (url.includes("SELECT NamespacePrefix FROM Organization")) {
        if (behave.namespaceFails) {
          return reply(res, 500, [
            { errorCode: "UNKNOWN_EXCEPTION", message: "Try again" }
          ]);
        }
        return reply(res, 200, {
          done: true,
          records: [{ NamespacePrefix: behave.namespace ?? null }]
        });
      }
      if (url.includes("SELECT Id FROM ApexCodeCoverageAggregate")) {
        if (behave.listFails) {
          return reply(res, 500, [
            { errorCode: "UNKNOWN_EXCEPTION", message: "Try again" }
          ]);
        }
        return reply(res, 200, {
          done: true,
          records: [{ Id: "agg-1" }, { Id: "agg-2" }]
        });
      }
      if (req.method === "DELETE") {
        if (behave.deleteFails) {
          return reply(res, 403, [
            { errorCode: "INSUFFICIENT_ACCESS", message: "Not allowed" }
          ]);
        }
        res.writeHead(204);
        return res.end();
      }
      if (url.includes("runTestsSynchronous")) {
        return behave.run(JSON.parse(body).tests[0].className, res);
      }
      if (url.includes("FROM ApexCodeCoverage WHERE")) {
        return reply(res, 200, {
          done: true,
          records: behave.perTest ?? [{ ApexClassOrTriggerId: "code-1" }]
        });
      }
      return reply(res, 200, {
        done: true,
        records: [
          {
            ApexClassOrTriggerId: "code-1",
            ApexClassOrTrigger: { Name: "Widget" },
            Coverage: { coveredLines: [1, 2, 3, 4], uncoveredLines: [5] }
          },
          ...(behave.aggregate || [])
        ]
      });
    });
  });
  server.listen(0, "127.0.0.1", () => {
    port = server.address().port;
    done();
  });
});

afterAll((done) => {
  server.closeAllConnections();
  server.close(done);
});

beforeEach(() => {
  calls = [];
  behave = { run: (name, res) => reply(res, 200, passed(name)) };
  work = fs.mkdtempSync(path.join(os.tmpdir(), "run-apex-tests-"));
  const classes = path.join(work, "force-app", "main", "default", "classes");
  fs.mkdirSync(classes, { recursive: true });
  CLASSES.forEach((name) =>
    fs.writeFileSync(
      path.join(classes, `${name}.cls`),
      `@IsTest\nprivate class ${name} {\n  @IsTest static void works() {}\n}\n`
    )
  );
  fs.writeFileSync(
    path.join(classes, "Widget.cls"),
    "public class Widget {\n  public void a() {\n    b();\n  }\n}\n"
  );
  // Widget runs at 80%, under the 90% every class needs, so it is pinned at its floor.
  fs.mkdirSync(path.join(work, "scripts"));
  writeFloors({ Widget: 80 });
  fs.writeFileSync(
    path.join(work, "sfdx-project.json"),
    JSON.stringify({ sourceApiVersion: "67.0" })
  );
  // The fake CLI: `org display` hides the token as the real one does; `show-access-token` gives
  // it (the first time a stale one when STALE_FIRST is set, to test a re-login).
  // Only sf and gh are expected; any other program the script starts fails the test.
  seal = createSeal();
  seal.expect(
    "sf",
    `#!/bin/sh
case "$*" in
  *"org display"*) echo '{"result":{"accessToken":"[REDACTED]","instanceUrl":"http://127.0.0.1:'"$PORT"'"}}' ;;
  *"show-access-token"*)
    if [ -n "$STALE_FIRST" ] && [ ! -f "$STALE_FIRST" ]; then
      touch "$STALE_FIRST"; echo '{"result":{"accessToken":"stale-token"}}'
    else echo '{"result":{"accessToken":"good-token"}}'; fi ;;
  *) echo '{"message":"unexpected"}'; exit 99 ;;
esac
`
  );
  // The fake gh: no CI run by default; STANDIN_GH_MODE=busy has CI's org job running, STANDIN_GH_MODE=fail can't
  // reach GitHub.
  seal.expect(
    "gh",
    `#!/bin/sh
case "$*" in *"run list"* | *"run view"*) ;; *) echo "unexpected gh $*" >&2; exit 99 ;; esac
case "$STANDIN_GH_MODE" in
  fail) echo "could not connect" >&2; exit 1 ;;
  fresh)
    case "$*" in
      *"run list"*"queued"*) echo '[{"databaseId":9,"createdAt":"'$(date -u +%Y-%m-%dT%H:%M:%SZ)'"}]' ;;
      *"run list"*) echo '[]' ;;
      *"run view"*) echo '{"jobs":[]}' ;;
    esac ;;
  ghost)
    case "$*" in
      *"run list"*"queued"*) echo '[{"databaseId":47899624194,"createdAt":"2020-01-01T00:00:00Z"}]' ;;
      *"run list"*) echo '[]' ;;
      *"run view"*) echo '{"jobs":[]}' ;;
    esac ;;
  busy)
    case "$*" in
      *"run list"*"in_progress"*) echo '[{"databaseId":7}]' ;;
      *"run list"*) echo '[]' ;;
      *"run view"*) echo '{"jobs":[{"name":"LWC Jest","status":"completed"},{"name":"Scratch org deploy and Apex tests","status":"in_progress"}]}' ;;
    esac ;;
  *)
    case "$*" in
      *"run list"*"in_progress"*) echo '[{"databaseId":8}]' ;;
      *"run list"*) echo '[]' ;;
      *"run view"*) echo '{"jobs":[{"name":"LWC Jest","status":"in_progress"}]}' ;;
    esac ;;
esac
`
  );
});

afterEach(() => {
  try {
    fs.rmSync(work, { recursive: true, force: true });
  } finally {
    seal.finish();
  }
});

function writeFloors(floors) {
  fs.writeFileSync(
    path.join(work, "scripts", "apex-coverage-floors.json"),
    JSON.stringify(floors)
  );
}

/** Runs the script in the temp project; resolves { code, out }. */
const run = (extraEnv = {}, args = [], nodeArgs = []) =>
  new Promise((resolve) => {
    const child = spawn("node", [...nodeArgs, SCRIPT, ...args], {
      cwd: work,
      env: seal.env({
        PORT: String(port),
        // Run as by hand, so the CI check runs, here and on CI alike.
        GITHUB_ACTIONS: "",
        ...extraEnv
      })
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });

/** "1/2": how many of the classes the summary says passed. */
const passedOf = (out) => /Summary: (\d+\/\d+)/.exec(out)?.[1];

const runCalls = () =>
  calls.filter((c) => c.url.includes("runTestsSynchronous"));

describe("run-apex-tests.mjs", () => {
  it("runs each class once, on its own, synchronously, and passes", async () => {
    const { code, out } = await run();
    expect(out).toContain("2/2 classes passed");
    expect(code).toBe(0);
    const sent = runCalls().map((c) => JSON.parse(c.body));
    expect(sent.map((s) => s.tests)).toEqual([
      [{ className: "AlphaTest" }],
      [{ className: "BetaTest" }]
    ]);
    // Only the synchronous endpoint is used, never an async test run.
    expect(
      calls.some((c) => /runTestsAsynchronous|\/runTests\b/.test(c.url))
    ).toBe(false);
    // The token never reaches the output.
    expect(out).not.toContain("good-token");
  });

  // Greg, 2026-12-06: the test org is made with the package's namespace, HereComesThe.
  it("in an org made with the namespace, runs each class by its namespaced name", async () => {
    behave.namespace = "HereComesThe";
    const { code, out } = await run();
    expect(out).toContain("2/2 classes passed");
    expect(code).toBe(0);
    const namespaceRead = calls.findIndex((c) =>
      c.url.includes("FROM Organization")
    );
    expect(namespaceRead).toBeGreaterThanOrEqual(0);
    // Read through the REST API, not the Tooling API, before any class runs.
    expect(calls[namespaceRead].url).toMatch(
      /\/services\/data\/v67\.0\/query\//
    );
    expect(namespaceRead).toBeLessThan(
      calls.findIndex((c) => c.url.includes("runTestsSynchronous"))
    );
    expect(runCalls().map((c) => JSON.parse(c.body).tests)).toEqual([
      [{ className: "HereComesThe.AlphaTest" }],
      [{ className: "HereComesThe.BetaTest" }]
    ]);
    // The report still names each class as the repository does.
    expect(out).toMatch(/PASS {2}AlphaTest/);
  });

  it("stops, running nothing, when the org's namespace can't be read", async () => {
    behave.namespaceFails = true;
    const { code, out } = await run();
    expect(code).toBe(1);
    expect(out).toContain("Could not read the test org's namespace");
    expect(runCalls()).toHaveLength(0);
  });

  it("run by hand, stops before touching the org while CI's org job is running, or when it can't tell", async () => {
    for (const [mode, said] of [
      [
        "busy",
        'A CI "Scratch org deploy and Apex tests" job is using the test org, so nothing was run'
      ],
      [
        "fail",
        "Couldn't check whether CI is using the test org (could not connect"
      ]
    ]) {
      calls = [];
      const { code, out } = await run({ STANDIN_GH_MODE: mode });
      expect(code).toBe(1);
      expect(out).toContain(said);
      expect(calls).toEqual([]);
      const one = await run({ STANDIN_GH_MODE: mode }, [
        "--class-names",
        "BetaTest"
      ]);
      expect(one.code).toBe(1);
      expect(calls).toEqual([]);
    }
  });

  it("stops for a run just queued whose jobs aren't made yet, and names a long-dead run it ignores", async () => {
    calls = [];
    const fresh = await run({ STANDIN_GH_MODE: "fresh" });
    expect(fresh.code).toBe(1);
    expect(fresh.out).toContain("is using the test org, so nothing was run");
    expect(calls).toEqual([]);
    const ghost = await run({ STANDIN_GH_MODE: "ghost" });
    expect(ghost.out).toContain(
      "ignored: run 47899624194 queued with no jobs since 2020-01-01T00:00:00Z"
    );
    expect(ghost.code).toBe(0);
  });

  it("runs when CI's runs in progress aren't using the org, and inside CI doesn't ask", async () => {
    expect((await run()).code).toBe(0);
    calls = [];
    const inCi = await run({ STANDIN_GH_MODE: "fail", GITHUB_ACTIONS: "true" });
    expect(inCi.code).toBe(0);
    expect(runCalls().length).toBe(2);
  });

  it("says Could not clear when the old coverage totals can't even be listed", async () => {
    behave.listFails = true;
    const { code, out } = await run();
    expect(code).toBe(1);
    expect(out).toContain(
      "Could not clear the test org's old coverage totals: "
    );
    expect(runCalls()).toEqual([]);
  });

  it("a class with only fields counts nothing even when the org keeps no row for it", async () => {
    fs.writeFileSync(
      path.join(work, "force-app", "main", "default", "classes", "Result.cls"),
      "global class Result {\n  @InvocableVariable global String said;\n  global Integer count;\n}\n"
    );
    const { code, out } = await run();
    expect(out).not.toContain("Result");
    expect(code).toBe(0);
  });

  it("annotation arguments aren't fields given a value: uninitialised fields under @InvocableVariable(label=... description=...) count nothing", async () => {
    fs.writeFileSync(
      path.join(work, "force-app", "main", "default", "classes", "Result.cls"),
      "global class Result {\n  @InvocableVariable(\n    label='row'\n    description='Which row (a = b).'\n  )\n  global Integer row;\n  @InvocableVariable(label='x' description='y' required=true)\n  global String message;\n}\n"
    );
    const { code, out } = await run();
    expect(out).not.toContain("Result");
    expect(code).toBe(0);
  });

  it.each([
    [
      "OutgoingResult",
      "global class OutgoingResult {\n  @InvocableVariable(label='x' description='y')\n  global Boolean sent = false;\n  @InvocableVariable(label='m' description='n')\n  global String message;\n}\n"
    ],
    [
      "Constants",
      "public class Constants {\n  public static final Map<String, Integer> ORDER = new Map<String, Integer>{ 'a' => 1, 'b' => 2 };\n}\n"
    ]
  ])(
    "a class whose class-level field is given a value (%s) has a line to run: with no row it is not run",
    async (name, source) => {
      fs.writeFileSync(
        path.join(
          work,
          "force-app",
          "main",
          "default",
          "classes",
          `${name}.cls`
        ),
        source
      );
      const { code, out } = await run();
      expect(out).toContain(`Not run by any test (counted as 0%): ${name}`);
      expect(code).toBe(1);
    }
  );

  it("a run of every class clears the org's old coverage totals before the first class", async () => {
    const { code, out } = await run();
    expect(code).toBe(0);
    expect(out).toContain("Cleared the test org's old coverage totals (2).");
    const deletes = calls.filter((c) => c.method === "DELETE");
    expect(deletes.map((c) => c.url).sort()).toEqual([
      "/services/data/v67.0/tooling/sobjects/ApexCodeCoverageAggregate/agg-1",
      "/services/data/v67.0/tooling/sobjects/ApexCodeCoverageAggregate/agg-2"
    ]);
    const firstRun = calls.findIndex((c) =>
      c.url.includes("runTestsSynchronous")
    );
    expect(calls.findIndex((c) => c.method === "DELETE")).toBeLessThan(
      firstRun
    );
  });

  it("stops, running nothing, when the old coverage totals can't be cleared", async () => {
    behave.deleteFails = true;
    const { code, out } = await run();
    expect(code).toBe(1);
    expect(out).toContain(
      "Could not clear the test org's old coverage totals: INSUFFICIENT_ACCESS: Not allowed"
    );
    expect(runCalls()).toEqual([]);
  });

  it("--class-names leaves the org's coverage totals alone", async () => {
    await run({}, ["--class-names", "BetaTest"]);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("fails the run when a test method fails", async () => {
    behave.run = (name, res) =>
      name === "BetaTest"
        ? reply(res, 200, {
            numTestsRun: 2,
            numFailures: 1,
            failures: [
              {
                id: "id-b",
                name,
                methodName: "breaks",
                message: "Expected 1, got 2"
              }
            ],
            successes: []
          })
        : reply(res, 200, passed(name));
    const { code, out } = await run();
    expect(code).toBe(1);
    expect(out).toContain("FAIL  BetaTest");
    expect(out).toContain("breaks: Expected 1, got 2");
  });

  it("fails the run when a class does not compile", async () => {
    behave.run = (name, res) =>
      reply(res, 400, [
        { errorCode: "INVALID_INPUT", message: "Compile error in AlphaTest" }
      ]);
    const { code, out } = await run();
    expect(code).toBe(1);
    expect(out).toContain("could not run");
    expect(out).toContain("Compile error in AlphaTest");
  });

  const maintenance = (res, status) => {
    res.writeHead(status, { "content-type": "text/html" });
    res.end("<html>\n<body>We are down for maintenance.</body>\n</html>");
  };

  it.each([200, 503])(
    "asks again when Salesforce answers with its maintenance page (HTTP %i)",
    async (status) => {
      let asked = 0;
      behave.run = (name, res) =>
        name === "AlphaTest" && ++asked === 1
          ? maintenance(res, status)
          : reply(res, 200, passed(name));
      const { code, out } = await run({ WAIT_BUSY_MS: "5" });
      expect(code).toBe(0);
      expect(asked).toBe(2);
      expect(out).toContain("trying AlphaTest again");
    }
  );

  it("still fails when the maintenance page never goes away", async () => {
    behave.run = (name, res) => maintenance(res, 503);
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(code).toBe(1);
    expect(out).toContain("could not run");
    // Asked once, then six times more; then nothing else is tried, since the run can't pass now.
    expect(runCalls().length).toBe(7);
    expect(out).toContain("the run stops here, 1 classes not run");
    expect(out).toContain("2 classes could not run: AlphaTest, BetaTest");
  });

  it("stops at a busy org when asking again after no answer too", async () => {
    let alpha = 0;
    behave.run = (name, res) => {
      if (name === "BetaTest") return res.socket.destroy();
      return ++alpha === 1 ? res.socket.destroy() : maintenance(res, 503);
    };
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(passedOf(out)).toBe("0/2");
    // BetaTest, next in that round, isn't asked again.
    expect(asked().filter((name) => name === "BetaTest").length).toBe(1);
    expect(code).toBe(1);
  });

  it("refuses a name that is no test class here, and runs nothing", async () => {
    const { code, out } = await run({}, [
      "--class-names",
      "AlphaTest,BetaTset"
    ]);
    expect(out).toContain(
      "Not a test class here, so nothing was run: BetaTset"
    );
    expect([code, runCalls().length]).toEqual([1, 0]);
  });

  it("does not ask again for a real failure that mentions maintenance", async () => {
    behave.run = (name, res) =>
      reply(res, 400, [
        { errorCode: "INVALID_INPUT", message: "Pool is down for maintenance" }
      ]);
    const { code } = await run({ WAIT_BUSY_MS: "5" });
    expect(code).toBe(1);
    expect(runCalls().length).toBe(2);
  });

  // 2026-12-31: a 70-minute run was lost to one "fetch failed", with no test failing.
  const drop = (res) => res.socket.destroy();
  /** AlphaTest's first `times` requests get no answer; the rest pass. */
  const unanswered = (times) => {
    let asked = 0;
    return (name, res) =>
      name === "AlphaTest" && ++asked <= times
        ? drop(res)
        : reply(res, 200, passed(name));
  };
  const asked = () =>
    runCalls().map((c) => JSON.parse(c.body).tests[0].className);

  it("runs a class again, after the others and a pause, when its request got no answer", async () => {
    behave.run = unanswered(1);
    const { code, out } = await run({ WAIT_BUSY_MS: "200" });
    expect(asked()).toEqual(["AlphaTest", "BetaTest", "AlphaTest"]);
    // A pause before the next class and another before running it again: the org may still be
    // running the unanswered one. (Timers may fire a millisecond early.)
    const [first, next, again] = runCalls().map((c) => c.at);
    expect(next - first).toBeGreaterThanOrEqual(190);
    expect(again - next).toBeGreaterThanOrEqual(190);
    expect(out).toMatch(/PASS {2}AlphaTest.*ran again after no answer/);
    expect(out).not.toContain("FAIL");
    expect(out).toContain("2/2 classes passed, 4 tests ran, 0 failed.");
    expect(out).toContain("Ran again after no answer: AlphaTest.");
    expect(code).toBe(0);
  });

  describe("in the org's queue", () => {
    /**
     * A pretend queue with room. `fails`: class name -> true when its test fails beside others.
     * Each look finds one more class finished, unless `stuck`.
     */
    const queue = (own = {}) => {
      const q = {
        room: 6060,
        fails: () => false,
        sent: [],
        aborted: 0,
        looks: 0,
        ...own
      };
      const finished = (i) => !q.stuck && q.looks > i;
      const items = () =>
        q.sent.map((name, i) => ({
          Id: `item-${name}`,
          ParentJobId: "707run",
          ApexClassId: `id-${name}`,
          ApexClass: { Name: name },
          ...(finished(i)
            ? {
                Status: "Completed",
                ExtendedStatus: "(1/1)",
                ...q.item?.(name)
              }
            : { Status: q.stuck && q.aborted ? "Aborted" : "Queued" })
        }));
      q.answer = (method, url, body, res) => {
        const rows = (records) => {
          reply(res, 200, { done: true, records });
          return true;
        };
        if (url.endsWith("/limits")) {
          reply(res, 200, { DailyAsyncApexTests: { Remaining: q.room } });
          return true;
        }
        if (url.includes("runTestsAsynchronous")) {
          if (q.busy) {
            reply(res, 400, [
              {
                errorCode: "ORG_ADMIN_LOCKED",
                message: "admin operation already in progress"
              }
            ]);
            return true;
          }
          q.named = JSON.parse(body).tests.map((t) => t.className);
          q.sent = q.named.map((name) => name.split(".").pop());
          if (q.drops) res.socket.destroy();
          else reply(res, 200, "707run");
          return true;
        }
        if (url.includes("composite/sobjects")) {
          const { records } = JSON.parse(body);
          if (!q.refuses) {
            q.aborted += records.length;
            q.leftover = 0;
          }
          reply(
            res,
            200,
            records.map(() => ({ success: !q.refuses }))
          );
          return true;
        }
        // A run a stopped CI job left behind, done after `leftover` looks (or once stopped).
        const old = { Id: "old", ParentJobId: "707old", Status: "Queued" };
        if (url.includes("SELECT ParentJobId FROM ApexTestQueueItem")) {
          const left = q.leftover > 0 ? [old] : [];
          return rows(
            url.includes("WHERE Status") ? left : [...items(), ...left]
          );
        }
        if (url.includes("ParentJobId = '707old'")) {
          if (url.includes("SELECT Status") && q.leftover !== Infinity) {
            q.leftover -= 1;
          }
          return rows([
            { ...old, Status: q.leftover > 0 ? "Queued" : "Completed" }
          ]);
        }
        if (url.includes("SELECT Status FROM ApexTestQueueItem")) {
          q.looks += 1;
          return rows(items());
        }
        if (url.includes("FROM ApexTestQueueItem")) return rows(items());
        if (url.includes("FROM ApexTestResult")) {
          return rows(
            q.sent
              .filter((name, i) => finished(i) && !q.item?.(name)?.noResult)
              .flatMap((name) => [
                {
                  ApexClassId: `id-${name}`,
                  MethodName: "setup",
                  Outcome: q.setup?.(name) ?? "Pass",
                  IsTestSetup: true,
                  RunTime: 500
                },
                {
                  ApexClassId: `id-${name}`,
                  MethodName: "works",
                  Outcome:
                    q.fails(name) || q.outcome?.(name)
                      ? q.outcome?.(name) || "Fail"
                      : "Pass",
                  Message: q.fails(name) ? "row locked" : null,
                  IsTestSetup: false,
                  RunTime: 1000
                }
              ])
          );
        }
        return false;
      };
      behave.queue = q;
      return q;
    };
    const quick = { WAIT_BUSY_MS: "5" };

    it("sends every class at once, and runs none directly", async () => {
      const q = queue();
      const { code, out } = await run(quick);
      expect(q.sent).toEqual(["AlphaTest", "BetaTest"]);
      expect(runCalls()).toEqual([]);
      expect(out).toMatch(/PASS {2}AlphaTest +1 tests, 0 failed +1\.5 s/);
      expect(out).toContain("2/2 classes passed, 2 tests ran, 0 failed.");
      expect(code).toBe(0);
    });

    it("runs them one at a time when the org has too little room left today", async () => {
      const q = queue({ room: 1 });
      const { code, out } = await run(quick);
      expect(q.sent).toEqual([]);
      expect(out).toContain("one at a time (the org says 1 more can be queued");
      expect([code, runCalls().length]).toEqual([0, 2]);
    });

    it("runs a class that failed beside others again alone, and counts that result", async () => {
      queue({ fails: (name) => name === "AlphaTest" });
      const passes = await run(quick);
      expect(asked()).toEqual(["AlphaTest"]);
      expect(passes.out).toMatch(
        /ALONE AlphaTest[^]*row locked[^]*PASS {2}AlphaTest/
      );
      expect(passes.out).toContain(
        "Failed beside others, passed alone: AlphaTest."
      );
      expect(passes.code).toBe(0);

      queue({ fails: (name) => name === "AlphaTest" });
      behave.run = (name, res) =>
        reply(res, 200, {
          numTestsRun: 1,
          numFailures: 1,
          successes: [],
          failures: [{ id: "x", methodName: "works", message: "wrong" }]
        });
      const fails = await run(quick);
      expect(fails.out).toMatch(/FAIL {2}AlphaTest/);
      expect(fails.out).toContain("1/2 classes passed");
      expect(fails.code).toBe(1);
    });

    it("gives no second try when more than 10 failed", async () => {
      addClasses(...[..."CDEFGHIJK"].map((letter) => `${letter}Test`));
      queue({ fails: () => true });
      const { code, out } = await run(quick);
      expect(runCalls()).toEqual([]);
      expect(out).toContain("11 classes with failed tests");
      expect(code).toBe(1);
    });

    it.each([
      ["stopped part way", { Status: "Failed", ExtendedStatus: null }],
      ["the org didn't complete", { Status: "Aborted" }],
      ["missing a result", { ExtendedStatus: "(2/2)" }],
      ["with no result", { noResult: true }]
    ])("fails a class %s", async (_, item) => {
      queue({ item: (name) => (name === "BetaTest" ? item : {}) });
      const { code, out } = await run(quick);
      expect(out).toMatch(/FAIL {2}BetaTest +could not run/);
      expect(out).toContain("1/2 classes passed");
      expect(code).toBe(1);
    });

    it.each([
      ["a setup method failed", { setup: () => "Fail" }],
      ["was skipped", { outcome: () => "Skip" }],
      ["did not compile", { outcome: () => "CompileFail" }]
    ])("is not a pass when a class's test %s", async (_, how) => {
      queue(how);
      behave.run = (name, res) =>
        reply(res, 200, { numTestsRun: 0, failures: [], successes: [] });
      const { code, out } = await run(quick);
      expect(out).toContain("0/2 classes passed");
      expect(code).toBe(1);
    });

    it("names the classes with the org's namespace", async () => {
      behave.namespace = "HereComesThe";
      const q = queue();
      const { code } = await run(quick);
      expect(q.named).toEqual([
        "HereComesThe.AlphaTest",
        "HereComesThe.BetaTest"
      ]);
      expect(code).toBe(0);
    });

    it("waits for a run left behind before it clears the totals, one at a time too", async () => {
      for (const room of [6060, 0]) {
        calls = [];
        queue({ leftover: 3, room });
        const { code } = await run(quick);
        const at = (words) =>
          calls.map((c) => c.url.includes(words)).lastIndexOf(true);
        const cleared = calls.findIndex((c) => c.method === "DELETE");
        expect(at("707old")).toBeGreaterThan(-1);
        expect(at("707old")).toBeLessThan(cleared);
        expect(code).toBe(0);
      }
    });

    it("stops a run left behind that is stuck, and runs nothing when the org refuses", async () => {
      const q = queue({ leftover: Infinity });
      const { code } = await run(quick);
      expect([code, q.aborted]).toEqual([0, 1]);

      const kept = queue({ leftover: Infinity, refuses: true });
      const refused = await run(quick);
      expect(refused.out).toContain("could not be stopped, so nothing was run");
      expect([refused.code, kept.sent]).toEqual([1, []]);
    });

    it("names a class that passed alone only after the org gave no answer", async () => {
      queue({ fails: (name) => name === "AlphaTest" });
      behave.run = unanswered(1);
      const { code, out } = await run(quick);
      expect(out).toMatch(/passed alone: .*AlphaTest/);
      expect(code).toBe(0);
    });

    it("stops a queue where nothing finishes, and takes it out of the org", async () => {
      const q = queue({ stuck: true });
      const { code, out } = await run(quick);
      expect(out).toContain("so the run was stopped");
      expect(passedOf(out)).toBe("0/2");
      expect(q.aborted).toBe(2);
      expect(code).toBe(1);
    });

    it("stops when the org never gets free", async () => {
      queue({ busy: true });
      const { code, out } = await run(quick);
      expect(passedOf(out)).toBe("0/2");
      expect(
        calls.filter((c) => c.url.includes("runTestsAsynchronous")).length
      ).toBe(7);
      expect(runCalls()).toEqual([]);
      expect(code).toBe(1);
    });

    it("finds the run it started when the answer was lost, and doesn't start a second", async () => {
      queue({ drops: true });
      const { code } = await run(quick);
      expect(
        calls.filter((c) => c.url.includes("runTestsAsynchronous")).length
      ).toBe(1);
      expect(code).toBe(0);
    });
  });

  it("fails a class that never answers, after asking three times", async () => {
    behave.run = unanswered(Infinity);
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(asked()).toEqual([
      "AlphaTest",
      "BetaTest",
      "AlphaTest",
      "AlphaTest"
    ]);
    expect(out).toMatch(/FAIL {2}AlphaTest.*could not run: fetch failed/);
    expect(out).toContain("1/2 classes passed, 2 tests ran, 0 failed.");
    expect(code).toBe(1);
  });

  it("never runs a failed test again, also not one that failed when run again", async () => {
    let alpha = 0;
    behave.run = (name, res) => {
      if (name === "AlphaTest" && ++alpha === 1) {
        return drop(res);
      }
      return reply(res, 200, {
        numTestsRun: 2,
        numFailures: 1,
        failures: [{ id: `id-${name}`, name, methodName: "breaks" }],
        successes: []
      });
    };
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(asked()).toEqual(["AlphaTest", "BetaTest", "AlphaTest"]);
    expect(out).toContain("0/2 classes passed, 4 tests ran, 2 failed.");
    expect(code).toBe(1);
  });

  it.each([
    ["the namespace", "FROM Organization"],
    ["the coverage", "SELECT ApexClassOrTriggerId, ApexClassOrTrigger.Name"]
  ])("asks again when reading %s gets no answer", async (_, query) => {
    let dropped = 0;
    behave.drops = (url) => url.includes(query) && ++dropped === 1;
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(dropped).toBe(2);
    expect(out).toContain("Apex tests passed");
    expect(code).toBe(0);
  });

  // Node's fetch gives up after 300 s by itself: that class is slow, and still running.
  it.each(["UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"])(
    "counts fetch's own %s as too slow, and asks once",
    async (cause) => {
      const tries = path.join(work, "tries");
      const standIn = path.join(work, "slow-fetch.mjs");
      fs.writeFileSync(
        standIn,
        `import { appendFileSync } from "node:fs";
const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(init.body || "").includes("AlphaTest")) {
    appendFileSync(${JSON.stringify(tries)}, "x");
    throw new TypeError("fetch failed", { cause: { code: "${cause}" } });
  }
  return real(url, init);
};
`
      );
      const { code, out } = await run(
        { WAIT_BUSY_MS: "5" },
        [],
        ["--import", standIn]
      );
      expect(fs.readFileSync(tries, "utf8")).toBe("x");
      expect(out).toContain("could not run: took longer than 5 minutes");
      expect(out).toContain("1/2 classes passed");
      expect(code).toBe(1);
    }
  );

  // An answer that had started means the test ran, and it may hold a failure.
  it("does not run a class again when its answer is cut off part way", async () => {
    let alpha = 0;
    behave.run = (name, res) => {
      if (name !== "AlphaTest" || ++alpha > 1) {
        return reply(res, 200, passed(name));
      }
      res.writeHead(200, {
        "content-type": "application/json",
        "content-length": "500"
      });
      res.write('{"numTestsRun":2,"numFailures":1,"failures":[{"methodName":');
      setTimeout(() => res.socket.destroy(), 50);
    };
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(asked()).toEqual(["AlphaTest", "BetaTest"]);
    expect(out).toMatch(/FAIL {2}AlphaTest.*the answer was cut off/);
    expect(out).toContain("1/2 classes passed");
    expect(code).toBe(1);
  });

  it("asks a query again when its answer is cut off part way", async () => {
    let cut = 0;
    behave.cuts = (url) => url.includes("FROM Organization") && ++cut === 1;
    const { code } = await run({ WAIT_BUSY_MS: "5" });
    expect(cut).toBe(2);
    expect(code).toBe(0);
  });

  /** AlphaTest, BetaTest and `more` further test classes. */
  const addClasses = (...more) =>
    more.forEach((name) =>
      fs.writeFileSync(
        path.join(
          work,
          "force-app",
          "main",
          "default",
          "classes",
          `${name}.cls`
        ),
        `@IsTest\nprivate class ${name} {\n  @IsTest static void works() {}\n}\n`
      )
    );
  /** Every class's first request gets no answer. */
  const allUnansweredOnce = () => {
    const seen = new Set();
    return (name, res) => {
      if (seen.has(name)) {
        return reply(res, 200, passed(name));
      }
      seen.add(name);
      return drop(res);
    };
  };

  // A network that stays down: running 261 classes three times over would outlast CI's job.
  it.each([
    [5, 10, "5/5 classes passed", 0],
    [6, 6, "0/6 classes passed", 1]
  ])(
    "with %i classes unanswered, sends %i requests in all",
    async (count, requests, summary, exit) => {
      addClasses(
        ...["C", "D", "E", "F"].slice(0, count - 2).map((l) => `${l}Test`)
      );
      behave.run = allUnansweredOnce();
      const { code, out } = await run({ WAIT_BUSY_MS: "5" });
      expect(runCalls()).toHaveLength(requests);
      expect(out).toContain(summary);
      expect(
        out.includes(
          "more than 5, so none is run again: too many got no answer to try them again."
        )
      ).toBe(count > 5);
      expect(out.includes("Ran again after no answer")).toBe(count <= 5);
      expect(code).toBe(exit);
    }
  );

  it("pauses once for several unanswered classes in a row", async () => {
    addClasses("CTest", "DTest");
    let n = 0;
    behave.run = (name, res) =>
      ++n <= 3 ? drop(res) : reply(res, 200, passed(name));
    const { code } = await run({ WAIT_BUSY_MS: "1000" });
    const at = runCalls().map((c) => c.at);
    const long = at.slice(1).map((t, i) => t - at[i] >= 900);
    // After the first of the row, and before running them again; nowhere else.
    expect(long).toEqual([true, false, false, true, false, false]);
    expect(code).toBe(0);
  });

  it("fails the run when the coverage is never answered", async () => {
    let dropped = 0;
    behave.drops = (url) =>
      url.includes("SELECT ApexClassOrTriggerId, ApexClassOrTrigger.Name") &&
      ++dropped > 0;
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(dropped).toBe(3);
    expect(out).toContain("Could not read coverage: fetch failed");
    expect(out).not.toContain("Apex tests passed");
    expect(code).toBe(1);
  });

  // 2026-12-31: the floor, a few lines above a long list, was missed, and a rerun was lost on it.
  const ending = (out) => out.slice(out.indexOf("Apex tests FAILED"));
  const betaFails = (name, res) =>
    reply(res, 200, {
      ...passed(name),
      ...(name === "BetaTest" && {
        numFailures: 1,
        successes: [],
        failures: [{ id: "id-b", name, methodName: "breaks" }]
      })
    });

  it("ends with every reason, and that a floor may be low because a class didn't run", async () => {
    writeFloors({ Widget: 81 });
    behave.run = unanswered(Infinity);
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(ending(out)).toBe(
      "Apex tests FAILED:\n" +
        "- 1 class got no answer: AlphaTest\n" +
        "- 1 file under its coverage floor: Widget 80.0% (needs 81%)\n" +
        "This may be low only because a class failed or didn't run.\n"
    );
    expect(code).toBe(1);
  });

  it("says running it again won't help a floor when every class answered", async () => {
    writeFloors({ Widget: 81 });
    behave.run = unanswered(1); // answered when run again
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(ending(out)).toBe(
      "Apex tests FAILED:\n" +
        "- 1 file under its coverage floor: Widget 80.0% (needs 81%)\n" +
        "Running it again won't help, unless something was deployed to the test org during this run.\n"
    );
    expect(code).toBe(1);
  });

  // A failed test stops early, so its lines after that point don't count.
  it("says a floor may be low because a class failed", async () => {
    writeFloors({ Widget: 81 });
    behave.run = betaFails;
    const { out } = await run();
    expect(ending(out)).toBe(
      "Apex tests FAILED:\n" +
        "- 1 class with failed tests: BetaTest\n" +
        "- 1 file under its coverage floor: Widget 80.0% (needs 81%)\n" +
        "This may be low only because a class failed or didn't run.\n"
    );
  });

  it("says nothing about running again when no floor is among the reasons", async () => {
    behave.run = betaFails;
    const { out } = await run();
    expect(ending(out)).toBe(
      "Apex tests FAILED:\n- 1 class with failed tests: BetaTest\n"
    );
  });

  it("keeps the classes' reasons when the coverage can't be read", async () => {
    behave.run = betaFails;
    behave.drops = (url) =>
      url.includes("SELECT ApexClassOrTriggerId, ApexClassOrTrigger.Name");
    const { code, out } = await run({ WAIT_BUSY_MS: "5" });
    expect(ending(out)).toBe(
      "Apex tests FAILED:\n" +
        "- 1 class with failed tests: BetaTest\n" +
        "- coverage could not be read: fetch failed\n"
    );
    expect(code).toBe(1);
  });

  it("names five classes of many in a reason's line", async () => {
    addClasses("CTest", "DTest", "ETest", "FTest");
    behave.run = (name, res) => drop(res);
    const { out } = await run({ WAIT_BUSY_MS: "5" });
    expect(ending(out)).toBe(
      "Apex tests FAILED:\n- 6 classes got no answer: AlphaTest, BetaTest, CTest, DTest, ETest and 1 more\n"
    );
  });

  it("fails the run when a class runs no tests", async () => {
    behave.run = (name, res) =>
      reply(res, 200, {
        numTestsRun: 0,
        numFailures: 0,
        failures: [],
        successes: []
      });
    const { code, out } = await run();
    expect(code).toBe(1);
    expect(out).toContain("no tests ran");
  });

  it("shows the org's reason when a class that did not compile ran no tests", async () => {
    behave.run = (name, res) =>
      reply(res, 200, {
        numTestsRun: 0,
        numFailures: 1,
        failures: [
          {
            id: "id-x",
            name,
            methodName: "setup",
            message: "Dependent class is invalid"
          }
        ],
        successes: []
      });
    const { code, out } = await run();
    expect(code).toBe(1);
    expect(out).toContain("Dependent class is invalid");
  });

  it("logs in again once when the session is refused", async () => {
    const marker = path.join(work, "stale-marker");
    const { code } = await run({ STALE_FIRST: marker });
    expect(code).toBe(0);
    // The first call (clearing the old coverage totals) is refused; every later one logs in again.
    const auths = calls.map((c) => c.auth);
    expect(auths[0]).toBe("Bearer stale-token");
    expect(runCalls().length).toBe(2);
    expect(auths.slice(1).every((a) => a === "Bearer good-token")).toBe(true);
  });

  it("fails when coverage is below 75%", async () => {
    fs.writeFileSync(
      path.join(work, "force-app", "main", "default", "classes", "Other.cls"),
      "public class Other {\n  public void a() {\n    b();\n    c();\n    d();\n    e();\n  }\n}\n"
    );
    const { code, out } = await run();
    expect(code).toBe(1);
    expect(out).toContain("Not run by any test");
    expect(out).toContain("deploy to the test org while this run was going");
  });

  it("--class-names runs only those classes and does not require coverage", async () => {
    fs.writeFileSync(
      path.join(work, "force-app", "main", "default", "classes", "Other.cls"),
      "public class Other {\n  public void a() {\n    b();\n    c();\n    d();\n    e();\n  }\n}\n"
    );
    const { code, out } = await run({}, ["--class-names", "BetaTest"]);
    expect(out).toContain("1/1 classes passed");
    expect(out).toContain("not checked");
    expect(code).toBe(0);
    expect(runCalls().map((c) => JSON.parse(c.body).tests)).toEqual([
      [{ className: "BetaTest" }]
    ]);
  });

  it("a class the org counts no lines in (only fields) is not called not run", async () => {
    fs.writeFileSync(
      path.join(work, "force-app", "main", "default", "classes", "Result.cls"),
      "public class Result {\n  public Integer row;\n  public String message;\n}\n"
    );
    behave.aggregate = [
      {
        ApexClassOrTriggerId: "code-2",
        ApexClassOrTrigger: { Name: "Result" },
        Coverage: { coveredLines: [], uncoveredLines: [] }
      }
    ];
    const { code, out } = await run();
    expect(out).not.toContain("Not run by any test");
    expect(out).toContain("Coverage of this repository's Apex: 80%");
    expect(code).toBe(0);
  });

  it("a class with code is still not run when the org counts no lines in it", async () => {
    fs.writeFileSync(
      path.join(work, "force-app", "main", "default", "classes", "Reset.cls"),
      "public class Reset {\n  public String row = '}';\n  public String u = 'https://host/x';\n  public void a() { b(); }\n}\n"
    );
    behave.aggregate = [
      {
        ApexClassOrTriggerId: "code-4",
        ApexClassOrTrigger: { Name: "Reset" },
        Coverage: { coveredLines: [], uncoveredLines: [] }
      }
    ];
    const { out } = await run();
    expect(out).toContain("Not run by any test (counted as 0%): Reset");
  });

  it("a trigger is still not run when the org counts no lines in it", async () => {
    const triggers = path.join(
      work,
      "force-app",
      "main",
      "default",
      "triggers"
    );
    fs.mkdirSync(triggers, { recursive: true });
    fs.writeFileSync(
      path.join(triggers, "Watch.trigger"),
      "trigger Watch on Account (before insert) {\n  Handler.run();\n}\n"
    );
    behave.aggregate = [
      {
        ApexClassOrTriggerId: "code-5",
        ApexClassOrTrigger: { Name: "Watch" },
        Coverage: { coveredLines: [], uncoveredLines: [] }
      }
    ];
    const { out } = await run();
    expect(out).toContain("Not run by any test (counted as 0%): Watch");
  });

  it("a class with lines that no test of this run touched is still not run", async () => {
    behave.aggregate = [
      {
        ApexClassOrTriggerId: "code-3",
        ApexClassOrTrigger: { Name: "Other" },
        Coverage: { coveredLines: [1], uncoveredLines: [2] }
      }
    ];
    fs.writeFileSync(
      path.join(work, "force-app", "main", "default", "classes", "Other.cls"),
      "public class Other {\n  public void a() {\n    b();\n  }\n}\n"
    );
    const { out } = await run();
    expect(out).toContain("Not run by any test (counted as 0%): Other");
  });

  it("uses the aggregate totals when the org keeps no per-test coverage", async () => {
    behave.perTest = [];
    const { code, out } = await run();
    expect(out).toContain("Coverage of this repository's Apex: 80%");
    expect(code).toBe(0);
  });

  it("prints every class's coverage, lowest first", async () => {
    behave.aggregate = [
      {
        ApexClassOrTriggerId: "code-6",
        ApexClassOrTrigger: { Name: "Gadget" },
        Coverage: { coveredLines: [1, 2, 3, 4, 5], uncoveredLines: [] }
      }
    ];
    behave.perTest = [];
    fs.writeFileSync(
      path.join(work, "force-app", "main", "default", "classes", "Gadget.cls"),
      "public class Gadget {\n  public void a() {\n    b();\n  }\n}\n"
    );
    const { code, out } = await run();
    expect(out).toMatch(
      /80\.0% {2}Widget \(pinned at 80%\)\n\s+100\.0% {2}Gadget\n/
    );
    expect(code).toBe(0);
  });

  it("fails a class under 90% that has no floor, even when the total is fine", async () => {
    writeFloors({});
    behave.perTest = [];
    behave.aggregate = Array.from({ length: 4 }, (_, i) => ({
      ApexClassOrTriggerId: `full-${i}`,
      ApexClassOrTrigger: { Name: `Full${i}` },
      Coverage: { coveredLines: [1, 2, 3, 4, 5], uncoveredLines: [] }
    }));
    behave.aggregate.forEach(({ ApexClassOrTrigger: { Name } }) =>
      fs.writeFileSync(
        path.join(
          work,
          "force-app",
          "main",
          "default",
          "classes",
          `${Name}.cls`
        ),
        `public class ${Name} {\n  public void a() {\n    b();\n  }\n}\n`
      )
    );
    const { code, out } = await run();
    expect(out).toContain("Coverage of this repository's Apex: 96%");
    expect(out).toContain("Widget 80.0% (needs 90%)");
    expect(code).toBe(1);
  });

  it("fails a pinned class that falls below its floor", async () => {
    writeFloors({ Widget: 81 });
    const { code, out } = await run();
    expect(out).toContain("Widget 80.0% (needs 81%)");
    expect(code).toBe(1);
  });

  it("names a pinned class whose floor can go up", async () => {
    writeFloors({ Widget: 70 });
    const { code, out } = await run();
    expect(out).toContain("Above their floor");
    expect(out).toContain("Widget 80%");
    expect(code).toBe(0);
  });

  it("a pinned class exactly at its floor passes", async () => {
    writeFloors({ Widget: 80 });
    const { code } = await run();
    expect(code).toBe(0);
  });

  it("with no floors file every class needs 90%", async () => {
    fs.rmSync(path.join(work, "scripts", "apex-coverage-floors.json"));
    const { code, out } = await run();
    expect(out).toContain("Widget 80.0% (needs 90%)");
    expect(code).toBe(1);
  });

  it.each([
    ["not JSON", "{ Widget: 80"],
    ["a floor that isn't a number", JSON.stringify({ Widget: "eighty" })],
    ["a floor of 90 or more", JSON.stringify({ Widget: 90 })],
    ["not a list of classes", "null"]
  ])("stops on a floors file with %s", async (_, text) => {
    fs.writeFileSync(
      path.join(work, "scripts", "apex-coverage-floors.json"),
      text
    );
    const { code, out } = await run();
    expect(out).toMatch(/apex-coverage-floors\.json/);
    expect(out).not.toContain("Apex tests passed");
    expect(code).toBe(1);
  });

  it.each([
    ["90 or more", 90],
    ["not a whole number (Widget's 80% would clear it)", 79.5]
  ])(
    "refuses a floor that is %s, as the floors guard does",
    async (_, floor) => {
      writeFloors({ Widget: floor });
      const { code, out } = await run();
      expect(out).toContain(
        `needs a whole number from 0 to 89 for each class: Widget`
      );
      expect(out).not.toContain("Apex tests passed");
      expect(code).toBe(1);
    }
  );

  it("a class no test ran fails its own check at 0%", async () => {
    fs.writeFileSync(
      path.join(work, "force-app", "main", "default", "classes", "Unrun.cls"),
      "public class Unrun {\n  public void a() {\n    b();\n  }\n}\n"
    );
    const { code, out } = await run();
    expect(out).toContain("Unrun 0.0% (needs 90%)");
    expect(code).toBe(1);
  });

  it("--class-names does not check any class's floor", async () => {
    writeFloors({});
    const { code } = await run({}, ["--class-names", "BetaTest"]);
    expect(code).toBe(0);
  });

  it("stops with a clear message when there is no login", async () => {
    seal.expect(
      "sf",
      '#!/bin/sh\necho \'{"message":"No authorization found"}\'; exit 1\n'
    );
    const { code, out } = await run();
    expect(code).toBe(1);
    expect(out).toContain("Could not reach the test org");
  });
});
