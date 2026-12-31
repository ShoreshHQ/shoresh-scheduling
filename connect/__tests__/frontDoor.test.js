/**
 * Every action has a test that uses the connector itself (Greg): data/front-door.json names it, and
 * helpers/front-door.js fails that file unless the test ran `tools/call` and asserted what went to
 * the camp and what the AI was told (`door.shows`). A sweep over every action proves no behaviour.
 */
const fs = require("fs");
const path = require("path");
const { CAPABILITIES } = require("../capabilities");
const script = require("../script");
const PROOFS = require("./data/front-door.json");

const actions = [...CAPABILITIES.map((c) => c.name), script.NAME];

describe("every action is tested through the front door", () => {
  it("everyActionHasItsOwnTest: each action and run_script names a test that shows it", () => {
    expect(actions.filter((name) => !PROOFS[name])).toEqual([]);
    expect(Object.keys(PROOFS).filter((n) => !actions.includes(n))).toEqual([]);
  });

  it("everyNamedFileIsChecked: each file named is one whose tests the helper watches", () => {
    for (const file of new Set(Object.values(PROOFS).map(([f]) => f))) {
      const text = fs.readFileSync(path.join(__dirname, file), "utf8");
      expect([file, text.includes('require("./helpers/front-door")')]).toEqual([
        file,
        true
      ]);
    }
  });
});
