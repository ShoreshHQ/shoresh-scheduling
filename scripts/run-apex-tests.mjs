#!/usr/bin/env node
/**
 * Runs every Apex test class in force-app through the org's own queue, which runs about ten side by
 * side (2027-01-01: 261 classes in 8 minutes; one at a time they took 62), then prints one line per
 * class (with its seconds), a summary, and the code coverage of the classes and triggers in
 * force-app, read from the org's running totals after the last class. A class with a failed test is
 * run once more, alone, since two classes at once can meet each other's locked rows, unless more than
 * 10 failed; that result counts, and the summary names it. A queue where nothing finishes for 5
 * minutes is stopped, and the run fails.
 * Queued classes count against the org's daily allowance, read first (6,060 on 2027-01-01). With too
 * little left, or for one class, each runs directly (synchronously), one at a time: the org refuses a
 * second direct run beside the first.
 * Running every class, it first clears the coverage totals (ApexCodeCoverageAggregate), so lines only an
 * earlier run covered don't count: the figure is this run's, as a package version build would
 * measure it. Run by hand (outside CI), it first checks with `gh` that no CI job is using the test
 * org, and stops if one is or if it can't tell: the two runs would wipe each other's totals.
 * It starts the Salesforce CLI twice, to read its login (twice more if the session expires
 * mid-run), and asks the org itself for the rest: the CLI took longer to gather a queued run's results
 * than the org took to run it. See docs/ci-setup.md.
 *
 * Usage: node scripts/run-apex-tests.mjs [--target-org <alias>] [--class-names <A,B,...>]
 * --class-names runs only those classes (a pull request's pick, scripts/ci-apex-tests.js); then
 * coverage is shown but not required, since the classes not run count as 0%.
 * Exits 1 if no test class is found, any class fails, cannot run, or takes longer than 5
 * minutes, or (running every class) coverage is below 75% in all or below 90% in any one class
 * (a class pinned lower in scripts/apex-coverage-floors.json: below its floor). Every class's
 * coverage is printed, lowest first. While the shared org is busy (another run or deploy) or
 * Salesforce answers with its maintenance page, it waits and tries again, for up to 3 minutes; then
 * the whole run stops, since it can no longer pass (2027-01-01: one went on for 50 minutes more).
 * A class whose request got no answer (a dropped connection) is run again after the others, up to
 * twice, with a pause before each round; only then has it not run. With more than 5 such classes
 * none is run again. A query with no answer is asked
 * again the same way. Anything the org did answer is never run again for this, and nor is a class
 * that ran past the 5 minutes.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ciApexTests from "./ci-apex-tests.js";
import ciBusy from "./ci-busy.js";
import floorsGuard from "./apex-coverage-floors-guard.js";

const { hasTestMethods } = ciApexTests;

const MIN_COVERAGE = 75;
const MIN_CLASS_COVERAGE = 90;
// Classes under 90% when the per-class check came in, each pinned at its coverage then (rounded
// down). A floor may only go up: raise it as tests are added (the run names the ones that can
// be), and take the class out once it reaches 90%. Lowering one is a change reviewers see.
const FLOORS_FILE = "scripts/apex-coverage-floors.json";
// Node's fetch gives up by itself after 300 s without the answer's headers or more of its body, so
// a longer limit here would never be reached.
const CLASS_TIMEOUT_MS = 5 * 60 * 1000;
const FETCH_TIMEOUTS = ["UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"];
const CLI_TIMEOUT_MS = 2 * 60 * 1000;
const args = process.argv.slice(2);
const orgIndex = args.indexOf("--target-org");
const orgArgs = orgIndex >= 0 ? ["--target-org", args[orgIndex + 1]] : [];
const namesIndex = args.indexOf("--class-names");
const only =
  namesIndex >= 0 ? args[namesIndex + 1].split(",").filter(Boolean) : null;

/** Every file under a folder with one of the extensions. */
function files(dir, extensions) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return files(path, extensions);
    }
    return extensions.some((ext) => name.endsWith(ext)) ? [path] : [];
  });
}

const baseName = (file) =>
  file
    .split("/")
    .pop()
    .replace(/\.(cls|trigger)$/, "");

/** Apex source without comments, so a commented-out @IsTest does not count. */
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/.*$/gm, " ");
}

function testClasses() {
  return files("force-app", [".cls"])
    .filter((file) => hasTestMethods(readFileSync(file, "utf8")))
    .map(baseName)
    .sort();
}

/** Repository classes and triggers whose coverage counts (not test classes or test helpers). */
function codeUnderTest() {
  return files("force-app", [".cls", ".trigger"]).filter(
    (file) =>
      !(
        file.endsWith(".cls") &&
        /@IsTest\b/i.test(withoutComments(readFileSync(file, "utf8")))
      )
  );
}

