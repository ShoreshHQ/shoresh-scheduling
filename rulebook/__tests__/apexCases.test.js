// Each rules area's Apex test holds exactly the cases in its case file (rulebook/js/apexCases.js).
const fs = require("fs");
const { AREAS, written, testFile } = require("../js/apexCases");

describe("the rules areas' cases in Apex", () => {
  it.each(AREAS)(
    "$test holds every case of $area, unchanged",
    ({ area, test }) => {
      expect(fs.readFileSync(testFile(test), "utf8")).toBe(written(area, test));
    }
  );
});
