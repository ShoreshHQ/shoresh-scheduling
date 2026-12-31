/**
 * What a test run proves, read from its runner's own output (scripts/run-tests.mjs): the counts,
 * and why a run is not a pass. Kept apart so its tests can read it.
 */
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

/** The arguments: test files, and an optional --name pattern for the tests to run. */
function readArgs(argv) {
  const files = [];
  let name = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--name") {
      name = argv[i + 1] ?? "";
      if (!name || name.startsWith("--")) {
        throw new Error(
          '--name needs the pattern after it: --name "CORE-6.25"'
        );
      }
      i += 1;
    } else if (argv[i].startsWith("--")) {
      throw new Error(`Not an option this knows: ${argv[i]}`);
    } else {
      files.push(argv[i]);
    }
  }
  return { files, name };
}

/** Which runner a test file belongs to: "jest", "node", or "walk" (node, after the app is built). */
function runnerOf(file) {
  const rel = path
    .relative(ROOT, path.resolve(ROOT, file))
    .split(path.sep)
    .join("/");
  if (rel.startsWith("rulebook/differential/")) {
    // Left out of Jest's own runs (jest.config.js): they have a command of their own.
    throw new Error(
      `${file} runs with npm run test:engine:differential, not here`
    );
  }
  if (rel.startsWith("cloudflare/app/test/")) return "walk";
  if (rel.startsWith("cloudflare/")) return "node";
  if (/(^|\/)__tests__\//.test(rel) || rel.startsWith("jest/")) return "jest";
  throw new Error(`Not a test file this knows how to run: ${file}`);
}

/** The last line matching: the runner's own summary comes after anything a test printed. */
function lastMatch(output, pattern) {
  const all = [...output.matchAll(new RegExp(pattern.source, "gm"))];
  return all.length ? all[all.length - 1] : null;
}

/**
 * The counts from a runner's output, or null when it printed no summary. Jest: "Tests: 1 failed,
 * 3 passed, 4 total"; node: run-tests-reporter.mjs's "ran 4, passed 3, failed 1".
 */
function countsIn(runner, output) {
  if (runner === "jest") {
    const line = lastMatch(output, /^Tests:\s+(.*)$/);
    if (!line) return null;
    const count = (word) =>
      Number((line[1].match(new RegExp(`(\\d+) ${word}`)) || [0, 0])[1]);
    return {
      line: line[0].trim(),
      total: count("total"),
      passed: count("passed"),
      failed: count("failed")
    };
  }
  // scripts/run-tests-reporter.mjs: only tests that ran, never groups or skipped ones.
  const line = lastMatch(output, /^ran (\d+), passed (\d+), failed (\d+)$/);
  if (!line) return null;
  return {
    line: line[0],
    total: Number(line[1]),
    passed: Number(line[2]),
    failed: Number(line[3])
  };
}

/** What a run proves, from its counts: an empty or failed run is never a pass. */
function verdictOf(counts) {
  if (counts === null)
    return "no summary: the runner printed no count, so nothing is proven";
  // Skipped tests count in the total (a name that matched none skips them all): only a test that
  // ran and passed proves anything.
  if (counts.passed + counts.failed === 0)
    return "no test ran: nothing is proven";
  if (counts.failed > 0) return `${counts.failed} failed`;
  return null;
}

module.exports = { readArgs, runnerOf, countsIn, verdictOf };