/** Runs the Salesforce CLI and returns its JSON output (or what went wrong). */
function sf(sfArgs) {
  try {
    return JSON.parse(
      execFileSync("sf", [...sfArgs, ...orgArgs, "--json"], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: CLI_TIMEOUT_MS
      })
    );
  } catch (e) {
    if (e.signal) {
      return { message: `took longer than ${CLI_TIMEOUT_MS / 60000} minutes` };
    }
    try {
      return JSON.parse(e.stdout);
    } catch {
      return { message: (e.stderr || e.message || "").trim() };
    }
  }
}

/**
 * A session with the org, from the CLI's own login (two CLI starts for the whole run; starting
 * the CLI for every class cost seconds each). The token is held in memory only, never printed.
 */
const session = {};
function connect() {
  const org = sf(["org", "display"]).result || {};
  const token = sf(["org", "auth", "show-access-token"]);
  const accessToken = token.result && token.result.accessToken;
  if (!org.instanceUrl || !accessToken) {
    console.log(`Could not reach the test org: ${token.message || "no login"}`);
    process.exit(1);
  }
  session.instanceUrl = org.instanceUrl;
  session.accessToken = accessToken;
  session.apiVersion =
    org.apiVersion ||
    JSON.parse(readFileSync("sfdx-project.json", "utf8")).sourceApiVersion;
}

const NO_ANSWER_RETRIES = 2;
// More unanswered classes than this and the network or the org is down, not one connection: running
// them all again (261 of them, twice) would outlast CI's job and lose the log's summary.
const MOST_RUN_AGAIN = 5;

/**
 * Calls the org, asking again after a pause when a query got no answer (a query changes nothing,
 * and one dropped connection at the end lost the whole run's coverage). A test run that got no
 * answer comes back as it is, marked noAnswer: the org may still be running it.
 */
async function tooling(path, init = {}, retried = false, api = "tooling") {
  let out = await ask(path, init, retried, api);
  for (
    let attempt = 1;
    attempt <= NO_ANSWER_RETRIES && out.noAnswer && !init.method;
    attempt++
  ) {
    console.log(
      `      (no answer: ${out.body.message}; asking again in ${BUSY_WAIT_MS / 1000} seconds)`
    );
    await pause(BUSY_WAIT_MS);
    out = await ask(path, init, retried, api);
  }
  return out;
}

/**
 * Calls the org's Tooling API (or, with api "data", its REST API). Returns { ok, body } (body
 * parsed from JSON when it is JSON). Logs in again once if the session has expired.
 */
async function ask(path, init = {}, retried = false, api = "tooling") {
  const url = `${session.instanceUrl}/services/data/v${session.apiVersion}/${api === "tooling" ? "tooling/" : ""}${path}`;
  let response;
  let text;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json"
      },
      signal: AbortSignal.timeout(CLASS_TIMEOUT_MS)
    });
    text = await response.text();
  } catch (e) {
    const timedOut =
      e.name === "TimeoutError" || FETCH_TIMEOUTS.includes(e.cause?.code);
    return {
      ok: false,
      // A test run is repeated only when nothing came back at all: an answer cut off part way
      // means it ran, and may have reported a failure. A query (no method) changes nothing.
      noAnswer: !timedOut && (!response || !init.method),
      body: {
        message: timedOut
          ? `took longer than ${CLASS_TIMEOUT_MS / 60000} minutes`
          : response
            ? `the answer was cut off (${e.message})`
            : e.message
      }
    };
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { message: text.trim() };
  }
  if (response.status === 401 && !retried) {
    connect();
    return ask(path, init, true, api);
  }
  if (!response.ok) {
    // Errors come back as [{ errorCode, message }].
    const error = Array.isArray(body) ? body[0] || {} : body;
    body = {
      name: error.errorCode || `HTTP ${response.status}`,
      message: `${error.errorCode ? `${error.errorCode}: ` : ""}${error.message || text.trim()}`
    };
  }
  return { ok: response.ok, body };
}

const BUSY_RETRIES = 6;
const BUSY_WAIT_MS = Number(process.env.WAIT_BUSY_MS) || 30 * 1000; // tests shorten it

/**
 * The org is busy with another test run or deploy (shared org), or Salesforce answered with its
 * maintenance page instead of a result (one lost class failed an hour's run, 2026-12-26). Neither
 * says anything about the class: worth waiting for.
 */
function orgBusy(out) {
  const said = `${out.body.name || ""} ${out.body.message || ""}`;
  return (
    (!out.ok &&
      /ORG_ADMIN_LOCKED|admin operation already in progress/i.test(said)) ||
    /^\s*(HTTP \d+\s+)?<html[\s\S]*down for maintenance/i.test(said)
  );
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The org's namespace ("HereComesThe" when the test org was made with the package's, "" without
 * one), read before any class runs. Not guessed: unread, the run stops.
 */
