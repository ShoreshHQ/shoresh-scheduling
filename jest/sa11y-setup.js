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
// axe follows slots and shadow roots, so rows a screen slots into c-shoresh-rail-pop's menu count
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

/** sa11y's check, then the structure rules on the same element, failing the same way. */
async function accessibleWithStructure(context, args) {
  const result = await toBeAccessible.apply(context, args);
  if (!result.pass) {
    return result;
  }
  try {
    await assertAccessible(
      args[0] === undefined ? document : args[0],
      structureCheck()
    );
    return result;
  } catch (error) {
    if (!(error instanceof A11yError)) {
      throw error;
    }
    return {
      pass: false,
      message: () =>
        `${context.utils.matcherHint("toBeAccessible")}\n\nExpected: no accessibility violations\nReceived: ${error.length} issues (structure rules)\n\n${error.format(
          { ...formatOptions, highlighter: context.utils.printReceived }
        )}`,
      a11yError: error
    };
  }
}

// Why an axe check over a whole screen is slow in jsdom: axe asks for each element's computed
// style, and jsdom answers by matching every stylesheet rule on the page (about 900 on a setup
// screen) against the element, then again against each of its ancestors to work out the
// inherited `visibility`. That is tens of thousands of selector matches per check, about 1 s on a
// Mac and four to seven times that on CI's runners, close to Jest's limit (#99, #105). The DOM
// doesn't change while axe runs, so during a check each (selector, element) answer is kept and
// reused: axe sees exactly the same styles, it just stops asking jsdom the same question.
// jest/selector-cache.js gives the page's document the selector engine this wraps.
const implSymbol = Object.getOwnPropertySymbols(document).find(
  (symbol) => symbol.description === "impl"
);
function rememberMatchesWhile(run) {
  const engine = implSymbol && document[implSymbol]._nwsapiDontThrow;
  if (!engine) return run();
  const match = engine.match;
  const seen = new WeakMap();
  engine.match = function (selector, element, ...rest) {
    if (rest.length || typeof selector !== "string" || !element) {
      return match.call(this, selector, element, ...rest);
    }
    let answers = seen.get(element);
    if (!answers) seen.set(element, (answers = new Map()));
    if (!answers.has(selector)) {
      answers.set(selector, match.call(this, selector, element));
    }
    return answers.get(selector);
  };
  return (async () => {
    try {
      return await run();
    } finally {
      engine.match = match;
    }
  })();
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
expect.extend({
  async toBeAccessible(...args) {
    const warn = console.warn;
    console.warn = (...messages) => {
      if (!String(messages[0]).includes(AXE_NOISE)) warn(...messages);
    };
    const check = rememberMatchesWhile(() =>
      accessibleWithStructure(this, args)
    );
    running = check;
    try {
      return await check;
    } finally {
      if (running === check) running = null;
      console.warn = warn;
    }
  }
});
