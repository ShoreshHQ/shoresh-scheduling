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
 * test, or one still to do, hasn't run. A group written in a shared helper, which Node files under the
 * helper, counts for the test file whose tests are in it.
 */
import path from "node:path";

export default async function* report(source) {
  const files = {};
  let inside = null;
  for await (const event of source) {
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    const { name, nesting, details, skip, todo } = event.data;
    let { file } = event.data;
    if (typeof file !== "string") continue;
    const isSuite = details?.type === "suite";
    // A group ends after the tests in it.
    const isTestFile = /\.test\.\w+$/.test(file);
    if (isSuite && inside && !isTestFile) file = inside;
    if (nesting === 0) inside = null;
    else if (isTestFile) inside = file;
    const entry = (files[file] ??= { seconds: 0, tests: 0, failed: 0 });
    if (nesting === 0) entry.seconds += (details?.duration_ms ?? 0) / 1000;
    if (event.type === "test:pass" && path.resolve(name) === file) continue;
    const left = (skip ?? todo ?? false) !== false;
    if (!isSuite && !left) entry.tests += 1;
    if (event.type === "test:fail" && !isSuite) entry.failed += 1;
  }
  yield JSON.stringify({ files });
}
