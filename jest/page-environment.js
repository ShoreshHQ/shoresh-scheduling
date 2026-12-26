/**
 * The page tests run in, where a failed test that compared page elements says so. Jest keeps the
 * two sides of a failed comparison with the error and sends copies of them from the worker that
 * ran the test. A copy of an element LWC drew throws when it is read: the worker died, and the run
 * reported no tests at all, or never ended (2026-12-25). The failure's words are written before
 * that, and nothing here reads the two sides, so they are let go once the test is done.
 */
const { TestEnvironment } = require("jest-environment-jsdom");

module.exports = class PageEnvironment extends TestEnvironment {
  handleTestEvent({ name, test }) {
    if (name !== "test_done") return;
    // Each is an error, or an error and where the test was written.
    for (const error of test.errors.flat()) delete error?.matcherResult;
  }
};
