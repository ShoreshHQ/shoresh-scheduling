/**
 * Every action has a test that uses the connector itself (Greg): data/front-door.json names it, and
 * data/frontDoor.js fails that file unless the test ran `tools/call` and asserted what went to
 * the camp and what the AI was told (`door.shows`). A sweep over every action proves no behaviour.
 */
const fs = require("fs");
const path = require("path");
const { CAPABILITIES } = require("../capabilities");
const script = require("../script");
const PROOFS = require("./data/front-door.json");
const { onlyHere } = require("./data/frontDoor");

const actions = [...CAPABILITIES.map((c) => c.name), script.NAME];

// Kept outside the test: the helper reads each test's own text for these.
const SHOWN = 'door.shows("publish_week", { sent, told });';
const LEAVES = [
  'if (process.platform === "win32") return;',
  'if (!open && process.platform === "win32") {\n  // no sh there\n  return;\n}',
  "if (WINDOWS) return;"
];
const MAC_PATH = String.raw`/"path": ".+connector-files-\w+\/Color War\.xlsx"/`;

describe("every action is tested through the front door", () => {
  it("everyActionHasItsOwnTest: each action and run_script names a test that shows it", () => {
    expect(actions.filter((name) => !PROOFS[name])).toEqual([]);
    expect(Object.keys(PROOFS).filter((n) => !actions.includes(n))).toEqual([]);
  });

  it("everyNamedFileIsChecked: each file named is one whose tests the helper watches", () => {
    for (const file of new Set(Object.values(PROOFS).map(([f]) => f))) {
      const text = fs.readFileSync(path.join(__dirname, file), "utf8");
      expect([file, text.includes('require("./data/frontDoor")')]).toEqual([
        file,
        true
      ]);
    }
  });

  // Both failed on Windows only, after the Mac and the cloud had passed.
  it("aProofHoldsOnEverySystem: one that Windows would skip or read differently is refused here", () => {
    for (const leaves of LEAVES) {
      expect(onlyHere(`${leaves} ${SHOWN}`)).toMatch(/door\.shows/);
      expect(onlyHere(`${SHOWN} ${leaves}`)).toBeNull();
    }
    expect(onlyHere(MAC_PATH)).toMatch(/savedAs/);
  });
});
