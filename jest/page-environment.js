/**
 * The page tests run in, where a failed test that compared page elements says so. Jest keeps the
 * two sides of a failed comparison with the error and sends copies of them from the worker that
 * ran the test. A copy of an element LWC drew throws when it is read: the worker died, and the run
 * reported no tests at all, or never ended (2026-12-25). The failure's words are written before
 * that, and nothing here reads the two sides, so they are let go once the test is done.
 *
 * It also makes an accessibility check over a whole screen quick. axe asks for the computed style of
 * every element on the page. To answer for one, jsdom looks for the style rules that fit it, and, for
 * its inherited `visibility`, those that fit each element it sits in: about 900 rules on a setup
 * screen. During a check (jest/sa11y-setup.js) the rules found for an element are kept, so they are
 * looked for once: a check over Camp Setup took 9.1 s on a Mac, near Jest's 20 s on a slower machine,
 * and takes 3 s (2027-01-01). An element's own style isn't kept: an animation goes on meanwhile.
 */
const styleRules = require("jsdom/lib/jsdom/living/helpers/style-rules.js");

const findRules = styleRules.forEachMatchingSheetRuleOfElement;
if (typeof findRules !== "function") {
  throw new Error(
    "jest/page-environment.js: jsdom no longer has forEachMatchingSheetRuleOfElement; check this file."
  );
}
let kept = null;
// Before jsdom's window, which takes this function as it loads.
styleRules.forEachMatchingSheetRuleOfElement = (element, use) => {
  if (!kept) {
    findRules(element, use);
    return;
  }
  if (!kept.has(element)) {
    const rules = [];
    findRules(element, (rule) => rules.push(rule));
    kept.set(element, rules);
  }
  kept.get(element).forEach(use);
};

const { TestEnvironment } = require("jest-environment-jsdom");

module.exports = class PageEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();
    kept = null;
    this.global.keepStyleRulesWhile = async (run) => {
      kept = new WeakMap();
      try {
        return await run();
      } finally {
        kept = null;
      }
    };
  }

  handleTestEvent({ name, test }) {
    if (name !== "test_done") return;
    // Each is an error, or an error and where the test was written.
    for (const error of test.errors.flat()) delete error?.matcherResult;
  }
};