async function readNamespace() {
  const out = await tooling(
    `query/?q=${encodeURIComponent("SELECT NamespacePrefix FROM Organization")}`,
    {},
    false,
    "data"
  );
  const records =
    out.ok && Array.isArray(out.body.records) ? out.body.records : null;
  if (!records || records.length !== 1) {
    console.log(
      `Could not read the test org's namespace: ${out.body.message || "no answer"}`
    );
    process.exit(1);
  }
  session.namespace = records[0].NamespacePrefix || "";
}

/** Asks for a test run, waiting (up to 3 minutes) while the shared org is busy. */
async function whenFree(what, start) {
  let out = await start();
  for (let attempt = 1; attempt <= BUSY_RETRIES && orgBusy(out); attempt++) {
    console.log(
      `      (test org busy or down for maintenance; trying ${what} again in ${BUSY_WAIT_MS / 1000} seconds)`
    );
    await pause(BUSY_WAIT_MS);
    out = await start();
  }
  return out;
}

/** Runs one class directly. `stillBusy`: the org never got free, so no other class would run. */
async function runClass(name) {
  const out = await whenFree(name, () => runOnce(name));
  return { ...summarize(out), stillBusy: orgBusy(out) };
}

// In an org made with the package's namespace, its classes are named with it
// (HereComesThe.AlphaTest), as the CLI names them.
const named = (name) =>
  session.namespace ? `${session.namespace}.${name}` : name;

/**
 * One class, run directly (synchronously), as `sf apex run test --synchronous --class-names
 * <name> --code-coverage` does it. Direct runs don't count against the queued-run allowance.
 */
function runOnce(name) {
  return tooling("runTestsSynchronous/", {
    method: "POST",
    body: JSON.stringify({
      tests: [{ className: named(name) }],
      testLevel: "RunSpecifiedTests",
      skipCodeCoverage: false
    })
  });
}

const POLL_MS = Math.min(10 * 1000, BUSY_WAIT_MS);
const STALL_MS = 10 * BUSY_WAIT_MS; // 5 minutes
const UNFINISHED = "('Holding','Queued','Preparing','Processing')";

/** How many more test classes the org lets us queue today; 0 when it doesn't say. */
async function queueRoom() {
  const out = await tooling("limits", {}, false, "data");
  return (out.ok && out.body.DailyAsyncApexTests?.Remaining) || 0;
}

/** The org's newest queued run, or the newest still going. Undefined when there is none. */
async function newestRun(where = "") {
  const [item] = await queryAll(
    `SELECT ParentJobId FROM ApexTestQueueItem ${where} ORDER BY CreatedDate DESC LIMIT 1`,
    "Could not read the test org's queue"
  );
  return item && item.ParentJobId;
}

/**
 * Waits for a queued run a stopped CI job left behind (CI takes turns, so nobody else's can be there),
 * and stops it when it is stuck. Before the coverage totals are cleared: what it still covers would
 * count as this run's.
 */
async function waitForLeftover() {
  const going = () => newestRun(`WHERE Status IN ${UNFINISHED}`);
  for (let job = await going(); job; job = await going()) {
    console.log(
      "Another queued run is still going in the org; waiting for it."
    );
    // Once stopped, it gets as long again to leave the queue.
    const gone =
      (await queueEnds(job)) ||
      ((await stopQueue(job)) && (await queueEnds(job)));
    if (!gone) {
      console.log("It is stuck and could not be stopped, so nothing was run.");
      process.exit(1);
    }
  }
}

/** Waits until a queued run ends, or nothing in it has finished for 5 minutes. Returns whether it ended. */
async function queueEnds(job) {
  let last = null;
  let since = Date.now();
  for (let asked = 0; ; asked++) {
    const items = await queryAll(
      `SELECT Status FROM ApexTestQueueItem WHERE ParentJobId = '${job}'`,
      "Could not read the test org's queue"
    );
    const left = items.filter((i) => UNFINISHED.includes(`'${i.Status}'`));
    if (items.length > 0 && left.length === 0) {
      return true;
    }
    if (left.length !== last) {
      last = left.length;
      since = Date.now();
    } else if (Date.now() - since > STALL_MS) {
      return false;
    }
    if (asked % 6 === 0) {
      console.log(
        `      ${items.length - left.length} of ${items.length} classes finished`
      );
    }
    await pause(POLL_MS);
  }
}

/** Takes what hasn't finished out of the org's queue. Returns whether the org did it. */
async function stopQueue(job) {
  const items = await queryAll(
    `SELECT Id FROM ApexTestQueueItem WHERE ParentJobId = '${job}' AND Status IN ${UNFINISHED}`,
    "Could not read the test org's queue"
  );
  let stopped = true;
  for (let i = 0; i < items.length; i += 200) {
    const out = await tooling(
      "composite/sobjects",
      {
        method: "PATCH",
        body: JSON.stringify({
          allOrNone: false,
          records: items.slice(i, i + 200).map((item) => ({
            attributes: { type: "ApexTestQueueItem" },
            id: item.Id,
            Status: "Aborted"
          }))
        })
      },
      false,
      "data"
    );
    stopped &&=
      out.ok && Array.isArray(out.body) && out.body.every((o) => o.success);
  }
  return stopped;
}

