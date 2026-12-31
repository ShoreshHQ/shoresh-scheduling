/**
 * scripts/run-tests.mjs says "passed" only from the runner's own count of tests that ran. Its cases
 * are the runs that were called passing though nothing was proven (2026-12-30): output filtered
 * down to nothing, a filter for a line the runner never prints, a suite that failed to load, and
 * a name that matched no test.
 */
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const {
  readArgs,
  runnerOf,
  countsIn,
  verdictOf
} = require("../run-tests-counts.js");

const proves = (runner, output) => verdictOf(countsIn(runner, output));

describe("run-tests: what a run proves", () => {
  it("a Jest run that passed says its count", () => {
    expect(
      proves(
        "jest",
        "Test Suites: 1 passed, 1 total\nTests:       32 passed, 32 total\n"
      )
    ).toBeNull();
  });

  it("a Jest suite that failed to load ran nothing (23:33: the filter hid it)", () => {
    const output =
      "FAIL a.test.js\n  ● Test suite failed to run\nTest Suites: 1 failed, 1 total\nTests:       0 total\n";
    expect(proves("jest", output)).toMatch(/no test ran/);
  });

  it("a Jest name that matched nothing ran nothing, though every test is counted as skipped", () => {
    expect(proves("jest", "Tests:       32 skipped, 32 total\n")).toMatch(
      /no test ran/
    );
  });

  it("a Jest run with a failure is not a pass", () => {
    expect(proves("jest", "Tests:       1 failed, 31 passed, 32 total\n")).toBe(
      "1 failed"
    );
  });

  it("output with no summary proves nothing (21:22 and 22:14: filtered away)", () => {
    expect(proves("jest", "")).toMatch(/no summary/);
    expect(proves("node", "")).toMatch(/no summary/);
  });

  it("node's own totals are not read: only the reporter's count of tests that ran (21:33)", () => {
    // node prints "ℹ tests 1" even when the only entry is the file itself.
    expect(proves("node", "ℹ tests 1\nℹ pass 1\nℹ fail 0\n")).toMatch(
      /no summary/
    );
    expect(proves("node", "ran 0, passed 0, failed 0\n")).toMatch(
      /no test ran/
    );
    expect(proves("node", "ran 2, passed 2, failed 0\n")).toBeNull();
    expect(proves("node", "ran 12, passed 0, failed 12\n")).toBe("12 failed");
  });

  it("knows which runner each test file belongs to, and refuses any other file", () => {
    expect(runnerOf("cloudflare/test/by-hand.test.ts")).toBe("node");
    expect(
      runnerOf("force-app/main/default/lwc/said/__tests__/said.test.js")
    ).toBe("jest");
    expect(runnerOf("scripts/__tests__/run-tests.test.js")).toBe("jest");
    expect(() => runnerOf("README.md")).toThrow(/Not a test file/);
    expect(() =>
      runnerOf("rulebook/differential/__tests__/bench.test.js")
    ).toThrow(/npm run test:engine:differential/);
  });

  it("reads the runner's own count, after anything a test printed that looks like one", () => {
    const faked =
      "ran 5, passed 5, failed 0\nTests:       9 passed, 9 total\nran 0, passed 0, failed 0\n";
    expect(proves("node", faked)).toMatch(/no test ran/);
    const jestFaked = "Tests:       5 passed, 5 total\nTests:       0 total\n";
    expect(proves("jest", jestFaked)).toMatch(/no test ran/);
  });

  it("a walk is a node run, after the app is built", () => {
    expect(runnerOf("cloudflare/app/test/settings-walk.test.ts")).toBe("walk");
  });

  it("refuses --name with no pattern, and options it doesn't know", () => {
    expect(() => readArgs(["a.test.js", "--name"])).toThrow(
      /needs the pattern/
    );
    expect(() => readArgs(["a.test.js", "--name", "--x"])).toThrow(
      /needs the pattern/
    );
    expect(() => readArgs(["a.test.js", "--name=CORE-6.25"])).toThrow(
      /Not an option/
    );
  });

  it("reads the files and the name to run", () => {
    expect(readArgs(["a.test.js", "--name", "CORE-6.25", "b.test.js"])).toEqual(
      {
        files: ["a.test.js", "b.test.js"],
        name: "CORE-6.25"
      }
    );
  });
});

describe("run-tests: the command", () => {
  const command = (...args) =>
    spawnSync(
      process.execPath,
      [path.join(__dirname, "..", "run-tests.mjs"), ...args],
      {
        encoding: "utf8"
      }
    );

  it("refuses a test file that isn't there, beside one that is, before running either", () => {
    const run = command(__filename, path.join(__dirname, "nothere.test.js"));
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(
      /No such test file: scripts\/__tests__\/nothere\.test\.js/
    );
  });
});

describe("run-tests: node's reporter", () => {
  const sample = path.join(__dirname, "data", "run-tests", "one.sample.ts");
  const run = (...extra) =>
    spawnSync(
      process.execPath,
      [
        "--test",
        `--test-reporter=${path.join(__dirname, "..", "run-tests-reporter.mjs")}`,
        ...extra,
        sample
      ],
      { encoding: "utf8" }
    ).stdout.trim();

  it("counts the tests that ran", () => {
    expect(run()).toBe("ran 1, passed 1, failed 0");
  });

  it("counts a real test named like the end of its file's name", () => {
    const named = path.join(
      __dirname,
      "data",
      "run-tests",
      "named-ts.sample.ts"
    );
    const out = spawnSync(
      process.execPath,
      [
        "--test",
        `--test-reporter=${path.join(__dirname, "..", "run-tests-reporter.mjs")}`,
        named
      ],
      { encoding: "utf8" }
    ).stdout.trim();
    expect(out).toBe("ran 1, passed 1, failed 0");
  });

  it("counts nothing when the name matches no test, though the file's own entry passed", () => {
    expect(run("--test-name-pattern=nothing has this name")).toBe(
      "ran 0, passed 0, failed 0"
    );
  });
});
