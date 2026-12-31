// Jest's global setup: builds the connector's copy (the Connector static resource, not kept in git)
// once for the whole run, before any worker starts. Several suites read it: the connector's own
// tests, the screens' that run the engine copy in Node. `connect/__tests__/build.test.js` is where
// a version that is behind the build fails, so a test run can go on while a change is being made.
// It first refuses, on this Mac, a run that is too big for it (refusal, below).
const { build } = require("../scripts/build-connect");

/**
 * Why this run may not start on the shared Mac, or "". GitHub (CI set) is never refused. A run of
 * the whole suite is one that names no test path; the differential and harvest configs,
 * --testRegex and --testMatch name their own few files.
 */
function refusal(config, argv = process.argv, env = process.env) {
  if (env.CI) return "";
  if (config.maxWorkers > 2) {
    return `Not run: ${config.maxWorkers} Jest workers on the shared Mac. Use --maxWorkers=2 or fewer.`;
  }
  const named =
    (config.nonFlagArgs || []).length > 0 ||
    config.testPathPattern ||
    config.findRelatedTests ||
    config.onlyChanged ||
    config.changedSince ||
    argv.some((a) =>
      /jest\.(differential|harvest)\.config|^--test(Regex|Match)/.test(a)
    );
  return named
    ? ""
    : "Not run: the whole suite is not run by hand on the shared Mac. Name test files or a folder, or run `npm run ready`, which picks what your change reaches.";
}

module.exports = async (config = {}) => {
  require("../skills/helper-brief/in-turn"); // refused outside a turn
  const why = refusal(config);
  if (why) throw new Error(why);
  await build();
};
module.exports.refusal = refusal;