/** Runs the classes through the org's queue. Class name -> what runOnce would have answered. */
async function runQueued(names) {
  const all = (message) =>
    new Map(names.map((name) => [name, { ok: false, body: { message } }]));
  const before = await newestRun();
  const out = await whenFree("the queue", async () => {
    const asked = await tooling("runTestsAsynchronous/", {
      method: "POST",
      body: JSON.stringify({
        tests: names.map((name) => ({ className: named(name) })),
        testLevel: "RunSpecifiedTests",
        skipCodeCoverage: false
      })
    });
    if (!asked.noAnswer) return asked;
    // It may have started all the same.
    await pause(BUSY_WAIT_MS);
    const newest = await newestRun();
    const started = newest !== before && newest;
    return started ? { ok: true, body: started } : asked;
  });
  if (!out.ok || typeof out.body !== "string") {
    return all(out.body.message || "the org gave no run");
  }
  const job = out.body;
  const ended = await queueEnds(job);
  if (!ended) {
    const stopped = await stopQueue(job);
    console.log(
      `\nNothing finished for ${STALL_MS / 60000} minutes, so the run ${stopped ? "was stopped" : "ends here (the org didn't stop all of it)"}.`
    );
  }
  const items = await queryAll(
    `SELECT ApexClassId, ApexClass.Name, Status, ExtendedStatus FROM ApexTestQueueItem WHERE ParentJobId = '${job}'`,
    "Could not read the run's classes"
  );
  const results = await queryAll(
    `SELECT ApexClassId, MethodName, Outcome, Message, RunTime, IsTestSetup FROM ApexTestResult WHERE AsyncApexJobId = '${job}'`,
    "Could not read the run's results"
  );
  const outs = all("the org didn't run it");
  for (const item of items) {
    const own = results.filter((t) => t.ApexClassId === item.ApexClassId);
    const tests = own.filter((t) => !t.IsTestSetup);
    const failures = own
      .filter((t) => t.Outcome !== "Pass")
      .map((t) => ({
        id: t.ApexClassId,
        methodName: t.MethodName,
        message: t.Message || t.Outcome
      }));
    // "(5/5)": how many of its tests passed. One whose result is missing is not a pass.
    const said = /\((\d+)\/(\d+)\)/.exec(item.ExtendedStatus || "");
    const whole =
      item.Status === "Completed" && said && Number(said[2]) === tests.length;
    outs.set(item.ApexClass.Name, {
      seconds: own.reduce((sum, t) => sum + (t.RunTime || 0), 0) / 1000,
      ok: whole || failures.length > 0,
      body:
        whole || failures.length > 0
          ? {
              numTestsRun: tests.length,
              numFailures: failures.length,
              successes: tests
                .filter((t) => t.Outcome === "Pass")
                .map((t) => ({ id: t.ApexClassId })),
              failures
            }
          : {
              message: `${item.Status}${item.ExtendedStatus ? ` ${item.ExtendedStatus}` : ""}, ${tests.length} results`
            }
    });
  }
  return outs;
}

const REPO = "ShoreshHQ/shoresh-scheduling";
const ORG_JOB = "Scratch org deploy and Apex tests";

/**
 * Run by hand (not inside CI), stops before touching the org while a CI job is using it or waiting
 * for it, or when that can't be checked: a run here would wipe CI's coverage totals mid-run, and
 * CI's would wipe this one's (CLAUDE.md, "Don't use shoresh-test while a CI run is using it"). The
 * same check as the session guard (dotfiles claude/hooks/guard.py, ci_using_test_org). CI's own
 * runs take turns through the workflow's queue instead.
 */
function refuseWhileCiUsesTheOrg() {
  if (process.env.GITHUB_ACTIONS === "true") {
    return;
  }
  let busy = false;
  try {
    const ci = ciBusy.ciUsingTheOrg();
    busy = ci.busy;
    ci.ignored.forEach((line) => console.log(line));
  } catch (e) {
    console.log(
      `Couldn't check whether CI is using the test org (${(String(e.stderr || "").trim() || e.message || "").split("\n")[0]}), so nothing was run. Check \`gh run list --repo ${REPO}\` by hand, or push and let CI run the tests.`
    );
    process.exit(1);
  }
  if (busy) {
    console.log(
      `A CI "${ORG_JOB}" job is using the test org, so nothing was run: running here would wipe its coverage totals. Run this again once it has finished.`
    );
    process.exit(1);
  }
}

/**
 * Clears the org's running coverage totals (ApexCodeCoverageAggregate) before a run of every
 * class: without it, lines covered by an earlier run in this shared org (a test since changed or
 * deleted, a session's run) still counted. Stops the run if they can't be cleared, rather than
 * report a figure that may read high.
 */
