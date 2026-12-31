/**
 * Every test run takes its turn on the Mac (skills/helper-brief/heavy-lock.sh), and every test file
 * has a time limit, loaded into its process before it (package.json, "test"). Node's own
 * `--test-timeout` is for each test: a file that hangs in its clean-up, or that leaves a program or
 * a server running, would go on until the whole job is stopped, unnamed. Ending the process here
 * ends the programs it started too (local/program.ts).
 */
import path from "node:path";
import "../../skills/helper-brief/in-turn.js";

// One clock, GitHub's and ready's, however the file is run; what it starts inherits it.
process.env["TZ"] = "UTC";

/**
 * One GitHub machine can be a fifth slower than the next, so a file that takes over two minutes there
 * is split, not given longer (2026-12-28: walk.test.ts, at 143 to 173, was stopped at 180).
 */
const SECONDS = Number(process.env["TEST_FILE_SECONDS"] ?? 180);

// Each file has a process of its own; the test runner's has no limit.
if (process.env["NODE_TEST_CONTEXT"] !== undefined) {
  setTimeout(() => {
    console.error(
      `${path.basename(process.argv[1] ?? "")} did not end in ${String(SECONDS)} seconds. Something it started is still running, or never answered.`
    );
    process.exit(1);
  }, SECONDS * 1000).unref();
}
