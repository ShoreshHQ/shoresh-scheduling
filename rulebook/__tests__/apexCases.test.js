// Each rules area's Apex test holds exactly the cases in its case file (rulebook/js/apexCases.js),
// and every case of an area is held by one of its tests.
const fs = require("fs");
const path = require("path");
const { AREAS, written, testFile } = require("../js/apexCases");

describe("the rules areas' cases in Apex", () => {
  it.each(AREAS)("$test holds its cases of $area, unchanged", (entry) => {
    expect(fs.readFileSync(testFile(entry.test), "utf8")).toBe(written(entry));
  });

  it.each([...new Set(AREAS.map((a) => a.area))])(
    "every call of %s is held by exactly one test",
    (area) => {
      const { cases } = JSON.parse(
        fs.readFileSync(
          path.join(__dirname, "..", "cases", area, "cases.json"),
          "utf8"
        )
      );
      const tests = AREAS.filter((a) => a.area === area);
      for (const call of new Set(cases.map((c) => c.ask.call))) {
        const holding = tests.filter(
          (t) =>
            (!t.calls || t.calls.includes(call)) &&
            !(t.skip || []).includes(call)
        );
        expect([call, holding.length]).toEqual([call, 1]);
      }
    }
  );
});
