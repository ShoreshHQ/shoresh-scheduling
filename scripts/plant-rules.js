/**
 * What a planted mistake proves (scripts/plant.mjs): its arguments, the file with it in, and the
 * verdict. Kept apart so its tests can read it.
 */

const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

/** The arguments; throws with what is wrong. */
function readPlant(argv) {
  const take = {
    "--in": "file",
    "--old": "old",
    "--new": "new",
    "--expect": "expect",
    "--name": "name"
  };
  const got = { tests: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const key = take[argv[i]];
    if (key) {
      if (i + 1 >= argv.length)
        throw new Error(`${argv[i]} needs a value after it`);
      got[key] = argv[i + 1];
      i += 1;
    } else if (argv[i].startsWith("--")) {
      throw new Error(`Not an option this knows: ${argv[i]}`);
    } else {
      got.tests.push(argv[i]);
    }
  }
  for (const need of ["file", "old", "new", "expect"]) {
    if (got[need] === undefined || got[need] === "") {
      throw new Error(`--${need === "file" ? "in" : need} is needed`);
    }
  }
  if (got.old === got.new)
    throw new Error("--old and --new are the same: that plants nothing");
  if (got.tests.length === 0)
    throw new Error("Name the test files that should catch it");
  return got;
}

/** The file with the mistake in, or why it can't be put in. */
function planted(content, old, replacement) {
  const at = content.indexOf(old);
  if (at < 0) throw new Error("--old isn't in the file");
  if (content.indexOf(old, at + 1) >= 0)
    throw new Error("--old is in the file more than once: give more of it");
  return content.slice(0, at) + replacement + content.slice(at + old.length);
}

/**
 * The verdict, from the clean run and the run with the mistake: null for CAUGHT, otherwise what it
 * was and why. A run is { status, output }; built tells whether a walk's app changed (null: no walk).
 */
/**
 * A file that didn't build or load, read only from lines the runners write themselves: Jest's own
 * header, and run-tests' line for a file (never a test's source, which Jest quotes when it fails).
 */
const LOAD_FAILED =
  /^ {2}● Test suite failed to run|^[^\s|][^|]*: [^|]*NOT PASSED: (no summary|no test ran)|^app build: NOT PASSED/m;

/**
 * What a failed test said, without what Jest and node quote around it: no code frame (the test's
 * own source, which may hold any words) and no stack.
 */
function said(failure) {
  // node's assert with no message of its own quotes the test's source after this line.
  const message = String(failure.message || "")
    .split("The expression evaluated to a falsy value:")[0]
    .split("\n")
    .filter((line) => !/^\s*(>\s*)?\d+\s*\||^\s*\||^\s+at /.test(line))
    .join("\n");
  return `${failure.name || ""}\n${message}`;
}

/**
 * The verdict, from the clean run and the run with the mistake: null for CAUGHT, otherwise what it
 * was and why. A run is { status, error, output, failures }: failures are the failed tests the
 * runners reported ({ name, message, loadFailed }). built tells whether a walk's app changed (null:
 * no walk). The words named are looked for only in what a failed test itself said.
 */
function verdict(clean, withMistake, expect, built = null) {
  if (clean.status !== 0 || clean.error) {
    return "PROVED NOTHING: the tests don't pass without the mistake";
  }
  if (built === false) {
    return "PROVED NOTHING: the app built the same with the mistake in, so no walk ever loaded it";
  }
  if (withMistake.error || withMistake.status === null) {
    return "PROVED NOTHING: the run with the mistake in was stopped before it finished";
  }
  if (withMistake.status === 0)
    return "SURVIVED: every test passed with the mistake in";
  const failures = withMistake.failures || [];
  if (
    LOAD_FAILED.test(withMistake.output) ||
    failures.some((f) => f.loadFailed)
  ) {
    return "PROVED NOTHING: with the mistake in, a test file didn't build or load, so no test caught it";
  }
  if (!failures.some((f) => said(f).includes(expect))) {
    return `PROVED NOTHING: the tests failed, but no failed test said "${expect}": something else broke`;
  }
  return null;
}

/**
 * Takes git's index lock in the file's worktree, so nothing there can be staged or committed while
 * the mistake is in. Returns what lets it go; throws when git already holds it. A file in no
 * repository needs none.
 */
function holdIndex(file) {
  const out = spawnSync("git", ["rev-parse", "--git-path", "index.lock"], {
    cwd: path.dirname(file),
    encoding: "utf8"
  });
  if (out.status !== 0) return () => {};
  const lock = path.resolve(path.dirname(file), out.stdout.trim());
  try {
    fs.writeFileSync(lock, `scripts/plant.mjs: ${file} is planted\n`, {
      flag: "wx"
    });
  } catch {
    throw new Error(`Not planted: ${lock} is there (git is busy).`);
  }
  return () => fs.rmSync(lock, { force: true });
}

module.exports = {
  holdIndex,
  readPlant,
  planted,
  verdict,
  said
};
