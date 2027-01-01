/**
 * A node:test reporter that writes, for each test file, how long it took and how many tests it ran
 * and failed, as one JSON file (scripts/ci-split.js reads it to prove every file ran, and to
 * balance the parts by time). Used beside the normal reporter:
 *
 *   node --test --test-reporter=spec --test-reporter-destination=stdout \
 *     --test-reporter=./scripts/ci-node-test-reporter.mjs --test-reporter-destination=<file> ...
 *
 * Each event names its file; a file that fails to start counts as one failed test of its own. One
 * that ends well having run no test (Node calls the file itself a test) counts as none, and a skipped
 * test, or one still to do, hasn't run.
 */
import path from "node:path";

export default async function* report(source) {
  const files = {};
  for await (const event of source) {
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    const { file, name, nesting, details, skip, todo } = event.data;
    if (typeof file !== "string") continue;
    const entry = (files[file] ??= { seconds: 0, tests: 0, failed: 0 });
    const isSuite = details?.type === "suite";
    if (nesting === 0) entry.seconds += (details?.duration_ms ?? 0) / 1000;
    if (event.type === "test:pass" && path.resolve(name) === file) continue;
    const left = (skip ?? todo ?? false) !== false;
    if (!isSuite && !left) entry.tests += 1;
    if (event.type === "test:fail" && !isSuite) entry.failed += 1;
  }
  yield JSON.stringify({ files });
}
