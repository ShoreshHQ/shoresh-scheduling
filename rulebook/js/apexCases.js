/**
 * The rules areas' cases as Apex test code (rulebook/README.md, "A rules case"). Apex can't read
 * a file, and a static resource would be installed with the app, so each area's Apex test holds
 * its cases as text, one string per case, between two marker lines. `npm run rulebook:apex`
 * writes them from rulebook/cases/<area>/cases.json; __tests__/apexCases.test.js fails when a
 * test's cases differ from the file's.
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "../..");
const classes = path.join(root, "force-app/main/default/classes");

/**
 * Each rules area and the Apex test that proves its cases. An area split over several tests
 * gives each the calls it holds (`calls`), or the calls it leaves to another (`skip`).
 */
// The seat rules Apex reads records for, held by their own test (ElectiveSeatReadCases).
const READ_CALLS = [
  "seatChange",
  "othersAt",
  "placeClashes",
  "clearEarlier",
  "linkedChoiceEdit"
];

const AREAS = [
  { area: "campWords", test: "CampWordsCasesTest" },
  { area: "locks", test: "LockGateCasesTest" },
  { area: "learned", test: "LearnedCasesTest", skip: ["guessOf"] },
  { area: "learned", test: "GuessOfCasesTest", calls: ["guessOf"] },
  { area: "seatRules", test: "ElectiveSeatRulesCasesTest", skip: READ_CALLS },
  { area: "seatRules", test: "ElectiveSeatReadCasesTest", calls: READ_CALLS }
];

const BEGIN = "  // Cases from rulebook/cases/";
const END = "  // End of the cases.";

/** One case as an Apex string literal. */
function literal(value) {
  return `'${JSON.stringify(value)
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")}'`;
}

/** The Apex lines that hold an area's cases. */
function block({ area, calls, skip }) {
  const { cases: all } = JSON.parse(
    fs.readFileSync(
      path.join(root, "rulebook/cases", area, "cases.json"),
      "utf8"
    )
  );
  const cases = all.filter(
    (c) =>
      (!calls || calls.includes(c.ask.call)) &&
      !(skip || []).includes(c.ask.call)
  );
  const lines = cases.map(
    (c, i) => `    ${literal(c)}${i < cases.length - 1 ? "," : ""}`
  );
  return [
    `${BEGIN}${area}/cases.json (npm run rulebook:apex).`,
    "  private static final List<String> CASES = new List<String>{",
    ...lines,
    "  };",
    END
  ].join("\n");
}

function testFile(test) {
  return path.join(classes, `${test}.cls`);
}

/** The test class's text with its cases written from the case file. */
function written(entry) {
  const { test } = entry;
  const source = fs.readFileSync(testFile(test), "utf8");
  const start = source.indexOf(BEGIN);
  const end = source.indexOf(END);
  if (start < 0 || end < start) {
    throw new Error(`${test}.cls has no case markers`);
  }
  return source.slice(0, start) + block(entry) + source.slice(end + END.length);
}

module.exports = { AREAS, written, testFile };

if (require.main === module) {
  for (const entry of AREAS) {
    fs.writeFileSync(testFile(entry.test), written(entry));
  }
}