async function clearCoverageTotals() {
  const rows = await queryAll(
    "SELECT Id FROM ApexCodeCoverageAggregate",
    "Could not clear the test org's old coverage totals"
  );
  const ids = rows.map((r) => r.Id).filter(Boolean);
  for (let i = 0; i < ids.length; i += 10) {
    const outs = await Promise.all(
      ids.slice(i, i + 10).map((id) =>
        tooling(`sobjects/ApexCodeCoverageAggregate/${id}`, {
          method: "DELETE"
        })
      )
    );
    const failed = outs.find((out) => !out.ok);
    if (failed) {
      console.log(
        `Could not clear the test org's old coverage totals: ${failed.body.message}`
      );
      process.exit(1);
    }
  }
  console.log(`Cleared the test org's old coverage totals (${ids.length}).\n`);
}

// The test classes that ran (their ids), for reading coverage at the end.
const testClassIds = new Set();

function summarize(out) {
  const result = out.body;
  if (!out.ok || typeof result.numTestsRun !== "number") {
    return {
      ok: false,
      noAnswer: out.noAnswer,
      ran: 0,
      failed: 0,
      line: `could not run: ${result.message || "no result"}`,
      failures: []
    };
  }
  if (result.numTestsRun === 0 && !(result.failures || []).length) {
    // A class the org found no tests in (renamed, say) is not a pass. When the org reported
    // failures instead (a class that did not compile), those say why and are shown below.
    return {
      ok: false,
      ran: 0,
      failed: 0,
      line: "no tests ran",
      failures: []
    };
  }
  [...(result.successes || []), ...(result.failures || [])].forEach(
    (t) => t.id && testClassIds.add(t.id)
  );
  const failed = (result.failures || []).length;
  const failures = (result.failures || []).map(
    (t) => `      ${t.methodName}: ${(t.message || "").split("\n")[0]}`
  );
  return {
    ok: failed === 0 && Number(result.numFailures || 0) === 0,
    ran: result.numTestsRun,
    failed,
    line: `${result.numTestsRun} tests, ${failed} failed`,
    failures
  };
}

/** Every record a Tooling API query returns, following its pages. */
async function queryAll(soql, failed) {
  const records = [];
  let next = `query/?q=${encodeURIComponent(soql)}`;
  while (next) {
    const out = await tooling(next);
    if (!out.ok) {
      if (failed) {
        console.log(`${failed}: ${out.body.message}`);
      } else {
        console.log(
          `Could not read coverage: ${out.body.message}
(A deploy to the test org while this run was going can cause this; run it again.)`
        );
        printFailed([`coverage could not be read: ${out.body.message}`]);
      }
      process.exit(1);
    }
    records.push(...(out.body.records || []));
    next = out.body.done
      ? null
      : out.body.nextRecordsUrl.replace(/^.*\/tooling\//, "");
  }
  return records;
}

/**
 * Class or trigger name -> line number -> covered (true) or not, read once after every class
 * has run, as the CLI read it after each class: the org's running totals
 * (ApexCodeCoverageAggregate) for the classes and triggers this run's tests touched, so a class
 * only an old or deleted test covered still counts as not run.
 */
async function readCoverage(testClassIds) {
  const touched = new Set();
  const ids = [...testClassIds];
  for (let i = 0; i < ids.length; i += 50) {
    const list = ids
      .slice(i, i + 50)
      .map((id) => `'${id}'`)
      .join(",");
    (
      await queryAll(
        `SELECT ApexClassOrTriggerId FROM ApexCodeCoverage WHERE ApexTestClassId IN (${list})`
      )
    ).forEach((record) => touched.add(record.ApexClassOrTriggerId));
  }
  const lines = new Map();
  (
    await queryAll(
      "SELECT ApexClassOrTriggerId, ApexClassOrTrigger.Name, Coverage FROM ApexCodeCoverageAggregate"
    )
  ).forEach((record) => {
    const name = record.ApexClassOrTrigger && record.ApexClassOrTrigger.Name;
    const seen = new Map();
    ((record.Coverage && record.Coverage.coveredLines) || []).forEach((line) =>
      seen.set(String(line), true)
    );
    ((record.Coverage && record.Coverage.uncoveredLines) || []).forEach(
      (line) => seen.set(String(line), seen.get(String(line)) === true)
    );
    // With no per-test rows (the org stores only aggregate coverage) take every aggregate row,
    // as the CLI does. A class the org counts no lines in (only fields, as IncomingResult) has
    // nothing to run, so it is kept even when no test touched it.
    if (
      !name ||
      (touched.size > 0 &&
        !touched.has(record.ApexClassOrTriggerId) &&
        seen.size > 0)
    ) {
      return;
    }
    lines.set(name, seen);
  });
  return lines;
}

/**
 * Statements inside a method, constructor or block: each ";" at least two braces deep in a class
 * (a class's own field declarations sit one deep and run nothing), or inside a trigger's body.
 * Comments and string literals are left out, so a brace in a string doesn't count.
 */
function blockStatements(source, isTrigger) {
  // Strings and comments in one pass, whichever starts first: a "//" inside a string is text.
  const code = source.replace(
    /'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/.*$/gm,
    (m) => (m[0] === "'" ? "''" : " ")
  );
  const inside = isTrigger ? 1 : 2;
  let depth = 0;
  let count = 0;
  for (const ch of code) {
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    else if (ch === ";" && depth >= inside) count += 1;
  }
  return count;
}

/**
 * Code (strings already blanked) with each annotation taken out: `@Name` and its arguments in
 * balanced brackets, over several lines too, so `@InvocableVariable(label='' required=true)` isn't
 * read as a field given a value.
 */
function withoutAnnotations(code) {
  let out = "";
  for (let i = 0; i < code.length; i++) {
    const name = code[i] === "@" ? /^@\w+\s*/.exec(code.slice(i)) : null;
    if (!name) {
      out += code[i];
      continue;
    }
    let j = i + name[0].length;
    if (code[j] === "(") {
      let depth = 0;
      for (; j < code.length; j++) {
        if (code[j] === "(") depth++;
        else if (code[j] === ")" && --depth === 0) {
          j++;
          break;
        }
      }
    }
    out += " ";
    i = j - 1;
  }
  return out;
}

/**
 * Class-level fields given a value (`global Boolean sent = false;`, `static final Map<..> M = new
 * Map<..>{ ... };`), which Salesforce counts as executable lines. Reads the class body one brace
 * deep, every nested block (a method's body, a property's accessors, an initialiser's braces)
 * collapsed to `{}`.
 */
function initialisedFields(source) {
  const code = withoutAnnotations(
    source.replace(/'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/.*$/gm, (m) =>
      m[0] === "'" ? "''" : " "
    )
  );
  let depth = 0;
  let body = "";
  for (const ch of code) {
    if (ch === "{") {
      if (depth === 1) body += "{";
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 1) body += "}";
    } else if (depth === 1) {
      body += ch;
    }
  }
  return body.split(/;|\{\}/).filter((part) => /[^=!<>]=(?![=>])/.test(part))
    .length;
}

