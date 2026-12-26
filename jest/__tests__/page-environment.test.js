// jest/page-environment.js: every test that fails comparing page elements is reported, and Jest ends.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");
// The run's own limit is under this file's, so a stalled Jest is stopped and the test says so.
const LIMIT = 90000;

/** jest/fixtures/failing/elements.js, which fails on purpose, in a Jest of its own. */
const failOnPurpose = () =>
  spawnSync(
    process.execPath,
    [
      "node_modules/jest/bin/jest.js",
      "--maxWorkers=2",
      "--testMatch=**/jest/fixtures/failing/elements.js",
      "--json"
    ],
    { cwd: ROOT, encoding: "utf8", timeout: LIMIT, killSignal: "SIGKILL" }
  );

it(
  "reports each failed comparison of page elements",
  () => {
    const run = failOnPurpose();
    expect(run.signal).toBeNull();
    const [file] = JSON.parse(run.stdout).testResults;
    expect(file.message).not.toContain("Test suite failed to run");
    const passed = file.assertionResults
      .filter(({ status }) => status === "passed")
      .map(({ title }) => title);
    expect(file.assertionResults).toHaveLength(15);
    expect(passed).toEqual(["passes"]);
    const said = Object.fromEntries(
      file.assertionResults.map((one) => [one.title, one.failureMessages[0]])
    );
    expect(said["focus, toBe"]).toContain('data-id="before"');
    expect(said["focus, toBe"]).toContain('data-id="after"');
    expect(said["words, as Jest says them"]).toContain('Expected: "two"');
  },
  LIMIT + 10000
);
