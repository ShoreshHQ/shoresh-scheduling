// Registers @sa11y/jest's `await expect(element).toBeAccessible()` (axe-core, WCAG rules) for
// every test. jsdom has no layout, so it can't check focus order, contrast or tap-target size.
const { setup, toBeAccessible } = require("@sa11y/jest");
const { assertAccessible } = require("@sa11y/assert");
const { A11yError } = require("@sa11y/format");
const { formatOptions } = require("@sa11y/matcher");

setup();

// sa11y always drops axe's structure rules from a Jest check, even when a test names them
// (@sa11y/preset-rules disabledRules), because a component's list or menu items may sit in a
// parent drawn elsewhere. Shoresh's tests draw whole screens (and open each screen's menus), so
// these run too, after sa11y's own check: a menu item outside its menu, a menu holding something
// other than items, a list item outside its list, a list holding something else (WCAG 1.3.1).
// axe follows slots and shadow roots, so rows a screen slots into c-rail-pop's menu count
// as inside it. axe passes a menu with nothing in it: a test checking a menu open also counts its
// items (the menus.test.js files).
// What stays off, and why: color-contrast, audio-caption and video-caption (sa11y: jsdom has no
// layout and no media), and landmark-one-main (Salesforce's page holds the main landmark, never a
// component's own tree).
const STRUCTURE_RULES = [
  "aria-required-children",
  "aria-required-parent",
  "list",
  "listitem",
  "definition-list",
  "dlitem"
];
// A fresh one per check: axe writes into the options it is given.
const structureCheck = () => ({
  runOnly: { type: "rule", values: [...STRUCTURE_RULES] },
  preload: false,
  resultTypes: ["violations"],
  reporter: "v1",
  ancestry: true
});

/** The structure rules alone on an element: a matcher result, failing as sa11y's does. */
async function structureResult(context, element, matcher) {
  try {
    await assertAccessible(
      element === undefined ? document : element,
      structureCheck()
    );
    return { pass: true, message: () => `expected ${matcher} to fail` };
  } catch (error) {
    if (!(error instanceof A11yError)) {
      throw error;
    }
    return {
      pass: false,
      message: () =>
        `${context.utils.matcherHint(matcher)}\n\nExpected: no accessibility violations\nReceived: ${error.length} issues (structure rules)\n\n${error.format(
          { ...formatOptions, highlighter: context.utils.printReceived }
        )}`,
      a11yError: error
    };
  }
}

/** sa11y's check, then the structure rules on the same element, failing the same way. */
async function accessibleWithStructure(context, args) {
  const result = await toBeAccessible.apply(context, args);
  if (!result.pass) {
    return result;
  }
  const structure = await structureResult(context, args[0], "toBeAccessible");
  return structure.pass ? result : structure;
}

// axe allows one check at a time. If a test times out mid-check, its check carries on, and the
// next test's check would fail with "Axe is already running" although nothing is wrong with it.
// Each test waits here for any check still running, so a timeout fails only its own test.
let running = null;
afterEach(async () => {
  if (running) await running.catch(() => {});
});

// axe reads `checked` on every element, and LWC warns when a component has no public `checked`.
// Only while axe runs, drop that one warning; every other warning still shows.
const AXE_NOISE = 'The property "checked" is not publicly accessible';
/** Runs one check as the only one (see `running`), with axe's one noisy warning dropped. */
async function oneCheck(run) {
  const warn = console.warn;
  console.warn = (...messages) => {
    if (!String(messages[0]).includes(AXE_NOISE)) warn(...messages);
  };
  // Each element's style rules are looked for once in a check (jest/page-environment.js): a style
  // sheet or class that changes while axe runs is seen by the next check.
  const check = globalThis.keepStyleRulesWhile(run);
  running = check;
  try {
    return await check;
  } finally {
    if (running === check) running = null;
    console.warn = warn;
  }
}

expect.extend({
  async toBeAccessible(...args) {
    return oneCheck(() => accessibleWithStructure(this, args));
  },
  // The structure rules alone, for a menu checked open on Camp Setup: sa11y's whole check there
  // takes about 4 s on a Mac whatever element is named (its rules read styles across the page's
  // ~900 style rules), and timed out at 20 s on CI's runners. These rules take about 0.1 s.
  // What that leaves unchecked: sa11y's other rules (names, ARIA attributes and roles, nested
  // controls, duplicate ids and the rest) on Camp Setup's season menu while it is open. Camp
  // Setup's own tests run them over the page with the menu closed, when its rows are hidden and
  // axe passes over them; the rows are plain buttons with text, the same as Elective seats' and
  // Generated Schedule's menus, which get the whole check open.
  async toHaveAccessibleStructure(element) {
    return oneCheck(() =>
      structureResult(this, element, "toHaveAccessibleStructure")
    );
  }
});