/**
 * Coverage of the repository's classes and triggers from these runs. One no run touched counts
 * as 0%, with its statements (lines ending in ";") as an estimate of its lines. One with no
 * statement inside a method or block (only fields, as IncomingResult) has nothing to run and
 * counts nothing, when the org counts no lines in it or, with no row, when no class-level field
 * is given a value.
 */
function coverage(lines) {
  let covered = 0;
  let total = 0;
  const untouched = [];
  const classes = [];
  codeUnderTest().forEach((file) => {
    const seen = lines.get(baseName(file));
    const source = readFileSync(file, "utf8");
    const isTrigger = file.endsWith(".trigger");
    const blocks = blockStatements(source, isTrigger);
    // The org kept a row but counts no lines in it, and nothing sits inside a method or block
    // (only fields, as IncomingResult): nothing to run.
    if (seen && seen.size === 0 && blocks === 0) {
      return;
    }
    // No row at all (cleared totals keep none for a class no test touched): nothing to run only
    // if there is also no field given a value at class level, which Salesforce counts as a line
    // (`global Boolean sent = false;`, a constant map).
    if (
      !seen &&
      blocks === 0 &&
      (isTrigger || initialisedFields(source) === 0)
    ) {
      return;
    }
    if (seen && seen.size > 0) {
      let hits = 0;
      seen.forEach((hit) => {
        hits += hit ? 1 : 0;
      });
      covered += hits;
      total += seen.size;
      classes.push({
        name: baseName(file),
        percent: (100 * hits) / seen.size
      });
      return;
    }
    const statements = withoutComments(source)
      .split("\n")
      .filter((line) => line.trim().endsWith(";")).length;
    if (statements > 0) {
      untouched.push(baseName(file));
      total += statements;
      classes.push({ name: baseName(file), percent: 0 });
    }
  });
  return {
    percent: total === 0 ? 100 : (100 * covered) / total,
    untouched,
    classes
  };
}

/**
 * Class name -> its pinned floor (%), from FLOORS_FILE; none when there is no file. Stops the run
 * on a file that isn't { "Class": a whole number from 0 to 89 }, so a typo can't switch a class's
 * check off. The floors guard (scripts/apex-coverage-floors-guard.js) holds that rule, so CI's quick
 * check refuses the same values before any org run.
 */
