// Jest's global setup: builds the connector's copy (the Connector static resource, not kept in git)
// once for the whole run, before any worker starts. Several suites read it: the connector's own
// tests, the screens' that run the engine copy in Node. `connect/__tests__/build.test.js` is where
// a version that is behind the build fails, so a test run can go on while a change is being made.
// It first refuses, on this Mac, a run that is too big for it (refusal, below).
const fs = require("fs");
const path = require("path");
const { build } = require("../scripts/build-connect");

const ROOT = path.resolve(__dirname, "..");
// Folders with no suite of the default run.
const NOT_SUITES =
  /^(\..*|node_modules|cloudflare|core|worktrees|rulebook\/differential)$|__tests__\/data$/;

/** Every test file the default run would pick from, as full paths. */
function suites(under = "") {
  return fs
    .readdirSync(path.join(ROOT, under), { withFileTypes: true })
    .flatMap((entry) => {
      const at = under ? `${under}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return NOT_SUITES.test(at) ? [] : suites(at);
      return /(^|\/)__tests__\/.*\.(test|spec)\.[jt]s$/.test(at)
        ? [`${ROOT.split(path.sep).join("/")}/${at}`]
        : [];
    });
}

/**
 * Why this run may not start on the shared Mac, or "". GitHub (CI set) is never refused. The whole
 * suite, by hand, is a run that names no test path, or paths that match most of the test files.
 * Files listed with --runTestsByPath (`npm run ready`), the differential and harvest configs,
 * --testRegex and --testMatch are let through.
 */
function refusal(config, argv = process.argv, env = process.env) {
  if (env.CI) return "";
  if (config.maxWorkers > 2) {
    return `Not run: ${config.maxWorkers} Jest workers on the shared Mac. Use --maxWorkers=2 or fewer.`;
  }
  if (
    config.runTestsByPath ||
    config.findRelatedTests ||
    config.onlyChanged ||
    config.changedSince ||
    argv.some((a) =>
      /jest\.(differential|harvest)\.config|^--test(Regex|Match)/.test(a)
    )
  )
    return "";
  const instead =
    "The whole suite is not run by hand on the shared Mac. Name the test files you mean, or run `npm run ready`, which picks what your change reaches.";
  const named = config.nonFlagArgs?.length
    ? config.nonFlagArgs
    : [config.testPathPattern].filter(Boolean);
  if (!named.length) return `Not run: no test path. ${instead}`;
  const all = suites();
  const pattern = new RegExp(named.join("|"), "i");
  const count = all.filter((file) => pattern.test(file)).length;
  return count > all.length / 2
    ? `Not run: "${named.join(" ")}" would run ${count} of ${all.length} test files. ${instead}`
    : "";
}

module.exports = async (config = {}) => {
  require("../skills/helper-brief/in-turn"); // refused outside a turn
  const why = refusal(config);
  if (why) throw new Error(why);
  await build();
};
module.exports.refusal = refusal;