function floors() {
  let pinned;
  try {
    pinned = JSON.parse(readFileSync(FLOORS_FILE, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") {
      return {};
    }
    console.log(`Could not read ${FLOORS_FILE}: ${e.message}`);
    process.exit(1);
  }
  const wrong =
    pinned === null || typeof pinned !== "object" || Array.isArray(pinned)
      ? ["(not a list of classes)"]
      : Object.keys(pinned).filter(
          (name) => !floorsGuard.goodFloor(pinned[name], MIN_CLASS_COVERAGE)
        );
  if (wrong.length > 0) {
    console.log(
      `${FLOORS_FILE} needs a whole number from 0 to ${MIN_CLASS_COVERAGE - 1} for each class: ${wrong.join(", ")}`
    );
    process.exit(1);
  }
  return pinned;
}

/** A percentage to one decimal, rounded down, so 89.96% doesn't show as 90.0%. */
const shown = (percent) => (Math.floor(percent * 10) / 10).toFixed(1);

const everyClass = testClasses();
const unknown = (only || []).filter((name) => !everyClass.includes(name));
if (unknown.length > 0) {
  console.log(
    `Not a test class here, so nothing was run: ${unknown.join(", ")}`
  );
  process.exit(1);
}
const classes = only
  ? everyClass.filter((name) => only.includes(name))
  : everyClass;
if (classes.length === 0) {
  const anyApex = files("force-app", [".cls"]).length > 0;
  console.log(anyApex ? "No Apex test classes found." : "No Apex yet.");
  process.exit(anyApex ? 1 : 0);
}
refuseWhileCiUsesTheOrg();
connect();
await readNamespace();
await waitForLeftover();
if (!only) {
  await clearCoverageTotals();
}
const room = classes.length > 1 ? await queueRoom() : 0;
const queued = room >= classes.length;
console.log(
  `Running ${classes.length} Apex test classes, ${queued ? "side by side in the org's queue" : `one at a time${classes.length > 1 ? ` (the org says ${room} more can be queued today)` : ""}`}:\n`
);
let ran = 0;
let failedTests = 0;
let failedClasses = 0;
// Why classes didn't pass, for the run's last lines.
const reasons = { failed: [], noAnswer: [], notRun: [] };

/** Prints a class's result line and adds it to the totals: once for each class. */
function record(name, r, seconds, note = "") {
  console.log(
    `${r.ok ? "PASS" : "FAIL"}  ${name.padEnd(36)} ${r.line.padEnd(22)} ${seconds.padStart(6)} s${note}`
  );
  r.failures.forEach((f) => console.log(f));
  ran += r.ran;
  failedTests += r.failed;
  failedClasses += r.ok ? 0 : 1;
  if (!r.ok) {
    const why =
      r.ran || r.failed ? "failed" : r.noAnswer ? "noAnswer" : "notRun";
    reasons[why].push(name);
  }
}

/**
 * The last lines of a failed run: every reason, one short line each, after everything else, so
 * none is missed (2026-12-31: a floor, far above the end, was missed and cost a 70-minute rerun).
 */
function printFailed(others) {
  const line = (names, said) =>
    names.length === 0
      ? []
      : [
          `${names.length} ${names.length === 1 ? "class" : "classes"} ${said}: ${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}`
        ];
  console.log("\nApex tests FAILED:");
  [
    ...line(reasons.failed, "with failed tests"),
    ...line(reasons.noAnswer, "got no answer"),
    ...line(reasons.notRun, "could not run"),
    ...others
  ].forEach((reason) => console.log(`- ${reason}`));
}

// Requests in a row that got no answer. The org may still be running such a class, and a test
// run beside it could meet its locked rows and fail. So the first of a row is followed by a pause
// (only the first: a lost network mustn't pause for every class), and the unanswered classes run
// again only after all the others, after another pause.
let inARow = 0;

async function timed(name) {
  if (inARow === 1) {
    await pause(BUSY_WAIT_MS);
  }
  const started = Date.now();
  const r = await runClass(name);
  inARow = r.noAnswer ? inARow + 1 : 0;
  return { r, seconds: ((Date.now() - started) / 1000).toFixed(1) };
}

// Classes with a failed test beside others. More than these and it is the change, not the company.
const MOST_ALONE = 10;
let direct = classes;
const passedAlone = [];
if (queued) {
  const outs = await runQueued(classes);
  const done = classes.map((name) => {
    const out = outs.get(name);
    return { name, r: summarize(out), seconds: (out.seconds || 0).toFixed(1) };
  });
  const failed = done.filter((d) => d.r.failures.length > 0);
  const again = failed.length > MOST_ALONE ? [] : failed;
  done
    .filter((d) => !again.includes(d))
    .forEach((d) => record(d.name, d.r, d.seconds));
  again.forEach(({ name, r, seconds }) => {
    console.log(
      `ALONE ${name.padEnd(36)} ${r.line.padEnd(22)} ${seconds.padStart(6)} s, beside others: to be run again alone`
    );
    r.failures.forEach((f) => console.log(f));
  });
  direct = again.map((d) => d.name);
}

/** The org stayed busy: no other class would run, and the run can't pass any more. */
function stopHere(rest) {
  console.log(
    `\nThe test org never got free, so the run stops here, ${rest.length} classes not run.`
  );
  reasons.notRun.push(...rest);
  failedClasses += rest.length;
}

let unanswered = [];
for (const [i, name] of direct.entries()) {
  const { r, seconds } = await timed(name);
  if (queued && r.ok) passedAlone.push(name);
  if (r.stillBusy) {
    record(name, r, seconds);
    stopHere([...unanswered.map((u) => u.name), ...direct.slice(i + 1)]);
    unanswered = [];
    break;
  }
  if (r.noAnswer) {
    console.log(`WAIT  ${name.padEnd(36)} no answer after ${seconds} s`);
    unanswered.push({ name, r, seconds });
  } else {
    record(name, r, seconds);
  }
}
if (unanswered.length > MOST_RUN_AGAIN) {
  console.log(
    `\n${unanswered.length} classes got no answer, more than ${MOST_RUN_AGAIN}, so none is run again: too many got no answer to try them again.`
  );
  unanswered.forEach(({ name, r, seconds }) => record(name, r, seconds));
  unanswered = [];
}
unanswered = unanswered.map((u) => u.name);
const ranAgain = [...unanswered];
for (let round = 1; unanswered.length > 0; round++) {
  await pause(BUSY_WAIT_MS);
  inARow = 0;
  const still = [];
  for (const [i, name] of unanswered.entries()) {
    const { r, seconds } = await timed(name);
    if (queued && r.ok) passedAlone.push(name);
    if (r.stillBusy) {
      record(name, r, seconds);
      stopHere([...still, ...unanswered.slice(i + 1)]);
      still.length = 0;
      break;
    }
    if (r.noAnswer && round < NO_ANSWER_RETRIES) {
      console.log(
        `WAIT  ${name.padEnd(36)} no answer again after ${seconds} s`
      );
      still.push(name);
    } else {
      record(name, r, seconds, " (ran again after no answer)");
    }
  }
  unanswered = still;
}

const {
  percent,
  untouched,
  classes: perClass
} = coverage(await readCoverage(testClassIds));
const pinned = only ? {} : floors();
const floorOf = (name) => pinned[name] ?? MIN_CLASS_COVERAGE;
console.log("\nCoverage of each class and trigger, lowest first:");
perClass
  .sort((a, b) => a.percent - b.percent || a.name.localeCompare(b.name))
  .forEach((c) =>
    console.log(
      `  ${shown(c.percent).padStart(5)}%  ${c.name}` +
        (pinned[c.name] === undefined ? "" : ` (pinned at ${pinned[c.name]}%)`)
    )
  );
const underFloor = only
  ? []
  : perClass.filter((c) => c.percent < floorOf(c.name));
console.log(
  `\nSummary: ${classes.length - failedClasses}/${classes.length} classes passed, ` +
    `${ran} tests ran, ${failedTests} failed.`
);
if (passedAlone.length > 0) {
  console.log(`Failed beside others, passed alone: ${passedAlone.join(", ")}.`);
}
if (ranAgain.length > 0) {
  console.log(`Ran again after no answer: ${ranAgain.join(", ")}.`);
}
console.log(
  `Coverage of this repository's Apex: ${percent.toFixed(0)}%` +
    (only ? " (some classes only; not checked)." : ` (needs ${MIN_COVERAGE}%).`)
);
const lowCoverage = !only && (percent < MIN_COVERAGE || underFloor.length > 0);
if (underFloor.length > 0) {
  console.log(
    `Under ${MIN_CLASS_COVERAGE}% (or under its floor in ${FLOORS_FILE}): ` +
      underFloor
        .map(
          (c) => `${c.name} ${shown(c.percent)}% (needs ${floorOf(c.name)}%)`
        )
        .join(", ")
  );
}
const raisable = only
  ? []
  : perClass.filter(
      (c) =>
        pinned[c.name] !== undefined && Math.floor(c.percent) > pinned[c.name]
    );
if (raisable.length > 0) {
  console.log(
    `Above their floor; raise it in ${FLOORS_FILE} (or take out those at ${MIN_CLASS_COVERAGE}%): ` +
      raisable.map((c) => `${c.name} ${Math.floor(c.percent)}%`).join(", ")
  );
}
if (!only && untouched.length > 0) {
  console.log(`Not run by any test (counted as 0%): ${untouched.join(", ")}`);
}
if (lowCoverage) {
  console.log(
    "A deploy to the test org while this run was going can also lower this."
  );
}
if (failedClasses > 0 || lowCoverage) {
  const others = [];
  if (!only && percent < MIN_COVERAGE) {
    others.push(`coverage in all ${shown(percent)}% (needs ${MIN_COVERAGE}%)`);
  }
  if (underFloor.length > 0) {
    others.push(
      `${underFloor.length} ${underFloor.length === 1 ? "file under its" : "files under their"} coverage floor: ` +
        underFloor
          .map(
            (c) => `${c.name} ${shown(c.percent)}% (needs ${floorOf(c.name)}%)`
          )
          .join(", ")
    );
  }
  printFailed(others);
  if (lowCoverage) {
    console.log(
      failedClasses > 0
        ? "This may be low only because a class failed or didn't run."
        : "Running it again won't help, unless something was deployed to the test org during this run."
    );
  }
  process.exit(1);
}
console.log("\nApex tests passed.");
